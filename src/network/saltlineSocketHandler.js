// Saltline 3D Tactical FPS — 4-Player Online PvP Server Handler (Socket.IO)
const MAX_PLAYERS = 8;
const ROUND_WIN_LIMIT = 5; // First to 5 rounds wins the match
const ROUND_INTERMISSION_MS = 4000;
const SPAWN_PROTECT_MS = 2000;
const CS_START_MONEY = 1500;
const CS_MAX_MONEY = 16000;
const FREE_START_MONEY = 99999;
const FREE_MAX_MONEY = 99999;
const CS_WIN_REWARD = 3250;
const CS_LOSS_BONUS = [1400, 1900, 2400, 2900, 3400];
const HEADSHOT_BONUS = 100;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function getKillReward(weaponId, isFree) {
  if (isFree) return 800;
  if (weaponId === 'knife' || weaponId === 'axe' || weaponId === 'katana' || weaponId === 'chicken') return 1500;
  if (weaponId === 'm3') return 900;
  if (weaponId === 'mp5' || weaponId === 'p90' || weaponId === 'mac10') return 600;
  if (weaponId === 'awp') return 100;
  return 300;
}

const SHOP_ITEMS = {
  usp: { slot: 'secondary', price: 0, name: 'USP Tactical' },
  g34: { slot: 'secondary', price: 500, name: 'Glock 34 Gen 6' },
  deagle: { slot: 'secondary', price: 650, name: 'Desert Eagle' },
  p250: { slot: 'secondary', price: 300, name: 'P250 Compact' },
  fiveseven: { slot: 'secondary', price: 500, name: 'FN Five-seveN' },
  revolver: { slot: 'secondary', price: 700, name: 'R8 Revolver .44' },
  m3: { slot: 'primary', price: 1500, name: 'M3 Shotgun' },
  mp5: { slot: 'primary', price: 1200, name: 'MP5 Navy' },
  p90: { slot: 'primary', price: 1800, name: 'FN P90' },
  pac9: { slot: 'primary', price: 2200, name: 'PAC-9 Carbine' },
  ak47: { slot: 'primary', price: 2500, name: 'AK-47 (CS 1.6)' },
  m4a1: { slot: 'primary', price: 2700, name: 'M4A1 (CS 1.6)' },
  famas: { slot: 'primary', price: 2050, name: 'FAMAS F1' },
  aug: { slot: 'primary', price: 3300, name: 'Steyr AUG A3' },
  sg553: { slot: 'primary', price: 3000, name: 'SG 553 Scoped' },
  mac10: { slot: 'primary', price: 1050, name: 'MAC-10 SMG' },
  honey_badger: { slot: 'primary', price: 2400, name: 'Q Honey Badger' },
  ssg08: { slot: 'primary', price: 1700, name: 'SSG 08 Scout' },
  m249: { slot: 'primary', price: 5200, name: 'M249 SAW (51)' },
  awp: { slot: 'primary', price: 4200, name: 'LS7 / AWP Sniper' },
  kevlar: { slot: 'armor', price: 800, name: 'Kevlar + Helmet' },
  he: { slot: 'grenade', price: 300, max: 3, name: 'Bom Nổ (HE Grenade)' },
  flash: { slot: 'grenade', price: 200, max: 4, name: 'Bom Choáng (Flashbang)' },
  knife: { slot: 'melee', price: 0, name: 'Dao Găm Chiến Thuật' },
  axe: { slot: 'melee', price: 1200, name: 'Rìu Chiến BC-Axe (CF)' },
  katana: { slot: 'melee', price: 1800, name: 'Kiếm Katana (CF)' },
  chicken: { slot: 'melee', price: 900, name: 'Con Gà Cao Su (CF)' }
};

const CT_SKINS = ['ct_gign', 'ct_sas', 'ct_seal'];
const T_SKINS = ['t_phoenix', 't_leet', 't_arctic'];

function pickSkin(room, side) {
  const pool = side === 'red' ? T_SKINS : CT_SKINS;
  const used = new Set();
  for (const p of room.players.values()) {
    if (p.skinId) used.add(p.skinId);
  }
  const avail = pool.filter((s) => !used.has(s));
  const list = avail.length > 0 ? avail : pool;
  return list[Math.floor(Math.random() * list.length)];
}

const VALID_MAPS = ['cs_italy', 'cs_minecraft', 'berth4'];

const rooms = new Map(); // roomCode -> room
const socketToRoom = new Map(); // socket.id -> { roomCode, playerId }

function genRoomCode() {
  let code = 'SL';
  for (let i = 0; i < 4; i++) {
    code += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
  }
  return rooms.has(code) ? genRoomCode() : code;
}

function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

function sanitizeName(raw) {
  const s = typeof raw === 'string' ? raw.trim().slice(0, 18) : '';
  return s || `Breacher-${Math.floor(100 + Math.random() * 900)}`;
}

