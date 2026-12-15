import { Room } from 'colyseus';
import {
  TankV2RoomStateSchema,
  TankV2PlayerSchema,
  TankV2EntitySchema,
  BulletV2EntitySchema,
  DropV2EntitySchema
} from './tankV2Schema.js';
import {
  createGameV2,
  stepGameV2,
  drainEventsV2,
  buildFullStateV2,
  setInputV2,
  triggerCannonV2,
  triggerRocketV2,
  clearInputV2,
  MAX_LIVES,
  TICK_RATE
} from '../core/tankV2Engine.js';
import { PVP_MAP_NAMES, MAP_SIZE } from '../core/tankMaps.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 6;
const MAX_PER_TEAM = 3;
const RELOAD_TICKS_MAX = 16;

function generateRoomCode() {
  let code = 'V2';
  for (let i = 0; i < 4; i++) {
    code += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
  }
  return code;
}

function pickMapIndex() {
  return Math.floor(Math.random() * PVP_MAP_NAMES.length);
}

export class TankV2ColyseusRoom extends Room {
  maxClients = MAX_PLAYERS;

  onCreate(options = {}) {
    const state = new TankV2RoomStateSchema();
    state.roomCode = options.roomCode || generateRoomCode();
    state.status = 'LOBBY';
    state.mapIndex = Number.isInteger(options.mapIndex)
      ? ((options.mapIndex % PVP_MAP_NAMES.length) + PVP_MAP_NAMES.length) % PVP_MAP_NAMES.length
      : pickMapIndex();
    state.mapName = PVP_MAP_NAMES[state.mapIndex] || PVP_MAP_NAMES[0];
    state.blueEagleAlive = true;
    state.redEagleAlive = true;
    state.blueScore = 0;
    state.redScore = 0;
    const requestedMatches = parseInt(options.matchesPerRound, 10);
    state.matchesPerRound = Number.isInteger(requestedMatches) && requestedMatches > 0 ? requestedMatches : 5;
    state.currentRound = 1;
    state.botFill = options.botFill !== false;
    state.roundHistoryJson = '[]';
    state.createdAt = Date.now();

    this.setState(state);
    this.game = null;
    this.syncedMap = null;
    this.sessionToPlayerId = new Map();
    this.playerIdToClient = new Map();

    this.setPatchRate(50);
    this.setFixedTimestep(() => this.tick(), TICK_RATE);

    this.updateRoomMetadata();
    this.registerMessages();
  }

  updateRoomMetadata() {
    let hostName = '';
    let blueCount = 0;
    let redCount = 0;
    this.state.players.forEach((p) => {
      if (p.id === this.state.hostPlayerId) hostName = p.name;
      if (p.team === 'blue') blueCount++;
      if (p.team === 'red') redCount++;
    });

    if (this._listing) {
      this.setMetadata({
        roomCode: this.state.roomCode,
        hostName,
        playerCount: this.state.players.size,
        maxPlayers: MAX_PLAYERS,
        blueCount,
        redCount,
        status: this.state.status,
        mapIndex: this.state.mapIndex,
        mapName: this.state.mapName,
        botFill: this.state.botFill,
        matchesPerRound: this.state.matchesPerRound,
        currentRound: this.state.currentRound,
        joinable: this.state.status === 'LOBBY' && this.state.players.size < MAX_PLAYERS,
        createdAt: this.state.createdAt
      });
    }
  }

  get parsedRoundHistory() {
    try {
      return JSON.parse(this.state.roundHistoryJson || '[]');
    } catch {
      return [];
    }
  }

  get roomData() {
    return {
      roomCode: this.state.roomCode,
      players: Array.from(this.state.players.values()),
      maxPlayers: MAX_PLAYERS,
      teamScores: { blue: this.state.blueScore, red: this.state.redScore },
      matchesPerRound: this.state.matchesPerRound,
      currentRound: this.state.currentRound,
      roundHistory: this.parsedRoundHistory
    };
  }

  registerMessages() {
    this.onMessage('switch_team', (client, { team } = {}) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      const player = this.state.players.get(playerId);
      if (!player || this.state.status !== 'LOBBY') return;
      if (team !== 'blue' && team !== 'red') return;
      if (player.team === team) return;

      let count = 0;
      this.state.players.forEach((p) => {
        if (p.team === team) count++;
      });
      if (count >= MAX_PER_TEAM) {
        client.send('error', { message: 'Đội này đã đủ thành viên.' });
        return;
      }
      player.team = team;
      player.ready = player.id === this.state.hostPlayerId;
      this.updateRoomMetadata();
    });

