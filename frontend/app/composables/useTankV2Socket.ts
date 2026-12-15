import { ref } from 'vue'
import { Client, type Room } from '@colyseus/sdk'
import type {
  TankV2RoomState,
  TankV2RoomSummary,
  TankV2Entity,
  BulletV2Entity,
  DropV2Entity,
  TankV2Event,
  TankV2FullState,
  TankV2InputPayload,
  TeamV2
} from '~/types/tankV2'

const SESSION_KEY = 'tank-v2-session'
const NAME_KEY = 'tank_player_name'

interface TankV2Session {
  roomCode: string
  playerId: string
}

let colyseusClient: Client | null = null
let currentRoom: Room | null = null

const currentRoomState = ref<TankV2RoomState | null>(null)
const myPlayerId = ref<string | null>(null)
const openRooms = ref<TankV2RoomSummary[]>([])
const isResuming = ref(false)
const notice = ref<string | null>(null)
const pingMs = ref(0)

// Live mutable simulation state read directly at 60fps by the Three.js renderer (zero Vue reactivity overhead)
export interface LiveWorldV2 {
  tick: number
  countdown: number
  blueEagleAlive: boolean
  redEagleAlive: boolean
  tanks: TankV2Entity[]
  bullets: BulletV2Entity[]
  drops: DropV2Entity[]
  wallHp: Record<string, number>
}

const liveWorld: LiveWorldV2 = {
  tick: 0,
  countdown: 0,
  blueEagleAlive: true,
  redEagleAlive: true,
  tanks: [],
  bullets: [],
  drops: [],
  wallHp: {}
}

interface MatchCallbacks {
  onFullState?: (state: TankV2FullState) => void
  onMapPatch?: (changes: [number, number, number][]) => void
  onEvents?: (events: TankV2Event[]) => void
  onGameOver?: (data: { winner: TeamV2; reason: string; blueScore: number; redScore: number }) => void
}

let callbacks: MatchCallbacks = {}
let pendingFullState: TankV2FullState | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let lastMetaSig = ''

function getClient(): Client {
  if (!colyseusClient) {
    if (typeof window !== 'undefined') {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      colyseusClient = new Client(`${protocol}//${window.location.host}`)
    } else {
      colyseusClient = new Client('ws://localhost:4000')
    }
  }
  return colyseusClient
}

function readSession(): TankV2Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed?.roomCode && parsed?.playerId ? parsed : null
  } catch {
    return null
  }
}

function saveSession(roomCode: string, playerId: string) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode, playerId }))
  } catch {
    // ignore
  }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}

function stopPing() {
  if (pingTimer) {
    clearInterval(pingTimer)
    pingTimer = null
  }
}

function startPing(room: Room) {
  stopPing()
  const send = () => {
    if (currentRoom !== room) return
    try {
      room.send('ping', performance.now())
    } catch {
      // ignore
    }
  }
  send()
  pingTimer = setInterval(send, 2000)
}

function mapStateToRoom(state: any): TankV2RoomState {
  const players: any[] = []
  if (state.players) {
    const vals = typeof state.players.values === 'function' ? Array.from(state.players.values()) : Object.values(state.players)
    for (const p of vals as any[]) {
      players.push({
        id: p.id,
        name: p.name,
        team: p.team as TeamV2,
        seat: p.seat ?? 0,
        ready: Boolean(p.ready),
        connected: Boolean(p.connected),
        lives: p.lives ?? 3,
        kills: p.kills ?? 0,
        deaths: p.deaths ?? 0
      })
    }
  }

  let roundHistory = []
  try {
    roundHistory = JSON.parse(state.roundHistoryJson || '[]')
  } catch {
    roundHistory = []
  }

  return {
    roomCode: state.roomCode || '',
    hostPlayerId: state.hostPlayerId || '',
    status: state.status || 'LOBBY',
    mapIndex: state.mapIndex ?? 0,
    mapName: state.mapName || 'Arena 1',
    countdown: state.countdown ?? 0,
    blueEagleAlive: state.blueEagleAlive ?? true,
    redEagleAlive: state.redEagleAlive ?? true,
    winner: (state.winner as TeamV2) || null,
    gameOverReason: (state.gameOverReason as 'eagle' | 'lives') || null,
    teamScores: { blue: state.blueScore ?? 0, red: state.redScore ?? 0 },
    matchesPerRound: state.matchesPerRound ?? 5,
    currentRound: state.currentRound ?? 1,
    botFill: state.botFill !== false,
    roundHistory,
    players,
    createdAt: state.createdAt ?? Date.now()
  }
}