function pickTeam(room) {
  if (room.mode !== 'tdm') return 'ffa';
  let blue = 0;
  let red = 0;
  for (const p of room.players.values()) {
    if (p.team === 'blue') blue++;
    else if (p.team === 'red') red++;
  }
  return blue <= red ? 'blue' : 'red';
}

function serializeRoom(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      roundWins: p.roundWins || 0,
      hp: p.hp,
      armor: p.armor,
      money: p.money,
      primaryWeapon: p.primaryWeapon,
      secondaryWeapon: p.secondaryWeapon,
      meleeWeapon: p.meleeWeapon || 'knife',
      activeWeapon: p.activeWeapon,
      heCount: p.heCount ?? 0,
      flashCount: p.flashCount ?? 0,
      alive: p.alive,
      spawnIdx: p.spawnIdx,
      spawnSide: p.spawnSide || (p.team === 'red' ? 'red' : 'blue'),
      skinId: p.skinId || (p.team === 'red' ? T_SKINS[0] : CT_SKINS[0])
    });
  }
  return {
    roomCode: room.roomCode,
    hostPlayerId: room.hostPlayerId,
    mode: room.mode,
    economyMode: room.economyMode || 'cs',
    mapId: room.mapId || 'cs_italy',
    status: room.status,
    maxPlayers: MAX_PLAYERS,
    timeLeft: room.timeLeft,
    round: room.round || 1,
    roundState: room.roundState || 'ACTIVE',
    roundWinLimit: ROUND_WIN_LIMIT,
    scores: { ...room.scores },
    killLimit: ROUND_WIN_LIMIT,
    winner: room.winner,
    players
  };
}

function listSummaries() {
  const out = [];
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;
    const host = room.players.get(room.hostPlayerId);
    let blueCount = 0;
    let redCount = 0;
    const playerList = [];
    for (const p of room.players.values()) {
      if (p.team === 'blue') blueCount++;
      else if (p.team === 'red') redCount++;
      playerList.push({ name: p.name, team: p.team, alive: Boolean(p.alive) });
    }
    out.push({
      roomCode: room.roomCode,
      hostName: host ? host.name : 'Host',
      mode: room.mode,
      mapId: room.mapId || 'cs_italy',
      economyMode: room.economyMode || 'cs',
      status: room.status,
      round: room.round || 1,
      scores: { ...room.scores },
      blueCount,
      redCount,
      players: playerList,
      playerCount: room.players.size,
      maxPlayers: MAX_PLAYERS,
      joinable: room.players.size < MAX_PLAYERS && room.status !== 'FINISHED'
    });
  }
  return out;
}

function broadcastRoom(io, room) {
  io.to(`sl:${room.roomCode}`).emit('sl:room_update', serializeRoom(room));
}

function stopMatchTimer(room) {
  if (room.timer) {
    clearInterval(room.timer);
    room.timer = null;
  }
  if (room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
  }
}

function finishMatch(io, room, winnerLabel) {
  if (room.status === 'FINISHED') return;
  stopMatchTimer(room);
  room.status = 'FINISHED';
  room.roundState = 'FINISHED';
  room.winner = winnerLabel;
  io.to(`sl:${room.roomCode}`).emit('sl:match_end', {
    winner: winnerLabel,
    room: serializeRoom(room)
  });
  broadcastRoom(io, room);
}

function getSideAliveCounts(room) {
  let totalBlue = 0, aliveBlue = 0, totalRed = 0, aliveRed = 0;
  for (const p of room.players.values()) {
    const side = p.spawnSide === 'red' ? 'red' : 'blue';
    if (side === 'blue') {
      totalBlue++;
      if (p.alive) aliveBlue++;
    } else {
      totalRed++;
      if (p.alive) aliveRed++;
    }
  }
  return { totalBlue, aliveBlue, totalRed, aliveRed };
}

function startNextRound(io, room) {
  if (!room || room.status !== 'PLAYING') return;
  if (room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
  }
  room.round = (room.round || 1) + 1;
  room.roundState = 'ACTIVE';
  room.sideSpawnCursor = { blue: 0, red: 0 };
  const isCsEcon = (room.economyMode || 'cs') === 'cs';

  for (const p of room.players.values()) {
    const side = p.spawnSide === 'red' ? 'red' : 'blue';
    const survived = Boolean(p.alive);
    p.hp = 100;
    if (isCsEcon) {
      // Authentic CS: survivors keep their primary, armor & leftover grenades; dead players reset to pistol + knife!
      if (!survived) {
        p.armor = 0;
        p.primaryWeapon = '';
        p.secondaryWeapon = 'usp';
        p.meleeWeapon = 'knife';
        p.activeWeapon = 'usp';
        p.heCount = 0;
        p.flashCount = 0;
      } else {
        p.activeWeapon = p.primaryWeapon || p.secondaryWeapon || 'usp';
      }
    } else {
      p.armor = 0;
      p.heCount = 1;
      p.flashCount = 2;
    }
    p.alive = true;
    p.spawnIdx = (room.sideSpawnCursor[side]++) % 4;
    p.spawnProtectUntil = Date.now() + SPAWN_PROTECT_MS;
  }

  const serialized = serializeRoom(room);
  io.to(`sl:${room.roomCode}`).emit('sl:round_start', {
    round: room.round,
    scores: { ...room.scores },
    room: serialized
  });
  broadcastRoom(io, room);
}

