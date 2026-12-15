import { schema, t } from '@colyseus/schema';

export const TankV2PlayerSchema = schema({
  id: t.string(),
  name: t.string(),
  team: t.string(), // 'blue' | 'red'
  seat: t.int8(),
  ready: t.boolean(),
  connected: t.boolean(),
  lives: t.int8(),
  kills: t.int16(),
  deaths: t.int16()
});

export const TankV2EntitySchema = schema({
  id: t.string(),
  name: t.string(),
  team: t.string(),
  isBot: t.boolean(),
  x: t.float32(),
  y: t.float32(),
  hullAngle: t.float32(),
  turretAngle: t.float32(),
  hp: t.int16(),
  maxHp: t.int16(),
  alive: t.boolean(),
  shield: t.boolean(),
  lives: t.int8(),
  kills: t.int16(),
  deaths: t.int16(),
  missiles: t.int8(),
  reloadRatio: t.float32(),
  online: t.boolean()
});

export const BulletV2EntitySchema = schema({
  id: t.int32(),
  x: t.float32(),
  y: t.float32(),
  vx: t.float32(),
  vy: t.float32(),
  angle: t.float32(),
  team: t.string(),
  ownerId: t.string(),
  isMissile: t.boolean()
});

export const DropV2EntitySchema = schema({
  id: t.int32(),
  x: t.float32(),
  y: t.float32(),
  type: t.string()
});

export const TankV2RoomStateSchema = schema({
  roomCode: t.string(),
  hostPlayerId: t.string(),
  status: t.string(), // 'LOBBY' | 'PLAYING' | 'FINISHED'
  mapIndex: t.int8(),
  mapName: t.string(),
  tick: t.int32(),
  countdown: t.int8(),
  blueEagleAlive: t.boolean(),
  redEagleAlive: t.boolean(),
  winner: t.string(), // 'blue' | 'red' | ''
  gameOverReason: t.string(), // 'eagle' | 'lives' | ''
  blueScore: t.int16(),
  redScore: t.int16(),
  matchesPerRound: t.int16(),
  currentRound: t.int16(),
  botFill: t.boolean(),
  roundHistoryJson: t.string(),
  createdAt: t.float64(),
  players: t.map(TankV2PlayerSchema),
  tanks: t.map(TankV2EntitySchema),
  bullets: t.map(BulletV2EntitySchema),
  drops: t.map(DropV2EntitySchema),
  wallHp: t.map('int8')
});