function computeMetaSig(state: any): string {
  const status = state.status || 'LOBBY'
  let sig = `${state.roomCode}|${state.hostPlayerId}|${status}|${state.mapIndex}|${state.botFill ? 1 : 0}|${state.blueEagleAlive ? 1 : 0}|${state.redEagleAlive ? 1 : 0}|${state.winner}|${state.blueScore}:${state.redScore}|${state.currentRound}`
  if (state.players) {
    const vals = typeof state.players.values === 'function' ? Array.from(state.players.values()) : Object.values(state.players)
    for (const p of vals as any[]) {
      sig += `;${p.id}:${p.team}:${p.name}:${p.ready ? 1 : 0}:${p.connected ? 1 : 0}`
    }
  }
  return sig
}

function syncLiveWorld(state: any) {
  liveWorld.tick = state.tick ?? 0
  liveWorld.countdown = state.countdown ?? 0
  liveWorld.blueEagleAlive = state.blueEagleAlive ?? true
  liveWorld.redEagleAlive = state.redEagleAlive ?? true

  const tanks: TankV2Entity[] = []
  if (state.tanks) {
    const vals = typeof state.tanks.values === 'function' ? Array.from(state.tanks.values()) : Object.values(state.tanks)
    for (const t of vals as any[]) {
      tanks.push({
        id: t.id,
        name: t.name,
        team: t.team as TeamV2,
        isBot: Boolean(t.isBot),
        x: t.x,
        y: t.y,
        hullAngle: t.hullAngle,
        turretAngle: t.turretAngle,
        hp: t.hp,
        maxHp: t.maxHp || 100,
        alive: Boolean(t.alive),
        shield: Boolean(t.shield),
        lives: t.lives ?? 0,
        kills: t.kills ?? 0,
        deaths: t.deaths ?? 0,
        missiles: t.missiles ?? 0,
        reloadRatio: t.reloadRatio ?? 0,
        online: t.online !== false
      })
    }
  }
  liveWorld.tanks = tanks

  const bullets: BulletV2Entity[] = []
  if (state.bullets) {
    const vals = typeof state.bullets.values === 'function' ? Array.from(state.bullets.values()) : Object.values(state.bullets)
    for (const b of vals as any[]) {
      bullets.push({
        id: b.id,
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        angle: b.angle,
        team: b.team as TeamV2,
        ownerId: b.ownerId,
        isMissile: Boolean(b.isMissile)
      })
    }
  }
  liveWorld.bullets = bullets

  const drops: DropV2Entity[] = []
  if (state.drops) {
    const vals = typeof state.drops.values === 'function' ? Array.from(state.drops.values()) : Object.values(state.drops)
    for (const d of vals as any[]) {
      drops.push({ id: d.id, x: d.x, y: d.y, type: d.type })
    }
  }
  liveWorld.drops = drops

  const wallHp: Record<string, number> = {}
  if (state.wallHp && typeof state.wallHp.forEach === 'function') {
    state.wallHp.forEach((v: number, k: string) => {
      wallHp[k] = v
    })
  }
  liveWorld.wallHp = wallHp
}

function resetLocalRoom() {
  stopPing()
  lastMetaSig = ''
  pendingFullState = null
  currentRoomState.value = null
  myPlayerId.value = null
  clearSession()
  if (currentRoom) {
    try {
      currentRoom.leave()
    } catch {
      // ignore
    }
    currentRoom = null
  }
}

function attachRoomListeners(room: Room) {
  currentRoom = room
  startPing(room)

  room.onMessage('assigned', (data: { playerId: string; roomCode: string }) => {
    myPlayerId.value = data.playerId
    saveSession(data.roomCode, data.playerId)
  })

  room.onMessage('pong', (ts: number) => {
    const rtt = Math.max(0, Math.round(performance.now() - ts))
    pingMs.value = pingMs.value ? Math.round(pingMs.value * 0.7 + rtt * 0.3) : rtt
  })

  room.onMessage('error', (data: { message?: string }) => {
    if (data?.message) notice.value = data.message
  })

  room.onMessage('kicked', (data: { message?: string }) => {
    notice.value = data?.message || 'Bạn đã bị mời ra khỏi phòng.'
    resetLocalRoom()
  })

  room.onMessage('full_state', (data: TankV2FullState) => {
    pendingFullState = data
    callbacks.onFullState?.(data)
  })

  room.onMessage('map_patch', (changes: [number, number, number][]) => {
    callbacks.onMapPatch?.(changes)
  })

  room.onMessage('events', (events: TankV2Event[]) => {
    callbacks.onEvents?.(events)
  })

  room.onMessage('game_over', (data: any) => {
    callbacks.onGameOver?.(data)
  })

  room.onStateChange((state: any) => {
    syncLiveWorld(state)
    const sig = computeMetaSig(state)
    if (sig !== lastMetaSig) {
      lastMetaSig = sig
      currentRoomState.value = mapStateToRoom(state)
    }
  })

  room.onLeave((code) => {
    if (currentRoom === room) {
      stopPing()
      currentRoom = null
      if (code === 4000) {
        resetLocalRoom()
      }
    }
  })
}

