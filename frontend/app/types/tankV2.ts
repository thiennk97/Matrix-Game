export type TeamV2 = 'blue' | 'red'
export type TankV2Status = 'LOBBY' | 'PLAYING' | 'FINISHED'

export interface TankV2Player {
  id: string
  name: string
  team: TeamV2
  seat: number
  ready: boolean
  connected: boolean
  lives: number
  kills: number
  deaths: number
}

export interface TankV2Entity {
  id: string
  name: string
  team: TeamV2
  isBot: boolean
  x: number
  y: number
  hullAngle: number
  turretAngle: number
  hp: number
  maxHp: number
  alive: boolean
  shield: boolean
  lives: number
  kills: number
  deaths: number
  missiles: number
  reloadRatio: number
  online: boolean
}

export interface BulletV2Entity {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  team: TeamV2
  ownerId: string
  isMissile: boolean
}

export interface DropV2Entity {
  id: number
  x: number
  y: number
  type: string
}

export interface TankV2Event {
  type:
    | 'shoot'
    | 'hit'
    | 'brick'
    | 'steel'
    | 'fort'
    | 'explosion'
    | 'missile_launch'
    | 'missile_explosion'
    | 'pickup'
    | 'drop_spawn'
    | 'eagle_destroyed'
  x?: number
  y?: number
  hitX?: number
  hitY?: number
  hitKind?: string
  fromX?: number
  fromY?: number
  ownerId?: string
  targetId?: string
  attackerId?: string
  killerId?: string
  killerName?: string
  victimId?: string
  victimName?: string
  playerId?: string
  team?: TeamV2
  dmg?: number
  killed?: boolean
  big?: boolean
  item?: string
}

export interface TankV2RoundHistory {
  round: number
  winner: TeamV2 | ''
  reason: 'eagle' | 'lives' | ''
  mapName: string
  blueScore: number
  redScore: number
  finishedAt: number
}

export interface TankV2RoomState {
  roomCode: string
  hostPlayerId: string
  status: TankV2Status
  mapIndex: number
  mapName: string
  countdown: number
  blueEagleAlive: boolean
  redEagleAlive: boolean
  winner: TeamV2 | null
  gameOverReason: 'eagle' | 'lives' | null
  teamScores: { blue: number; red: number }
  matchesPerRound: number
  currentRound: number
  botFill: boolean
  roundHistory: TankV2RoundHistory[]
  players: TankV2Player[]
  createdAt: number
}

export interface TankV2RoomSummary {
  roomCode: string
  hostName: string
  playerCount: number
  maxPlayers: number
  blueCount: number
  redCount: number
  status: TankV2Status
  mapIndex: number
  mapName: string
  botFill: boolean
  joinable: boolean
  createdAt: number
}

export interface TankV2FullState {
  mapIndex: number
  mapName: string
  map: number[][]
  wallHp: Record<string, number>
  tick: number
  countdown: number
  eagles: { blue: boolean; red: boolean }
}

export interface TankV2InputPayload {
  moveForward: number
  moveRight: number
  sprint: boolean
  yaw: number
  fire: boolean
}