function endRound(io, room, winnerSide, winnerLabel, ffaWinnerId = null) {
  if (!room || room.status !== 'PLAYING' || room.roundState !== 'ACTIVE') return;
  room.roundState = 'INTERMISSION';

  const isCsEcon = (room.economyMode || 'cs') === 'cs';
  const maxMoney = isCsEcon ? CS_MAX_MONEY : FREE_MAX_MONEY;
  if (!room.lossStreak) room.lossStreak = { blue: 0, red: 0 };

  if (room.mode === 'tdm') {
    if (winnerSide === 'blue') {
      room.scores.blue = (room.scores.blue || 0) + 1;
      room.lossStreak.blue = 0;
      room.lossStreak.red = Math.min(4, (room.lossStreak.red || 0) + 1);
    } else if (winnerSide === 'red') {
      room.scores.red = (room.scores.red || 0) + 1;
      room.lossStreak.red = 0;
      room.lossStreak.blue = Math.min(4, (room.lossStreak.blue || 0) + 1);
    }
    for (const p of room.players.values()) {
      const won = p.team === winnerSide;
      const bonus = isCsEcon
        ? (won ? CS_WIN_REWARD : CS_LOSS_BONUS[Math.min(4, Math.max(0, (room.lossStreak[p.team] || 1) - 1))])
        : (won ? 1200 : 600);
      p.money = Math.min(maxMoney, p.money + bonus);
    }
  } else if (ffaWinnerId) {
    const wp = room.players.get(ffaWinnerId);
    if (wp) {
      wp.roundWins = (wp.roundWins || 0) + 1;
      wp.money = Math.min(maxMoney, wp.money + (isCsEcon ? CS_WIN_REWARD : 1200));
    }
    for (const p of room.players.values()) {
      if (p.id !== ffaWinnerId) p.money = Math.min(maxMoney, p.money + (isCsEcon ? 1900 : 600));
    }
  }

  const serialized = serializeRoom(room);
  io.to(`sl:${room.roomCode}`).emit('sl:round_end', {
    round: room.round,
    winnerSide,
    winnerLabel,
    scores: { ...room.scores },
    nextRoundIn: ROUND_INTERMISSION_MS / 1000,
    room: serialized
  });
  broadcastRoom(io, room);

  // Check if someone reached ROUND_WIN_LIMIT
  if (room.mode === 'tdm') {
    if (room.scores.blue >= ROUND_WIN_LIMIT) {
      room.roundTimer = setTimeout(() => finishMatch(io, room, 'ĐỘI XANH (CT)'), 2200);
      return;
    }
    if (room.scores.red >= ROUND_WIN_LIMIT) {
      room.roundTimer = setTimeout(() => finishMatch(io, room, 'ĐỘI ĐỎ (T)'), 2200);
      return;
    }
  } else if (ffaWinnerId) {
    const wp = room.players.get(ffaWinnerId);
    if (wp && wp.roundWins >= ROUND_WIN_LIMIT) {
      room.roundTimer = setTimeout(() => finishMatch(io, room, wp.name), 2200);
      return;
    }
  }

  room.roundTimer = setTimeout(() => startNextRound(io, room), ROUND_INTERMISSION_MS);
}

function checkRoundEnd(io, room) {
  if (!room || room.status !== 'PLAYING' || room.roundState !== 'ACTIVE') return false;
  if (room.mode === 'tdm') {
    const { totalBlue, aliveBlue, totalRed, aliveRed } = getSideAliveCounts(room);
    if (totalBlue === 0 || totalRed === 0) return false;
    if (aliveBlue === 0 && aliveRed === 0) {
      endRound(io, room, 'draw', 'HÒA ROUND!');
      return true;
    }
    if (aliveBlue === 0) {
      endRound(io, room, 'red', 'ĐỘI ĐỎ (T) THẮNG ROUND!');
      return true;
    }
    if (aliveRed === 0) {
      endRound(io, room, 'blue', 'ĐỘI XANH (CT) THẮNG ROUND!');
      return true;
    }
    return false;
  }

  // FFA round-based: last player standing wins the round (requires >= 2 players)
  if (room.players.size < 2) return false;
  const alive = [];
  for (const p of room.players.values()) {
    if (p.alive) alive.push(p);
  }
  if (alive.length === 1) {
    endRound(io, room, 'ffa', `${alive[0].name} THẮNG ROUND!`, alive[0].id);
    return true;
  }
  if (alive.length === 0) {
    endRound(io, room, 'draw', 'HÒA ROUND!');
    return true;
  }
  return false;
}