export function useTankV2Socket() {
  async function fetchOpenRooms() {
    try {
      const res = await fetch('/api/tank-v2/rooms')
      const json = await res.json()
      if (json.ok && Array.isArray(json.rooms)) {
        openRooms.value = json.rooms
      }
    } catch {
      // ignore
    }
  }

  async function createRoom(playerName: string, options: { botFill?: boolean; mapIndex?: number } = {}) {
    notice.value = null
    try {
      localStorage.setItem(NAME_KEY, playerName)
    } catch {
      // ignore
    }
    const client = getClient()
    const room = await client.create('tank_v2_room', {
      playerName,
      botFill: options.botFill !== false,
      mapIndex: options.mapIndex
    })
    attachRoomListeners(room)
    return room
  }

  async function joinRoom(roomCode: string, playerName: string) {
    notice.value = null
    const code = roomCode.trim().toUpperCase()
    try {
      localStorage.setItem(NAME_KEY, playerName)
    } catch {
      // ignore
    }
    const client = getClient()
    const room = await client.joinOrCreate('tank_v2_room', {
      roomCode: code,
      playerName
    })
    attachRoomListeners(room)
    return room
  }

  async function resumeSession() {
    const sess = readSession()
    if (!sess) return false
    isResuming.value = true
    try {
      const client = getClient()
      const room = await client.join('tank_v2_room', {
        roomCode: sess.roomCode,
        playerId: sess.playerId
      })
      myPlayerId.value = sess.playerId
      attachRoomListeners(room)
      return true
    } catch {
      clearSession()
      return false
    } finally {
      isResuming.value = false
    }
  }

  async function leaveRoom() {
    resetLocalRoom()
  }

  function switchTeam(team: TeamV2) {
    currentRoom?.send('switch_team', { team })
  }

  function toggleReady() {
    currentRoom?.send('toggle_ready')
  }

  function toggleBots() {
    currentRoom?.send('toggle_bots')
  }

  function selectMap(mapIndex: number) {
    currentRoom?.send('select_map', { mapIndex })
  }

  function startGame() {
    currentRoom?.send('start_game')
  }

  function rematch() {
    currentRoom?.send('rematch')
  }

  function kickPlayer(targetPlayerId: string) {
    currentRoom?.send('kick_player', { targetPlayerId })
  }

  function sendInput(payload: TankV2InputPayload) {
    if (!currentRoom) return
    try {
      currentRoom.send('input', payload)
    } catch {
      // ignore
    }
  }

  function fireCannon(yaw: number) {
    if (!currentRoom) return
    try {
      currentRoom.send('fire_cannon', { yaw })
    } catch {
      // ignore
    }
  }

  function fireMissile(yaw: number) {
    if (!currentRoom) return
    try {
      currentRoom.send('fire_missile', { yaw })
    } catch {
      // ignore
    }
  }

  function setMatchCallbacks(cb: MatchCallbacks) {
    callbacks = cb
    if (pendingFullState && cb.onFullState) {
      cb.onFullState(pendingFullState)
    }
  }

  function clearMatchCallbacks() {
    callbacks = {}
  }

  function hasStoredSession() {
    return !!readSession()
  }

  function getSavedPlayerName() {
    try {
      return localStorage.getItem(NAME_KEY) || ''
    } catch {
      return ''
    }
  }

  return {
    currentRoomState,
    myPlayerId,
    openRooms,
    isResuming,
    notice,
    pingMs,
    liveWorld,
    fetchOpenRooms,
    createRoom,
    joinRoom,
    resumeSession,
    leaveRoom,
    switchTeam,
    toggleReady,
    toggleBots,
    selectMap,
    startGame,
    rematch,
    kickPlayer,
    sendInput,
    fireCannon,
    fireMissile,
    setMatchCallbacks,
    clearMatchCallbacks,
    hasStoredSession,
    getSavedPlayerName
  }
}