    this.onMessage('toggle_ready', (client) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      const player = this.state.players.get(playerId);
      if (!player || this.state.status !== 'LOBBY') return;
      if (player.id === this.state.hostPlayerId) return;
      player.ready = !player.ready;
    });

    this.onMessage('toggle_bots', (client) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (playerId !== this.state.hostPlayerId || this.state.status !== 'LOBBY') return;
      this.state.botFill = !this.state.botFill;
      this.updateRoomMetadata();
    });

    this.onMessage('select_map', (client, { mapIndex } = {}) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (playerId !== this.state.hostPlayerId || this.state.status !== 'LOBBY') return;
      if (!Number.isInteger(mapIndex)) return;
      const idx = ((mapIndex % PVP_MAP_NAMES.length) + PVP_MAP_NAMES.length) % PVP_MAP_NAMES.length;
      this.state.mapIndex = idx;
      this.state.mapName = PVP_MAP_NAMES[idx] || PVP_MAP_NAMES[0];
      this.updateRoomMetadata();
    });

    this.onMessage('start_game', (client) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (playerId !== this.state.hostPlayerId || this.state.status !== 'LOBBY') return;

      let blue = 0;
      let red = 0;
      let allReady = true;
      this.state.players.forEach((p) => {
        if (p.team === 'blue') blue++;
        if (p.team === 'red') red++;
        if (p.id !== this.state.hostPlayerId && !p.ready) allReady = false;
      });

      if (!this.state.botFill && this.state.players.size > 1 && (blue === 0 || red === 0)) {
        client.send('error', { message: 'Cần có người ở cả 2 đội hoặc bật AI Bot để bắt đầu.' });
        return;
      }
      if (!allReady) {
        client.send('error', { message: 'Tất cả thành viên phải bấm Sẵn Sàng trước khi bắt đầu.' });
        return;
      }

      this.startGame();
    });

    this.onMessage('ping', (client, ts) => {
      client.send('pong', ts);
    });

    this.onMessage('input', (client, input) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (!playerId || this.state.status !== 'PLAYING' || !this.game) return;
      setInputV2(this.game, playerId, input);
    });

    this.onMessage('fire_cannon', (client, payload) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (!playerId || this.state.status !== 'PLAYING' || !this.game) return;
      triggerCannonV2(this.game, playerId, payload?.yaw);
    });

    this.onMessage('fire_missile', (client, payload) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (!playerId || this.state.status !== 'PLAYING' || !this.game) return;
      triggerRocketV2(this.game, playerId, payload?.yaw);
    });

    this.onMessage('rematch', () => {
      if (this.state.status === 'PLAYING') return;
      this.resetRematch();
    });

    this.onMessage('kick_player', (client, { targetPlayerId } = {}) => {
      const hostId = this.sessionToPlayerId.get(client.sessionId);
      if (hostId !== this.state.hostPlayerId || this.state.status !== 'LOBBY') return;
      if (!targetPlayerId || targetPlayerId === hostId) return;

      const targetClient = this.playerIdToClient.get(targetPlayerId);
      if (targetClient) {
        targetClient.send('kicked', { message: 'Bạn đã bị chủ phòng mời ra khỏi phòng.' });
        targetClient.leave(4000);
      }
      this.removePlayer(targetPlayerId);
    });
  }

  onJoin(client, options = {}) {
    const rawName = typeof options.playerName === 'string' ? options.playerName.trim() : '';
    const playerName = rawName.slice(0, 20) || `Tanker-${Math.floor(100 + Math.random() * 900)}`;
    const existingId = options.playerId && this.state.players.has(options.playerId) ? options.playerId : null;

    if (existingId) {
      const player = this.state.players.get(existingId);
      player.connected = true;
      this.sessionToPlayerId.set(client.sessionId, existingId);
      this.playerIdToClient.set(existingId, client);
      if (this.game && this.game.tanks.has(existingId)) {
        this.game.tanks.get(existingId).online = true;
      }
      client.send('assigned', { playerId: existingId, roomCode: this.state.roomCode });
      if (this.game && this.state.status !== 'LOBBY') {
        client.send('full_state', buildFullStateV2(this.game));
      }
      this.updateRoomMetadata();
      return;
    }

    if (this.state.status !== 'LOBBY') {
      throw new Error('Trận đấu đang diễn ra, không thể tham gia.');
    }

    let blueCount = 0;
    let redCount = 0;
    this.state.players.forEach((p) => {
      if (p.team === 'blue') blueCount++;
      else redCount++;
    });

    const team = blueCount <= redCount ? 'blue' : 'red';
    const playerId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const isFirst = this.state.players.size === 0;

    const p = new TankV2PlayerSchema();
    p.id = playerId;
    p.name = playerName;
    p.team = team;
    p.seat = this.state.players.size;
    p.ready = isFirst;
    p.connected = true;
    p.lives = MAX_LIVES;
    p.kills = 0;
    p.deaths = 0;

    this.state.players.set(playerId, p);
    if (isFirst) {
      this.state.hostPlayerId = playerId;
    }

    this.sessionToPlayerId.set(client.sessionId, playerId);
    this.playerIdToClient.set(playerId, client);
    client.send('assigned', { playerId, roomCode: this.state.roomCode });
    this.updateRoomMetadata();
  }

  async onLeave(client, consented) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;

    this.sessionToPlayerId.delete(client.sessionId);
    if (this.playerIdToClient.get(playerId) === client) {
      this.playerIdToClient.delete(playerId);
    }

    const player = this.state.players.get(playerId);
    if (!player) return;

    if (this.state.status === 'LOBBY' || consented) {
      this.removePlayer(playerId);
      return;
    }

    player.connected = false;
    if (this.game && this.game.tanks.has(playerId)) {
      this.game.tanks.get(playerId).online = false;
      clearInputV2(this.game, playerId);
    }
    this.updateRoomMetadata();

    try {
      await this.allowReconnection(client, 30);
    } catch {
      if (this.state.status === 'LOBBY') {
        this.removePlayer(playerId);
      }
    }
  }

  removePlayer(playerId) {
    if (!this.state.players.has(playerId)) return;
    this.state.players.delete(playerId);
    this.playerIdToClient.delete(playerId);

    if (this.state.hostPlayerId === playerId) {
      const next = Array.from(this.state.players.values())[0];
      this.state.hostPlayerId = next ? next.id : '';
      if (next) next.ready = true;
    }
    this.updateRoomMetadata();
  }

  startGame() {
    this.game = createGameV2(this.roomData, this.state.mapIndex, this.state.botFill);
    this.syncedMap = this.game.map.map((row) => row.slice());

    this.state.status = 'PLAYING';
    this.state.mapIndex = this.game.mapIndex;
    this.state.mapName = this.game.mapName;
    this.state.tick = 0;
    this.state.countdown = Math.ceil(this.game.countdownTicks / TICK_RATE);
    this.state.blueEagleAlive = true;
    this.state.redEagleAlive = true;
    this.state.winner = '';
    this.state.gameOverReason = '';

    this.syncEngineToSchema();
    this.setPatchRate(0);
    this.broadcast('full_state', buildFullStateV2(this.game));
    this.broadcastPatch();
    this.updateRoomMetadata();
  }

  resetRematch() {
    this.game = null;
    this.syncedMap = null;
    this.state.status = 'LOBBY';
    this.state.mapIndex = pickMapIndex();
    this.state.mapName = PVP_MAP_NAMES[this.state.mapIndex] || PVP_MAP_NAMES[0];
    this.state.winner = '';
    this.state.gameOverReason = '';
    this.state.blueEagleAlive = true;
    this.state.redEagleAlive = true;
    this.state.tanks.clear();
    this.state.bullets.clear();
    this.state.drops.clear();
    this.state.wallHp.clear();

    this.state.players.forEach((p) => {
      p.ready = p.id === this.state.hostPlayerId;
      p.lives = MAX_LIVES;
      p.kills = 0;
      p.deaths = 0;
    });

    this.setPatchRate(50);
    this.updateRoomMetadata();
  }

  syncEngineToSchema() {
    const g = this.game;
    if (!g) return;

    this.state.tick = g.tick;
    this.state.countdown = Math.ceil(g.countdownTicks / TICK_RATE);
    this.state.blueEagleAlive = g.eagles.blue;
    this.state.redEagleAlive = g.eagles.red;

    // Tanks
    const activeTankIds = new Set();
    for (const t of g.tanks.values()) {
      activeTankIds.add(t.id);
      let st = this.state.tanks.get(t.id);
      if (!st) {
        st = new TankV2EntitySchema();
        st.id = t.id;
        st.name = t.name;
        st.team = t.team;
        st.isBot = t.isBot;
        st.maxHp = t.maxHp;
        this.state.tanks.set(t.id, st);
      }
      st.x = t.x;
      st.y = t.y;
      st.hullAngle = t.hullAngle;
      st.turretAngle = t.turretAngle;
      st.hp = t.hp;
      st.alive = t.alive;
      st.shield = t.shieldTicks > 0;
      st.lives = t.lives;
      st.kills = t.kills;
      st.deaths = t.deaths;
      st.missiles = t.missiles;
      st.reloadRatio = t.reloadTicks > 0 ? Math.min(1, t.reloadTicks / RELOAD_TICKS_MAX) : 0;
      st.online = t.online;
    }
    for (const id of Array.from(this.state.tanks.keys())) {
      if (!activeTankIds.has(id)) this.state.tanks.delete(id);
    }

    // Bullets
    const activeBulletIds = new Set();
    for (const b of g.bullets) {
      const key = String(b.id);
      activeBulletIds.add(key);
      let sb = this.state.bullets.get(key);
      if (!sb) {
        sb = new BulletV2EntitySchema();
        sb.id = b.id;
        sb.team = b.team;
        sb.ownerId = b.ownerId;
        sb.isMissile = b.isMissile;
        this.state.bullets.set(key, sb);
      }
      sb.x = b.x;
      sb.y = b.y;
      sb.vx = b.vx;
      sb.vy = b.vy;
      sb.angle = b.angle;
    }
    for (const key of Array.from(this.state.bullets.keys())) {
      if (!activeBulletIds.has(key)) this.state.bullets.delete(key);
    }

    // Drops
    const activeDropIds = new Set();
    for (const d of g.drops) {
      const key = String(d.id);
      activeDropIds.add(key);
      if (!this.state.drops.has(key)) {
        const sd = new DropV2EntitySchema();
        sd.id = d.id;
        sd.x = d.x;
        sd.y = d.y;
        sd.type = d.type;
        this.state.drops.set(key, sd);
      }
    }
    for (const key of Array.from(this.state.drops.keys())) {
      if (!activeDropIds.has(key)) this.state.drops.delete(key);
    }

    // Wall HP
    for (const [k, v] of Object.entries(g.wallHp)) {
      if (this.state.wallHp.get(k) !== v) this.state.wallHp.set(k, v);
    }
    for (const k of Array.from(this.state.wallHp.keys())) {
      if (!(k in g.wallHp)) this.state.wallHp.delete(k);
    }
  }

  diffAndBroadcastMap() {
    if (!this.game || !this.syncedMap) return;
    const changes = [];
    for (let r = 0; r < MAP_SIZE; r++) {
      for (let c = 0; c < MAP_SIZE; c++) {
        const v = this.game.map[r][c];
        if (this.syncedMap[r][c] !== v) {
          this.syncedMap[r][c] = v;
          changes.push([r, c, v]);
        }
      }
    }
    if (changes.length > 0) {
      this.broadcast('map_patch', changes);
    }
  }

  tick() {
    if (this.state.status !== 'PLAYING' || !this.game) return;

    stepGameV2(this.game);
    const events = drainEventsV2(this.game);

    this.syncEngineToSchema();
    this.diffAndBroadcastMap();

    if (events.length > 0) {
      this.broadcast('events', events);
    }

    this.broadcastPatch();

    if (this.game.over) {
      this.finishMatch();
    }
  }

  finishMatch() {
    const g = this.game;
    this.state.status = 'FINISHED';
    this.state.winner = g.winner || '';
    this.state.gameOverReason = g.reason || '';

    if (g.winner === 'blue') this.state.blueScore++;
    else if (g.winner === 'red') this.state.redScore++;

    const history = this.parsedRoundHistory;
    history.push({
      round: this.state.currentRound,
      winner: g.winner,
      reason: g.reason,
      mapName: g.mapName,
      blueScore: this.state.blueScore,
      redScore: this.state.redScore,
      finishedAt: Date.now()
    });
    this.state.roundHistoryJson = JSON.stringify(history.slice(-20));
    this.state.currentRound++;

    this.setPatchRate(50);
    this.broadcast('game_over', {
      winner: g.winner,
      reason: g.reason,
      blueScore: this.state.blueScore,
      redScore: this.state.redScore
    });
    this.broadcastPatch();
    this.updateRoomMetadata();
  }
}