function startMatch(io, room) {
  stopMatchTimer(room);
  room.status = 'PLAYING';
  room.round = 1;
  room.roundState = 'ACTIVE';
  room.timeLeft = 0;
  room.scores = { blue: 0, red: 0 };
  room.lossStreak = { blue: 0, red: 0 };
  room.winner = '';
  const isCsEcon = (room.economyMode || 'cs') === 'cs';

  room.sideSpawnCursor = { blue: 0, red: 0 };
  for (const p of room.players.values()) {
    p.skinId = '';
  }

  let idx = 0;
  for (const p of room.players.values()) {
    const side = room.mode === 'tdm'
      ? (p.team === 'red' ? 'red' : 'blue')
      : (idx++ % 2 === 0 ? 'blue' : 'red');
    p.kills = 0;
    p.deaths = 0;
    p.roundWins = 0;
    p.hp = 100;
    p.armor = 0;
    p.money = isCsEcon ? CS_START_MONEY : FREE_START_MONEY;
    p.primaryWeapon = isCsEcon ? '' : 'pac9';
    p.secondaryWeapon = 'usp';
    p.meleeWeapon = 'knife';
    p.activeWeapon = isCsEcon ? 'usp' : 'pac9';
    p.heCount = isCsEcon ? 0 : 1;
    p.flashCount = isCsEcon ? 0 : 2;
    p.alive = true;
    p.spawnSide = side;
    p.spawnIdx = (room.sideSpawnCursor[side]++) % 4;
    p.skinId = pickSkin(room, side);
    p.lastPos = null;
    p.spawnProtectUntil = Date.now() + SPAWN_PROTECT_MS;
  }

  // No round countdown timer — rounds end purely by eliminating one entire side!
  io.to(`sl:${room.roomCode}`).emit('sl:match_start', serializeRoom(room));
}

function removeFromRoom(io, socket) {
  const link = socketToRoom.get(socket.id);
  if (!link) return;
  socketToRoom.delete(socket.id);

  const room = rooms.get(link.roomCode);
  if (!room) return;

  socket.leave(`sl:${room.roomCode}`);
  const removed = room.players.get(link.playerId);
  room.players.delete(link.playerId);

  if (removed) {
    io.to(`sl:${room.roomCode}`).emit('sl:p_left', { playerId: link.playerId, name: removed.name });
  }

  if (room.players.size === 0) {
    stopMatchTimer(room);
    rooms.delete(room.roomCode);
    return;
  }

  if (room.hostPlayerId === link.playerId) {
    const next = room.players.values().next().value;
    room.hostPlayerId = next ? next.id : '';
  }

  broadcastRoom(io, room);
  if (room.status === 'PLAYING') {
    checkRoundEnd(io, room);
  }
}

