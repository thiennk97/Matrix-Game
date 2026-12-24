import { Room } from 'colyseus';
import {
  TankRoomStateSchema,
  TankPlayerSchema,
  TankEntitySchema,
  BulletEntitySchema,
  DropEntitySchema
} from './tankSchema.js';
import {
  createGame,
  stepGame,
  drainEvents,
  buildSnapshot,
  buildFullState,
  enqueueCommand,
  setInput,
  clearInput,
  MAX_LIVES
} from '../core/tankEngine.js';
import { PVP_MAP_NAMES } from '../core/tankMaps.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 6;
const MAX_PER_TEAM = 3;

function generateTankRoomCode() {
  let code = 'TK';
  for (let i = 0; i < 4; i++) {
    code += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
  }
  return code;
}

function pickMapIndex() {
  return Math.floor(Math.random() * PVP_MAP_NAMES.length);
}

export class TankColyseusRoom extends Room {
  maxClients = MAX_PLAYERS;

  onCreate(options = {}) {
    const state = new TankRoomStateSchema();
    state.roomCode = options.roomCode || generateTankRoomCode();
    state.status = 'LOBBY';
    state.mapIndex = pickMapIndex();
    state.mapName = PVP_MAP_NAMES[state.mapIndex] || PVP_MAP_NAMES[0];
    state.blueEagleAlive = true;
    state.redEagleAlive = true;
    state.blueScore = 0;
    state.redScore = 0;
    const requestedMatches = parseInt(options.matchesPerRound, 10);
    state.matchesPerRound = Number.isInteger(requestedMatches) && requestedMatches > 0 ? requestedMatches : 5;
    state.currentRound = 1;
    state.roundHistoryJson = '[]';
    state.createdAt = Date.now();

    this.setState(state);
    this.game = null;
    this.sessionToPlayerId = new Map(); // sessionId -> playerId
    this.playerIdToClient = new Map(); // playerId -> client

    // Lobby uses a light 20Hz patch rate; during PLAYING we turn off the separate patch timer
    // and call broadcastPatch() immediately at the end of each exact 60.0Hz fixed tick.
    this.setPatchRate(50);
    this.setFixedTimestep(() => this.tick(), 60);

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
    // Return live schema player instances so mutations in tankEngine (lives, kills, deaths) update room state directly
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

      if (this.state.players.size > 1 && (blue === 0 || red === 0)) {
        client.send('error', { message: 'Cần có người ở cả 2 đội (Xanh & Đỏ) để đối kháng.' });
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

    this.onMessage('cmd', (client, cmd) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (!playerId || this.state.status !== 'PLAYING' || !this.game) return;
      enqueueCommand(this.game, playerId, cmd?.n, cmd?.dir, cmd?.f, cmd?.m);
    });

    this.onMessage('input', (client, input) => {
      const playerId = this.sessionToPlayerId.get(client.sessionId);
      if (!playerId || this.state.status !== 'PLAYING' || !this.game) return;
      setInput(this.game, playerId, input);
    });

    this.onMessage('rematch', (client) => {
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
        targetClient.leave();
      }
    });
  }

  startGame() {
    this.state.status = 'PLAYING';
    this.state.winner = '';
    this.state.gameOverReason = '';
    this.state.mapIndex = pickMapIndex();
    this.state.mapName = PVP_MAP_NAMES[this.state.mapIndex] || PVP_MAP_NAMES[0];
    this.state.tick = 0;
    this.state.countdown = 3;
    this.state.blueEagleAlive = true;
    this.state.redEagleAlive = true;

    // Reset stats
    this.state.players.forEach((p) => {
      p.lives = MAX_LIVES;
      p.kills = 0;
      p.deaths = 0;
    });

    this.game = createGame(this.roomData, this.state.mapIndex);

    // Initial state setup
    this.state.tanks.clear();
    this.state.bullets.clear();
    this.state.drops.clear();
    this.state.wallHp.clear();

    for (const [pos, hp] of this.game.wallHp.entries()) {
      this.state.wallHp.set(pos, hp);
    }

    for (const tank of this.game.tanks.values()) {
      const te = new TankEntitySchema();
      te.id = tank.id;
      te.x = tank.x;
      te.y = tank.y;
      te.dir = tank.dir;
      te.alive = tank.alive;
      te.ack = tank.ack;
      te.shield = this.game.tick < tank.shieldUntil;
      te.lives = MAX_LIVES;
      te.kills = 0;
      te.deaths = 0;
      te.online = true;
      this.state.tanks.set(tank.id, te);
    }

    // Broadcast full_state BEFORE the PLAYING patch so clients have the fresh map ready
    // before TankPvPGame mounts, preventing stale previous-match map state from loading.
    const fullState = buildFullState(this.game, this.roomData);
    this.broadcast('full_state', fullState);

    // Lock patching directly to the 60Hz fixed simulation tick to eliminate timer phase lag.
    this.setPatchRate(null);
    this.broadcastPatch();
    this.updateRoomMetadata();
  }

  ensureValidHost() {
    const currentHost = this.state.hostPlayerId ? this.state.players.get(this.state.hostPlayerId) : null;
    if (currentHost && currentHost.connected) {
      currentHost.ready = true;
      return;
    }
    let nextHost = null;
    for (const p of this.state.players.values()) {
      if (p.connected) {
        nextHost = p;
        break;
      }
    }
    if (nextHost) {
      this.state.hostPlayerId = nextHost.id;
      nextHost.ready = true;
    } else if (!currentHost) {
      this.state.hostPlayerId = '';
    }
  }

  onAuth(client, options = {}) {
    if (options.resume) {
      const playerId = options.playerId;
      if (!playerId || !this.state.players.has(playerId)) {
        throw new Error('Phiên chơi cũ đã hết hạn.');
      }
      return true;
    }
    if (this.state.status !== 'LOBBY') {
      throw new Error('Phòng đang trong trận đấu.');
    }
    const trimmedName = String(options.playerName || '').trim();
    if (!trimmedName) {
      throw new Error('Vui lòng nhập tên người chơi.');
    }
    return true;
  }

  resetRematch() {
    this.state.status = 'LOBBY';
    this.state.winner = '';
    this.state.gameOverReason = '';
    this.state.tick = 0;
    this.state.countdown = 0;
    this.state.mapIndex = pickMapIndex();
    this.state.mapName = PVP_MAP_NAMES[this.state.mapIndex] || PVP_MAP_NAMES[0];
    this.game = null;
    this.state.tanks.clear();
    this.state.bullets.clear();
    this.state.drops.clear();

    // Drop players who disconnected/forfeited during the previous match so they don't block the next round
    for (const [id, p] of Array.from(this.state.players.entries())) {
      if (!p.connected) {
        this.state.players.delete(id);
        this.playerIdToClient.delete(id);
      }
    }

    this.ensureValidHost();

    this.state.players.forEach((p) => {
      p.lives = MAX_LIVES;
      p.kills = 0;
      p.deaths = 0;
      p.ready = p.id === this.state.hostPlayerId;
    });

    this.setPatchRate(50);
    this.broadcastPatch();
    this.updateRoomMetadata();
  }

  onJoin(client, options = {}) {
    let playerId = options.playerId;
    const playerName = String(options.playerName || 'Chiến binh').trim().slice(0, 24);

    // Check if player reconnecting to their seat
    let player = playerId ? this.state.players.get(playerId) : null;
    if (player) {
      player.connected = true;
      this.sessionToPlayerId.set(client.sessionId, playerId);
      this.playerIdToClient.set(playerId, client);
      this.ensureValidHost();
      if (this.state.status === 'PLAYING' && this.game) {
        client.send('full_state', buildFullState(this.game, this.roomData));
      }
      this.updateRoomMetadata();
      return;
    }

    // New player
    playerId = playerId || client.sessionId;
    let blueCount = 0;
    let redCount = 0;
    this.state.players.forEach((p) => {
      if (p.team === 'blue') blueCount++;
      if (p.team === 'red') redCount++;
    });

    const team = blueCount <= redCount ? 'blue' : 'red';
    const seat = this.state.players.size;
    const existingHost = this.state.hostPlayerId ? this.state.players.get(this.state.hostPlayerId) : null;
    const isHost = this.state.players.size === 0 || !existingHost || !existingHost.connected;

    if (isHost) {
      this.state.hostPlayerId = playerId;
    }

    player = new TankPlayerSchema();
    player.id = playerId;
    player.name = playerName;
    player.team = team;
    player.seat = seat;
    player.ready = isHost;
    player.connected = true;
    player.lives = MAX_LIVES;
    player.kills = 0;
    player.deaths = 0;

    this.state.players.set(playerId, player);
    this.sessionToPlayerId.set(client.sessionId, playerId);
    this.playerIdToClient.set(playerId, client);

    this.ensureValidHost();
    this.updateRoomMetadata();
    client.send('session_info', { playerId, roomCode: this.state.roomCode });
  }

  async onLeave(client, consented) {
    const playerId = this.sessionToPlayerId.get(client.sessionId);
    if (!playerId) return;

    const player = this.state.players.get(playerId);
    if (!player) return;

    if (this.state.status === 'LOBBY' || (this.state.status === 'FINISHED' && consented)) {
      this.state.players.delete(playerId);
      this.sessionToPlayerId.delete(client.sessionId);
      this.playerIdToClient.delete(playerId);

      if (this.state.players.size === 0) {
        return; // Room will automatically dispose
      }

      this.ensureValidHost();
      this.updateRoomMetadata();
    } else {
      // In-game disconnect (or unclean disconnect on FINISHED screen)
      player.connected = false;
      this.sessionToPlayerId.delete(client.sessionId);
      this.playerIdToClient.delete(playerId);

      const te = this.state.tanks.get(playerId);
      if (te) te.online = false;

      // Immediately transfer host if the host disconnected so remaining players are never stuck
      if (playerId === this.state.hostPlayerId) {
        this.ensureValidHost();
        this.updateRoomMetadata();
      }

      // Allow 60 seconds grace period to reconnect
      try {
        if (!consented) {
          const reconnectedClient = await this.allowReconnection(client, 60);
          this.sessionToPlayerId.set(reconnectedClient.sessionId, playerId);
          this.playerIdToClient.set(playerId, reconnectedClient);
          player.connected = true;
          if (!this.state.players.has(playerId)) {
            player.ready = false;
            this.state.players.set(playerId, player);
          }
          if (te) te.online = true;
          this.ensureValidHost();
          reconnectedClient.send('session_info', { playerId, roomCode: this.state.roomCode });
          if (this.state.status === 'PLAYING' && this.game) {
            reconnectedClient.send('full_state', buildFullState(this.game, this.roomData));
          }
        } else {
          // Explicitly left: forfeit seat
          this.forfeitPlayer(playerId);
        }
      } catch {
        // Reconnect timed out
        if (this.state.status === 'LOBBY') {
          this.state.players.delete(playerId);
          this.ensureValidHost();
        } else {
          this.forfeitPlayer(playerId);
        }
      }
      this.updateRoomMetadata();
    }
  }

  forfeitPlayer(playerId) {
    const player = this.state.players.get(playerId);
    if (!player) return;
    player.connected = false;
    player.lives = 0;

    const te = this.state.tanks.get(playerId);
    if (te) {
      te.online = false;
      te.alive = false;
      te.lives = 0;
    }

    if (this.game) {
      clearInput(this.game, playerId);
      const tank = this.game.tanks.get(playerId);
      if (tank) {
        tank.alive = false;
        tank.input = { dir: -1, fire: false };
      }
      if (!this.game.result) {
        const teamAlive = Array.from(this.state.players.values()).some((p) => p.team === player.team && p.lives > 0);
        if (!teamAlive) {
          this.game.result = {
            winner: player.team === 'blue' ? 'red' : 'blue',
            reason: 'lives',
            destroyedTeam: player.team
          };
        }
      }
    }

    this.ensureValidHost();
  }

  tick() {
    if (this.state.status !== 'PLAYING' || !this.game) return;

    const result = stepGame(this.game, this.roomData);
    this.state.tick = this.game.tick;
    this.state.countdown = Math.max(0, Math.ceil((this.game.startTick - this.game.tick) / 60));
    this.state.blueEagleAlive = this.game.eagles.blue;
    this.state.redEagleAlive = this.game.eagles.red;

    // Sync active tanks
    for (const tank of this.game.tanks.values()) {
      let te = this.state.tanks.get(tank.id);
      if (!te) {
        te = new TankEntitySchema();
        te.id = tank.id;
        this.state.tanks.set(tank.id, te);
      }
      te.x = tank.x;
      te.y = tank.y;
      te.dir = tank.dir;
      te.alive = tank.alive;
      te.ack = tank.ack;
      te.shield = this.game.tick < tank.shieldUntil;

      const p = this.state.players.get(tank.id);
      if (p) {
        te.lives = p.lives;
        te.kills = p.kills;
        te.deaths = p.deaths;
        te.missiles = tank.missiles || 0;
        te.online = p.connected;
      }
    }

    // Sync bullets using Spawn/Destroy only: bullet velocity is strictly constant, so
    // writing (x, y, t) once on spawn sends 0 bytes per flying bullet on subsequent ticks.
    const liveBulletIds = new Set();
    for (const b of this.game.bullets) {
      const idStr = String(b.id);
      liveBulletIds.add(idStr);
      if (!this.state.bullets.has(idStr)) {
        const be = new BulletEntitySchema();
        be.id = b.id;
        be.x = b.x;
        be.y = b.y;
        be.t = this.game.tick;
        be.dir = b.dir;
        be.team = b.team;
        be.o = b.ownerId;
        be.c = b.cmd;
        be.m = Boolean(b.isMissile);
        this.state.bullets.set(idStr, be);
      }
    }
    // Remove dead bullets
    for (const key of this.state.bullets.keys()) {
      if (!liveBulletIds.has(key)) {
        this.state.bullets.delete(key);
      }
    }

    // Sync drops (missile pickups)
    const liveDropIds = new Set();
    for (const d of (this.game.drops || [])) {
      const idStr = String(d.id);
      liveDropIds.add(idStr);
      let de = this.state.drops.get(idStr);
      if (!de) {
        de = new DropEntitySchema();
        de.id = d.id;
        this.state.drops.set(idStr, de);
      }
      de.x = d.x;
      de.y = d.y;
      de.type = d.type;
    }
    for (const key of this.state.drops.keys()) {
      if (!liveDropIds.has(key)) {
        this.state.drops.delete(key);
      }
    }

    // Sync tile / wall HP changes
    for (const [coord, hp] of this.game.wallHp.entries()) {
      if (this.state.wallHp.get(coord) !== hp) {
        this.state.wallHp.set(coord, hp);
      }
    }

    // Drain transient events and broadcast right before the locked state patch so client
    // receives tank_events + state patch in exact lockstep on the same tick.
    const events = drainEvents(this.game);
    if (events.length > 0) {
      this.broadcast('tank_events', events);
    }

    if (result) {
      this.state.status = 'FINISHED';
      this.state.winner = result.winner;
      this.state.gameOverReason = result.reason;
      if (result.winner === 'blue') this.state.blueScore++;
      else if (result.winner === 'red') this.state.redScore++;

      let completedRound = null;
      const targetWins = this.state.matchesPerRound;
      if (targetWins > 0 && (this.state.blueScore >= targetWins || this.state.redScore >= targetWins)) {
        const roundWinner = this.state.blueScore >= targetWins ? 'blue' : 'red';

        completedRound = {
          round: this.state.currentRound,
          winner: roundWinner,
          blueScore: this.state.blueScore,
          redScore: this.state.redScore,
          targetWins,
          totalMatches: this.state.blueScore + this.state.redScore,
          finishedAt: Date.now()
        };

        const history = this.parsedRoundHistory;
        history.push(completedRound);
        this.state.roundHistoryJson = JSON.stringify(history);

        // Reset series score to 0 - 0 for next round and advance round counter
        this.state.currentRound++;
        this.state.blueScore = 0;
        this.state.redScore = 0;
      }

      const snapshot = buildSnapshot(this.game, this.roomData, drainEvents(this.game));

      this.broadcastPatch();
      this.setPatchRate(50);

      this.broadcast('tank_game_over', {
        winner: result.winner,
        reason: result.reason,
        destroyedTeam: result.destroyedTeam,
        snapshot,
        room: this.roomData,
        completedRound
      });
      this.updateRoomMetadata();
      return;
    }

    // Flush this tick's state diff immediately instead of waiting for a second timer
    this.broadcastPatch();
  }

  onDispose() {
    this.sessionToPlayerId.clear();
    this.playerIdToClient.clear();
    this.game = null;
  }
}
  