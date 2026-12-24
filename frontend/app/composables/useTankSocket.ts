import { ref } from 'vue'
import { Client, type Room } from '@colyseus/sdk'
import type {
  TankRoomState,
  TankRoomSummary,
  TankSnapshot,
  TankFullState,
  TankGameOver,
  SnapTank,
  SnapBullet,
  SnapDrop,
  SnapEvent,
  Direction,
  Team
} from '~/types/tank'

const SESSION_KEY = 'tank-game-session'
const NAME_KEY = 'tank_player_name'

interface TankSession {
  roomCode: string
  playerId: string
}

let colyseusClient: Client | null = null
let currentRoom: Room | null = null

const currentTankRoom = ref<TankRoomState | null>(null)
const myPlayerId = ref<string | null>(null)
const openTankRooms = ref<TankRoomSummary[]>([])
const isResuming = ref(false)
const notice = ref<string | null>(null)

interface MatchHandlers {
  onFullState?: (state: TankFullState) => void
  onSnapshot?: (snapshot: TankSnapshot) => void
  onGameOver?: (data: TankGameOver) => void
}
let matchHandlers: MatchHandlers = {}
let pendingFullState: TankFullState | null = null
let bufferedEvents: SnapEvent[] = []
let smoothedRttMs = 0
let pingIntervalId: ReturnType<typeof setInterval> | null = null
let lastRoomMetaSig = ''

const BULLET_SPEED = 4.2
const MISSILE_SPEED = BULLET_SPEED * 1.15

function stopPingLoop() {
  if (pingIntervalId !== null) {
    clearInterval(pingIntervalId)
    pingIntervalId = null
  }
}

function startPingLoop(room: Room) {
  stopPingLoop()
  smoothedRttMs = 0
  const sendPing = () => {
    if (currentRoom !== room) return
    try {
      room.send('ping', performance.now())
    } catch {
      // ignore if socket closing
    }
  }
  sendPing()
  pingIntervalId = setInterval(sendPing, 2000)
}

function computeRoomMetaSig(state: any): string {
  const status = state.status || 'LOBBY'
  let sig = `${state.roomCode || ''}|${state.hostPlayerId || ''}|${status}|${state.mapIndex ?? 0}|${state.blueEagleAlive ? 1 : 0}|${state.redEagleAlive ? 1 : 0}|${state.winner || ''}|${state.gameOverReason || ''}|${state.blueScore ?? 0}:${state.redScore ?? 0}|${state.currentRound ?? 1}/${state.matchesPerRound ?? 10}|${(state.roundHistoryJson || '').length}`
  if (state.players) {
    const pValues = typeof state.players.values === 'function'
      ? Array.from(state.players.values())
      : Object.values(state.players)
    for (const p of pValues as any[]) {
      // During PLAYING, live lives/kills/deaths/online come from hudTanks; only track structural changes here
      sig += status === 'PLAYING'
        ? `;${p.id}:${p.team}:${p.name}:${p.connected ? 1 : 0}`
        : `;${p.id}:${p.team}:${p.name}:${p.ready ? 1 : 0}:${p.connected ? 1 : 0}:${p.lives ?? 3}:${p.kills ?? 0}:${p.deaths ?? 0}`
    }
  }
  return sig
}

function readSession(): TankSession | null {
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
    // storage unavailable
  }
}

function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}