export function registerSaltlineSocketHandlers(io, socket) {
  socket.on('sl:list_rooms', (_data, ack) => {
    reply(ack, { ok: true, rooms: listSummaries() });
  });

  socket.on('sl:create_room', (payload = {}, ack) => {
    removeFromRoom(io, socket);
    const roomCode = genRoomCode();
    const mode = payload.mode === 'ffa' ? 'ffa' : 'tdm';
    const mapId = VALID_MAPS.includes(payload.mapId) ? payload.mapId : 'cs_italy';
    const playerId = `sl_${socket.id.slice(0, 8)}`;
    const playerName = sanitizeName(payload.playerName);

    const room = {
      roomCode,
      hostPlayerId: playerId,
      mode,
      economyMode: payload.economyMode === 'free' ? 'free' : 'cs',
      mapId,
      status: 'LOBBY',
      timeLeft: 0,
      round: 1,
      roundState: 'ACTIVE',
      scores: { blue: 0, red: 0 },
      lossStreak: { blue: 0, red: 0 },
      winner: '',
      timer: null,
      roundTimer: null,
      nextSpawn: 0,
      sideSpawnCursor: { blue: 0, red: 0 },
      players: new Map()
    };

    const initSide = 'blue';
    room.players.set(playerId, {
      id: playerId,
      socketId: socket.id,
      name: playerName,
      team: mode === 'tdm' ? 'blue' : 'ffa',
      kills: 0,
      deaths: 0,
      hp: 100,
      armor: 0,
      money: CS_START_MONEY,
      primaryWeapon: '',
      secondaryWeapon: 'usp',
      meleeWeapon: 'knife',
      activeWeapon: 'usp',
      heCount: 0,
      flashCount: 0,
      alive: true,
      spawnSide: initSide,
      spawnIdx: (room.sideSpawnCursor[initSide]++) % 4,
      skinId: pickSkin(room, initSide),
      lastPos: null,
      spawnProtectUntil: 0
    });

    rooms.set(roomCode, room);
    socketToRoom.set(socket.id, { roomCode, playerId });
    socket.join(`sl:${roomCode}`);

    reply(ack, { ok: true, playerId, room: serializeRoom(room) });
  });

  socket.on('sl:join_room', (payload = {}, ack) => {
    const code = typeof payload.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
    const room = rooms.get(code);
    if (!room) {
      return reply(ack, { ok: false, error: 'Không tìm thấy phòng ' + code });
    }
    if (room.players.size >= MAX_PLAYERS) {
      return reply(ack, { ok: false, error: `Phòng đã đủ ${MAX_PLAYERS}/${MAX_PLAYERS} người chơi.` });
    }
    if (room.status === 'FINISHED') {
      return reply(ack, { ok: false, error: 'Trận đấu đã kết thúc.' });
    }

    removeFromRoom(io, socket);
    const playerId = `sl_${socket.id.slice(0, 8)}`;
    const playerName = sanitizeName(payload.playerName);
    const team = pickTeam(room);
    if (!room.sideSpawnCursor) room.sideSpawnCursor = { blue: 0, red: 0 };
    const spawnSide = room.mode === 'tdm'
      ? (team === 'red' ? 'red' : 'blue')
      : ((room.players.size % 2 === 0) ? 'blue' : 'red');
    const spawnIdx = (room.sideSpawnCursor[spawnSide]++) % 4;
    const skinId = pickSkin(room, spawnSide);

    const isCsEcon = (room.economyMode || 'cs') === 'cs';
    room.players.set(playerId, {
      id: playerId,
      socketId: socket.id,
      name: playerName,
      team,
      kills: 0,
      deaths: 0,
      hp: 100,
      armor: 0,
      money: isCsEcon ? CS_START_MONEY : FREE_START_MONEY,
      primaryWeapon: isCsEcon ? '' : 'pac9',
      secondaryWeapon: 'usp',
      meleeWeapon: 'knife',
      activeWeapon: isCsEcon ? 'usp' : 'pac9',
      heCount: isCsEcon ? 0 : 1,
      flashCount: isCsEcon ? 0 : 2,
      alive: true,
      spawnSide,
      spawnIdx,
      skinId,
      lastPos: null,
      spawnProtectUntil: Date.now() + SPAWN_PROTECT_MS
    });

    socketToRoom.set(socket.id, { roomCode: code, playerId });
    socket.join(`sl:${code}`);

    const serialized = serializeRoom(room);
    reply(ack, { ok: true, playerId, room: serialized });
    broadcastRoom(io, room);

    if (room.status === 'PLAYING') {
      socket.emit('sl:match_start', serialized);
    }
  });

  socket.on('sl:leave_room', () => {
    removeFromRoom(io, socket);
  });

  socket.on('sl:switch_team', ({ team } = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'LOBBY' || room.mode !== 'tdm') return;
    if (team !== 'blue' && team !== 'red') return;
    const p = room.players.get(link.playerId);
    if (!p) return;

    let count = 0;
    for (const other of room.players.values()) {
      if (other.team === team) count++;
    }
    if (count >= Math.ceil(MAX_PLAYERS / 2)) return;
    p.team = team;
    p.spawnSide = team;
    p.skinId = '';
    p.skinId = pickSkin(room, team);
    broadcastRoom(io, room);
  });

  socket.on('sl:set_mode', ({ mode } = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'LOBBY' || room.hostPlayerId !== link.playerId) return;
    const nextMode = mode === 'tdm' ? 'tdm' : 'ffa';
    if (room.mode === nextMode) return;
    room.mode = nextMode;
    for (const p of room.players.values()) p.skinId = '';
    let i = 0;
    for (const p of room.players.values()) {
      const side = (i++ % 2 === 0) ? 'blue' : 'red';
      p.team = nextMode === 'tdm' ? side : 'ffa';
      p.spawnSide = side;
      p.skinId = pickSkin(room, side);
    }
    broadcastRoom(io, room);
  });

  socket.on('sl:set_map', ({ mapId } = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'LOBBY' || room.hostPlayerId !== link.playerId) return;
    const nextMap = VALID_MAPS.includes(mapId) ? mapId : 'cs_italy';
    if (room.mapId === nextMap) return;
    room.mapId = nextMap;
    broadcastRoom(io, room);
  });

  socket.on('sl:set_economy', ({ economyMode } = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'LOBBY' || room.hostPlayerId !== link.playerId) return;
    const nextEcon = economyMode === 'free' ? 'free' : 'cs';
    if (room.economyMode === nextEcon) return;
    room.economyMode = nextEcon;
    broadcastRoom(io, room);
  });

  socket.on('sl:start_match', () => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.hostPlayerId !== link.playerId || room.status === 'PLAYING') return;
    startMatch(io, room);
  });

  socket.on('sl:rematch', () => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status === 'PLAYING') return;
    startMatch(io, room);
  });

  // High-frequency player transform relay
  socket.on('sl:state', (st) => {
    const link = socketToRoom.get(socket.id);
    if (!link || !st) return;
    const room = rooms.get(link.roomCode);
    const p = room ? room.players.get(link.playerId) : null;
    if (p) {
      p.lastPos = { x: st.x, y: st.y, z: st.z };
    }
    socket.to(`sl:${link.roomCode}`).emit('sl:p_state', {
      id: link.playerId,
      x: st.x,
      y: st.y,
      z: st.z,
      yaw: st.yaw,
      pitch: st.pitch,
      crouch: Boolean(st.crouch),
      ads: Boolean(st.ads),
      speed: st.speed || 0,
      weapon: st.weapon || (p && p.activeWeapon) || 'usp'
    });
  });

  // Shot tracer relay
  socket.on('sl:shoot', (sh) => {
    const link = socketToRoom.get(socket.id);
    if (!link || !sh) return;
    const room = rooms.get(link.roomCode);
    const shooter = room ? room.players.get(link.playerId) : null;
    socket.to(`sl:${link.roomCode}`).emit('sl:p_shoot', {
      id: link.playerId,
      ox: sh.ox,
      oy: sh.oy,
      oz: sh.oz,
      tx: sh.tx,
      ty: sh.ty,
      tz: sh.tz,
      weapon: sh.weapon || (shooter && shooter.activeWeapon) || 'pac9'
    });
  });

  // Authoritative hit & elimination handling
  socket.on('sl:hit', (payload = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'PLAYING') return;

    const attacker = room.players.get(link.playerId);
    const target = room.players.get(payload.targetId);
    if (!attacker || !target || !attacker.alive || !target.alive) return;
    if (attacker.id === target.id) return;
    if (room.mode === 'tdm' && attacker.team === target.team) return;
    if (Date.now() < target.spawnProtectUntil) return;

    const rawDmg = Number(payload.dmg) || 28;
    const baseDmg = Math.max(5, Math.min(220, Math.round(rawDmg)));
    let hpDmg = baseDmg;
    if (target.armor > 0) {
      const absorbed = Math.min(target.armor, Math.round(baseDmg * 0.45));
      target.armor -= absorbed;
      hpDmg = Math.max(4, baseDmg - absorbed);
    }
    target.hp = Math.max(0, target.hp - hpDmg);
    const killed = target.hp <= 0;

    io.to(`sl:${room.roomCode}`).emit('sl:p_damaged', {
      targetId: target.id,
      attackerId: attacker.id,
      dmg: hpDmg,
      hp: target.hp,
      armor: target.armor,
      headshot: Boolean(payload.headshot),
      killed,
      fromX: payload.fromX,
      fromY: payload.fromY,
      fromZ: payload.fromZ
    });

    if (killed) {
      target.alive = false;
      target.deaths++;
      attacker.kills++;
      const isFree = (room.economyMode || 'cs') === 'free';
      const maxMoney = isFree ? FREE_MAX_MONEY : CS_MAX_MONEY;
      const reward = getKillReward(attacker.activeWeapon, isFree) + (payload.headshot ? HEADSHOT_BONUS : 0);
      attacker.money = Math.min(maxMoney, attacker.money + reward);

      const killerPos = attacker.lastPos
        ? { x: attacker.lastPos.x, y: attacker.lastPos.y, z: attacker.lastPos.z }
        : (payload.fromX !== undefined
          ? { x: payload.fromX, y: payload.fromY || 1.5, z: payload.fromZ }
          : null);

      io.to(`sl:${room.roomCode}`).emit('sl:p_killed', {
        victimId: target.id,
        victimName: target.name,
        killerId: attacker.id,
        killerName: attacker.name,
        killerPos,
        weapon: attacker.activeWeapon,
        headshot: Boolean(payload.headshot),
        reward,
        scores: room.scores
      });

      broadcastRoom(io, room);

      // Round-based elimination: no mid-round respawn; check if an entire side is eliminated
      checkRoundEnd(io, room);
    }
  });

  // Half-Life / CS Buy Menu command
  socket.on('sl:buy', ({ itemId } = {}, ack) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return reply(ack, { ok: false, error: 'Chưa vào phòng.' });
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'PLAYING') return reply(ack, { ok: false, error: 'Chưa vào trận.' });
    const p = room.players.get(link.playerId);
    if (!p || !p.alive) return reply(ack, { ok: false, error: 'Cần còn sống để mua đồ.' });

    const item = SHOP_ITEMS[itemId];
    if (!item) return reply(ack, { ok: false, error: 'Vật phẩm không tồn tại.' });

    if (item.slot === 'armor' && p.armor >= 100) {
      return reply(ack, { ok: false, error: 'Giáp đã đầy 100.' });
    }
    if (item.slot === 'grenade') {
      const cur = itemId === 'he' ? (p.heCount || 0) : (p.flashCount || 0);
      if (cur >= (item.max || 1)) {
        return reply(ack, { ok: false, error: `Đã mang tối đa ${item.name} (${item.max}).` });
      }
    }
    if (p.money < item.price) {
      return reply(ack, { ok: false, error: `Không đủ tiền! Cần $${item.price}.` });
    }

    p.money -= item.price;
    if (item.slot === 'armor') {
      p.armor = 100;
    } else if (item.slot === 'grenade') {
      if (itemId === 'he') p.heCount = (p.heCount || 0) + 1;
      else p.flashCount = (p.flashCount || 0) + 1;
    } else if (item.slot === 'melee') {
      p.meleeWeapon = itemId;
      p.activeWeapon = itemId;
    } else if (item.slot === 'primary') {
      p.primaryWeapon = itemId;
      p.activeWeapon = itemId;
    } else if (item.slot === 'secondary') {
      p.secondaryWeapon = itemId;
      p.activeWeapon = itemId;
    }

    broadcastRoom(io, room);
    reply(ack, {
      ok: true,
      itemId,
      money: p.money,
      armor: p.armor,
      heCount: p.heCount || 0,
      flashCount: p.flashCount || 0,
      meleeWeapon: p.meleeWeapon || 'knife',
      activeWeapon: (item.slot === 'primary' || item.slot === 'secondary' || item.slot === 'melee') ? p.activeWeapon : null
    });
  });

  // Fast 1-round-trip Batch Buy (Full Combo / Rebuy: Armor + Gun + Grenades)
  socket.on('sl:buy_batch', ({ items } = {}, ack) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return reply(ack, { ok: false, error: 'Chưa vào phòng.' });
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'PLAYING') return reply(ack, { ok: false, error: 'Chưa vào trận.' });
    const p = room.players.get(link.playerId);
    if (!p || !p.alive) return reply(ack, { ok: false, error: 'Cần còn sống để mua đồ.' });
    if (!Array.isArray(items) || items.length === 0) return reply(ack, { ok: false, error: 'Danh sách mua trống.' });

    const bought = [];
    const skipped = [];
    let equipWeapon = null;
    const capped = items.slice(0, 12);

    for (const rawId of capped) {
      const itemId = String(rawId || '');
      const item = SHOP_ITEMS[itemId];
      if (!item) continue;

      if (item.slot === 'armor' && p.armor >= 100) {
        skipped.push(itemId);
        continue;
      }
      if (item.slot === 'grenade') {
        const cur = itemId === 'he' ? (p.heCount || 0) : (p.flashCount || 0);
        if (cur >= (item.max || 1)) {
          skipped.push(itemId);
          continue;
        }
      }
      if (item.slot === 'primary' && p.primaryWeapon === itemId) {
        skipped.push(itemId);
        continue;
      }
      if (item.slot === 'secondary' && p.secondaryWeapon === itemId) {
        skipped.push(itemId);
        continue;
      }
      if (item.slot === 'melee' && p.meleeWeapon === itemId) {
        skipped.push(itemId);
        continue;
      }
      if (p.money < item.price) {
        skipped.push(itemId);
        continue;
      }

      p.money -= item.price;
      bought.push(itemId);
      if (item.slot === 'armor') {
        p.armor = 100;
      } else if (item.slot === 'grenade') {
        if (itemId === 'he') p.heCount = (p.heCount || 0) + 1;
        else p.flashCount = (p.flashCount || 0) + 1;
      } else if (item.slot === 'melee') {
        p.meleeWeapon = itemId;
        if (!equipWeapon) equipWeapon = itemId;
      } else if (item.slot === 'primary') {
        p.primaryWeapon = itemId;
        p.activeWeapon = itemId;
        equipWeapon = itemId;
      } else if (item.slot === 'secondary') {
        p.secondaryWeapon = itemId;
        if (!p.primaryWeapon) {
          p.activeWeapon = itemId;
          equipWeapon = itemId;
        }
      }
    }

    if (bought.length > 0) {
      broadcastRoom(io, room);
    }
    reply(ack, {
      ok: bought.length > 0,
      error: bought.length === 0 ? 'Đã đủ đồ hoặc không đủ tiền!' : null,
      bought,
      skipped,
      money: p.money,
      armor: p.armor,
      heCount: p.heCount || 0,
      flashCount: p.flashCount || 0,
      primaryWeapon: p.primaryWeapon || null,
      secondaryWeapon: p.secondaryWeapon || 'usp',
      meleeWeapon: p.meleeWeapon || 'knife',
      activeWeapon: equipWeapon
    });
  });

  // Throw HE Grenade / Flashbang relay
  socket.on('sl:throw_grenade', (payload = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'PLAYING' || room.roundState !== 'ACTIVE') return;
    const p = room.players.get(link.playerId);
    if (!p || !p.alive) return;
    const type = payload.type === 'flash' ? 'flash' : 'he';
    if (type === 'he') {
      if ((p.heCount || 0) <= 0) return;
      p.heCount--;
    } else {
      if ((p.flashCount || 0) <= 0) return;
      p.flashCount--;
    }
    socket.to(`sl:${room.roomCode}`).emit('sl:p_grenade', {
      throwerId: p.id,
      type,
      ox: Number(payload.ox) || 0,
      oy: Number(payload.oy) || 1.5,
      oz: Number(payload.oz) || 0,
      vx: Number(payload.vx) || 0,
      vy: Number(payload.vy) || 0,
      vz: Number(payload.vz) || 0
    });
    broadcastRoom(io, room);
  });

  // Authoritative HE Grenade splash damage
  socket.on('sl:he_explode', (payload = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room || room.status !== 'PLAYING' || room.roundState !== 'ACTIVE') return;
    const attacker = room.players.get(link.playerId);
    if (!attacker) return;
    const ex = Number(payload.x);
    const ey = Number(payload.y);
    const ez = Number(payload.z);
    if (!Number.isFinite(ex) || !Number.isFinite(ey) || !Number.isFinite(ez)) return;

    const RADIUS = 8.5;
    let anyKilled = false;
    for (const target of room.players.values()) {
      if (!target.alive || !target.lastPos) continue;
      if (Date.now() < target.spawnProtectUntil) continue;
      if (room.mode === 'tdm' && target.id !== attacker.id && target.team === attacker.team) continue;

      const dx = target.lastPos.x - ex;
      const dy = (target.lastPos.y + 0.9) - ey;
      const dz = target.lastPos.z - ez;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > RADIUS) continue;

      let rawDmg = Math.round(96 * Math.pow(1 - dist / RADIUS, 1.15));
      if (target.id === attacker.id) rawDmg = Math.round(rawDmg * 0.5);
      if (rawDmg < 4) continue;

      let hpDmg = rawDmg;
      if (target.armor > 0) {
        const absorbed = Math.min(target.armor, Math.round(rawDmg * 0.35));
        target.armor -= absorbed;
        hpDmg = Math.max(4, rawDmg - absorbed);
      }
      target.hp = Math.max(0, target.hp - hpDmg);
      const killed = target.hp <= 0;

      io.to(`sl:${room.roomCode}`).emit('sl:p_damaged', {
        targetId: target.id,
        attackerId: attacker.id,
        dmg: hpDmg,
        hp: target.hp,
        armor: target.armor,
        headshot: false,
        killed,
        fromX: ex,
        fromY: ey,
        fromZ: ez
      });

      if (killed) {
        anyKilled = true;
        target.alive = false;
        target.deaths++;
        if (target.id !== attacker.id) {
          const isFree = (room.economyMode || 'cs') === 'free';
          const maxMoney = isFree ? FREE_MAX_MONEY : CS_MAX_MONEY;
          const heReward = getKillReward('he', isFree);
          attacker.kills++;
          attacker.money = Math.min(maxMoney, attacker.money + heReward);
        }
        const isFreeEv = (room.economyMode || 'cs') === 'free';
        io.to(`sl:${room.roomCode}`).emit('sl:p_killed', {
          victimId: target.id,
          victimName: target.name,
          killerId: attacker.id,
          killerName: attacker.name,
          killerPos: { x: ex, y: ey, z: ez },
          weapon: 'he',
          headshot: false,
          reward: target.id === attacker.id ? 0 : getKillReward('he', isFreeEv),
          scores: room.scores
        });
      }
    }
    broadcastRoom(io, room);
    if (anyKilled) checkRoundEnd(io, room);
  });

  socket.on('sl:weapon_switch', ({ weaponId } = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room) return;
    const p = room.players.get(link.playerId);
    if (!p) return;
    if (weaponId && (weaponId === p.primaryWeapon || weaponId === p.secondaryWeapon || (p.meleeWeapon && weaponId === p.meleeWeapon))) {
      p.activeWeapon = weaponId;
      broadcastRoom(io, room);
    }
  });
}

export function handleSaltlineDisconnect(io, socket) {
  removeFromRoom(io, socket);
}