function resetLocalRoom() {
  stopPingLoop()
  lastRoomMetaSig = ''
  smoothedRttMs = 0
  pendingFullState = null
  bufferedEvents = []
  currentTankRoom.value = null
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

function getClient(): Client {
  if (!colyseusClient) {
    if (typeof window !== 'undefined') {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const endpoint = `${protocol}//${window.location.host}`
      colyseusClient = new Client(endpoint)
    } else {
      colyseusClient = new Client('ws://localhost:4000')
    }
  }
  return colyseusClient
}

function mapStateToRoom(state: any): TankRoomState {
  const players: any[] = []
  if (state.players) {
    const pValues = typeof state.players.values === 'function'
      ? Array.from(state.players.values())
      : Object.values(state.players)

    for (const p of pValues as any[]) {
      players.push({
        id: p.id,
        name: p.name,
        team: p.team as Team,
        seat: p.seat,
        ready: Boolean(p.ready),
        connected: Boolean(p.connected),
        kills: p.kills ?? 0,
        deaths: p.deaths ?? 0,
        lives: p.lives ?? 3
      })
    }
  }

  let roundHistory = []
  if (state.roundHistoryJson) {
    try {
      roundHistory = JSON.parse(state.roundHistoryJson)
    } catch {
      roundHistory = []
    }
  }

  return {
    roomCode: state.roomCode || '',
    hostPlayerId: state.hostPlayerId || '',
    status: state.status || 'LOBBY',
    mapIndex: state.mapIndex ?? 0,
    mapName: state.mapName || 'Stage 1',
    players,
    eagles: {
      blue: { alive: state.blueEagleAlive ?? true },
      red: { alive: state.redEagleAlive ?? true }
    },
    winner: (state.winner as Team) || null,
    gameOverReason: (state.gameOverReason as 'eagle' | 'lives') || null,
    teamScores: { blue: state.blueScore ?? 0, red: state.redScore ?? 0 },
    matchesPerRound: state.matchesPerRound ?? 10,
    currentRound: state.currentRound ?? 1,
    roundHistory,
    createdAt: state.createdAt ?? Date.now()
  }
}

function buildSnapshotFromState(state: any): TankSnapshot {
  const tanks: SnapTank[] = []
  if (state.tanks) {
    const tValues = typeof state.tanks.values === 'function'
      ? Array.from(state.tanks.values())
      : Object.values(state.tanks)

    for (const t of tValues as any[]) {
      tanks.push({
        id: t.id,
        x: t.x,
        y: t.y,
        dir: (t.dir ?? 0) as Direction,
        alive: Boolean(t.alive),
        ack: t.ack ?? 0,
        shield: Boolean(t.shield),
        lives: t.lives ?? 3,
        kills: t.kills ?? 0,
        deaths: t.deaths ?? 0,
        online: Boolean(t.online),
        missiles: t.missiles ?? 0
      })
    }
  }

  const tick = state.tick ?? 0
  const bullets: SnapBullet[] = []
  if (state.bullets) {
    const bValues = typeof state.bullets.values === 'function'
      ? Array.from(state.bullets.values())
      : Object.values(state.bullets)

    for (const b of bValues as any[]) {
      const dir = (b.dir ?? 0) as Direction
      const isMissile = Boolean(b.m)
      const refTick = b.t ?? tick
      const elapsed = Math.max(0, tick - refTick)
      const spd = isMissile ? MISSILE_SPEED : BULLET_SPEED
      const dx = dir === 1 ? 1 : dir === 3 ? -1 : 0
      const dy = dir === 2 ? 1 : dir === 0 ? -1 : 0
      bullets.push({
        id: b.id,
        x: b.x + dx * spd * elapsed,
        y: b.y + dy * spd * elapsed,
        t: refTick,
        dir,
        team: (b.team || 'blue') as Team,
        o: b.o || '',
        c: b.c ?? 0,
        m: isMissile
      })
    }
  }

  const drops: SnapDrop[] = []
  if (state.drops) {
    if (typeof state.drops.forEach === 'function') {
      state.drops.forEach((d: any) => {
        if (d && d.id !== undefined) {
          drops.push({
            id: Number(d.id),
            x: Number(d.x),
            y: Number(d.y),
            type: d.type || 'missile'
          })
        }
      })
    } else {
      const dValues = typeof state.drops.values === 'function'
        ? Array.from(state.drops.values())
        : Object.values(state.drops)

      for (const d of dValues as any[]) {
        if (d && d.id !== undefined) {
          drops.push({
            id: Number(d.id),
            x: Number(d.x),
            y: Number(d.y),
            type: d.type || 'missile'
          })
        }
      }
    }
  }

  const events = bufferedEvents
  bufferedEvents = []

  return {
    tick: state.tick ?? 0,
    countdown: state.countdown ?? 0,
    tanks,
    bullets,
    drops,
    events
  }
}

function attachRoomListeners(room: Room) {
  currentRoom = room
  lastRoomMetaSig = ''
  startPingLoop(room)

  room.onMessage('pong', (sentAt: number) => {
    if (typeof sentAt !== 'number') return
    const sample = Math.max(0, Math.min(500, performance.now() - sentAt))
    smoothedRttMs = smoothedRttMs === 0 ? sample : smoothedRttMs * 0.7 + sample * 0.3
  })

  room.onMessage('session_info', ({ playerId, roomCode }: { playerId: string; roomCode: string }) => {
    myPlayerId.value = playerId
    saveSession(roomCode, playerId)
  })

  room.onMessage('full_state', (state: TankFullState) => {
    if (matchHandlers.onFullState) {
      pendingFullState = null
      matchHandlers.onFullState(state)
    } else {
      pendingFullState = state
    }
  })

  room.onMessage('tank_events', (events: SnapEvent[]) => {
    bufferedEvents.push(...events)
  })

  room.onMessage('tank_game_over', (data: TankGameOver) => {
    if (currentTankRoom.value) {
      currentTankRoom.value.status = 'FINISHED'
      currentTankRoom.value.winner = data.winner
      currentTankRoom.value.gameOverReason = data.reason
    }
    matchHandlers.onGameOver?.(data)
  })

  room.onMessage('kicked', ({ message }: { message?: string }) => {
    resetLocalRoom()
    notice.value = message || 'Bạn đã bị chủ phòng mời ra khỏi phòng.'
  })

  room.onMessage('error', ({ message }: { message?: string }) => {
    if (message) notice.value = message
  })

  // Binary schema state change handler (60Hz during PLAYING)
  room.onStateChange((state: any) => {
    const prevStatus = currentTankRoom.value?.status
    const metaSig = computeRoomMetaSig(state)
    if (metaSig !== lastRoomMetaSig) {
      lastRoomMetaSig = metaSig
      currentTankRoom.value = mapStateToRoom(state)
    }

    if (state.status === 'LOBBY' && prevStatus && prevStatus !== 'LOBBY') {
      pendingFullState = null
      bufferedEvents = []
    } else if (state.status === 'PLAYING') {
      const snap = buildSnapshotFromState(state)
      matchHandlers.onSnapshot?.(snap)
    }
  })

  room.onLeave((code) => {
    if (currentRoom === room) stopPingLoop()
    if (code !== 1000) {
      // Unclean disconnect: attempt resume
      void resumeSession()
    }
  })
}

export function useTankSocket() {
  function setMatchHandlers(handlers: MatchHandlers) {
    matchHandlers = handlers
  }

  function clearMatchHandlers() {
    matchHandlers = {}
  }

  function takePendingFullState() {
    const s = pendingFullState
    pendingFullState = null
    return s
  }

  async function listRooms() {
    try {
      const res = await fetch('/api/tank/rooms')
      const json = await res.json()
      if (json.ok && Array.isArray(json.rooms)) {
        openTankRooms.value = json.rooms
      }
    } catch (err) {
      console.error('Failed to list tank rooms:', err)
    }
  }

  async function createRoom(playerName: string, matchesPerRound: number = 10) {
    try {
      const client = getClient()
      const room = await client.create('tank_room', { playerName, matchesPerRound })
      attachRoomListeners(room)
      try {
        localStorage.setItem(NAME_KEY, playerName)
      } catch {
        // ignore
      }
      return { ok: true, data: { roomCode: room.state?.roomCode || '', room: currentTankRoom.value } }
    } catch (err: any) {
      return { ok: false, error: { message: err?.message || 'Không thể tạo phòng.' } }
    }
  }

  async function joinRoom(roomCode: string, playerName: string) {
    try {
      const client = getClient()
      const room = await client.join('tank_room', { roomCode, playerName })
      attachRoomListeners(room)
      try {
        localStorage.setItem(NAME_KEY, playerName)
      } catch {
        // ignore
      }
      return { ok: true, data: { roomCode, room: currentTankRoom.value } }
    } catch (err: any) {
      return { ok: false, error: { message: err?.message || 'Phòng không tồn tại hoặc đã đóng.' } }
    }
  }

  async function resumeSession(expectedRoomCode?: string): Promise<boolean> {
    const session = readSession()
    if (!session) return false
    if (expectedRoomCode && session.roomCode.toUpperCase() !== expectedRoomCode.toUpperCase()) {
      clearSession()
      return false
    }
    isResuming.value = true
    try {
      const client = getClient()
      const room = await client.join('tank_room', {
        roomCode: session.roomCode,
        playerId: session.playerId,
        resume: true
      })
      attachRoomListeners(room)
      myPlayerId.value = session.playerId
      return true
    } catch {
      resetLocalRoom()
      return false
    } finally {
      isResuming.value = false
    }
  }

  async function switchTeam(team: Team) {
    if (!currentRoom) return { ok: false }
    currentRoom.send('switch_team', { team })
    return { ok: true }
  }

  async function toggleReady() {
    if (!currentRoom) return { ok: false }
    currentRoom.send('toggle_ready')
    return { ok: true }
  }

  async function startGame() {
    if (!currentRoom) return { ok: false }
    currentRoom.send('start_game')
    return { ok: true }
  }

  async function leaveRoom() {
    resetLocalRoom()
    await listRooms()
    return { ok: true }
  }

  async function kickPlayer(targetPlayerId: string) {
    if (!currentRoom) return { ok: false }
    currentRoom.send('kick_player', { targetPlayerId })
    return { ok: true }
  }

  async function rematch() {
    if (!currentRoom) return { ok: false }
    currentRoom.send('rematch')
    return { ok: true }
  }

  function sendInput(dir: number, fire: boolean, fireSeq: number) {
    if (!currentRoom) return
    currentRoom.send('input', { dir, fire, fireSeq })
  }

  function sendCommand(n: number, dir: number, fire: boolean, missile: boolean = false) {
    if (!currentRoom) return
    currentRoom.send('cmd', { n, dir, f: fire ? 1 : 0, m: missile ? 1 : 0 })
  }

  function getRttMs() {
    return smoothedRttMs
  }

  return {
    socket: null,
    currentTankRoom,
    myPlayerId,
    openTankRooms,
    isResuming,
    notice,
    getRttMs,
    hasStoredSession: () => readSession() !== null,
    setMatchHandlers,
    clearMatchHandlers,
    takePendingFullState,
    resumeSession,
    listRooms,
    createRoom,
    joinRoom,
    switchTeam,
    toggleReady,
    startGame,
    leaveRoom,
    kickPlayer,
    sendInput,
    sendCommand,
    rematch
  }
}
