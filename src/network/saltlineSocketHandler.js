// Saltline 3D Tactical FPS — 4-Player Online PvP Server Handler (Socket.IO)
const MAX_PLAYERS = 4;
const MATCH_DURATION_SEC = 180; // 3 minutes
const FFA_KILL_LIMIT = 15;
const TDM_KILL_LIMIT = 20;
const RESPAWN_MS = 3000;
const SPAWN_PROTECT_MS = 2000;
const START_MONEY = 99999;
const MAX_MONEY = 99999;
const KILL_REWARD = 800;
const HEADSHOT_BONUS = 200;
const RESPAWN_STIPEND = 300;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const SHOP_ITEMS = {
  usp: { slot: 'secondary', price: 0, name: 'USP Tactical' },
  g34: { slot: 'secondary', price: 500, name: 'Glock 34 Gen 6' },
  deagle: { slot: 'secondary', price: 650, name: 'Desert Eagle' },
  m3: { slot: 'primary', price: 1500, name: 'M3 Shotgun' },
  mp5: { slot: 'primary', price: 1200, name: 'MP5 Navy' },
  p90: { slot: 'primary', price: 1800, name: 'FN P90' },
  pac9: { slot: 'primary', price: 0, name: 'PAC-9 Carbine' },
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
  kevlar: { slot: 'armor', price: 800, name: 'Kevlar + Helmet' }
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

const VALID_MAPS = ['cs_italy', 'berth4'];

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
      hp: p.hp,
      armor: p.armor,
      money: p.money,
      primaryWeapon: p.primaryWeapon,
      secondaryWeapon: p.secondaryWeapon,
      activeWeapon: p.activeWeapon,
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
    mapId: room.mapId || 'cs_italy',
    status: room.status,
    maxPlayers: MAX_PLAYERS,
    timeLeft: room.timeLeft,
    scores: { ...room.scores },
    killLimit: room.mode === 'tdm' ? TDM_KILL_LIMIT : FFA_KILL_LIMIT,
    winner: room.winner,
    players
  };
}

function listSummaries() {
  const out = [];
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;
    const host = room.players.get(room.hostPlayerId);
    out.push({
      roomCode: room.roomCode,
      hostName: host ? host.name : 'Host',
      mode: room.mode,
      mapId: room.mapId || 'cs_italy',
      status: room.status,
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
}

function finishMatch(io, room, winnerLabel) {
  if (room.status === 'FINISHED') return;
  stopMatchTimer(room);
  room.status = 'FINISHED';
  room.winner = winnerLabel;
  io.to(`sl:${room.roomCode}`).emit('sl:match_end', {
    winner: winnerLabel,
    room: serializeRoom(room)
  });
  broadcastRoom(io, room);
}

function computeTimeWinner(room) {
  if (room.mode === 'tdm') {
    if (room.scores.blue > room.scores.red) return 'ĐỘI XANH (BLUE)';
    if (room.scores.red > room.scores.blue) return 'ĐỘI ĐỎ (RED)';
    return 'HÒA NHAU (DRAW)';
  }
  let best = null;
  for (const p of room.players.values()) {
    if (!best || p.kills > best.kills) best = p;
  }
  return best ? best.name : 'DRAW';
}

function startMatch(io, room) {
  stopMatchTimer(room);
  room.status = 'PLAYING';
  room.timeLeft = MATCH_DURATION_SEC;
  room.scores = { blue: 0, red: 0 };
  room.winner = '';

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
    p.hp = 100;
    p.armor = 0;
    p.money = START_MONEY;
    p.primaryWeapon = 'pac9';
    p.secondaryWeapon = 'usp';
    p.activeWeapon = 'pac9';
    p.alive = true;
    p.spawnSide = side;
    p.spawnIdx = (room.sideSpawnCursor[side]++) % 4;
    p.skinId = pickSkin(room, side);
    p.lastPos = null;
    p.spawnProtectUntil = Date.now() + SPAWN_PROTECT_MS;
  }

  io.to(`sl:${room.roomCode}`).emit('sl:match_start', serializeRoom(room));

  room.timer = setInterval(() => {
    if (room.status !== 'PLAYING') {
      stopMatchTimer(room);
      return;
    }
    room.timeLeft = Math.max(0, room.timeLeft - 1);
    io.to(`sl:${room.roomCode}`).emit('sl:tick', {
      timeLeft: room.timeLeft,
      scores: room.scores
    });
    if (room.timeLeft <= 0) {
      finishMatch(io, room, computeTimeWinner(room));
    }
  }, 1000);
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
}

export function registerSaltlineSocketHandlers(io, socket) {
  socket.on('sl:list_rooms', (_data, ack) => {
    reply(ack, { ok: true, rooms: listSummaries() });
  });

  socket.on('sl:create_room', (payload = {}, ack) => {
    removeFromRoom(io, socket);
    const roomCode = genRoomCode();
    const mode = payload.mode === 'tdm' ? 'tdm' : 'ffa';
    const mapId = VALID_MAPS.includes(payload.mapId) ? payload.mapId : 'cs_italy';
    const playerId = `sl_${socket.id.slice(0, 8)}`;
    const playerName = sanitizeName(payload.playerName);

    const room = {
      roomCode,
      hostPlayerId: playerId,
      mode,
      mapId,
      status: 'LOBBY',
      timeLeft: MATCH_DURATION_SEC,
      scores: { blue: 0, red: 0 },
      winner: '',
      timer: null,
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
      money: START_MONEY,
      primaryWeapon: 'pac9',
      secondaryWeapon: 'usp',
      activeWeapon: 'pac9',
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
      return reply(ack, { ok: false, error: 'Phòng đã đủ 4/4 người chơi.' });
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

    room.players.set(playerId, {
      id: playerId,
      socketId: socket.id,
      name: playerName,
      team,
      kills: 0,
      deaths: 0,
      hp: 100,
      armor: 0,
      money: START_MONEY,
      primaryWeapon: 'pac9',
      secondaryWeapon: 'usp',
      activeWeapon: 'pac9',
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
    if (count >= 2) return;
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
      speed: st.speed || 0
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
      const reward = KILL_REWARD + (payload.headshot ? HEADSHOT_BONUS : 0);
      attacker.money = Math.min(MAX_MONEY, attacker.money + reward);
      if (room.mode === 'tdm') {
        room.scores[attacker.team] = (room.scores[attacker.team] || 0) + 1;
      }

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

      // Check win condition
      if (room.mode === 'tdm') {
        if (room.scores[attacker.team] >= TDM_KILL_LIMIT) {
          finishMatch(io, room, attacker.team === 'blue' ? 'ĐỘI XANH (BLUE)' : 'ĐỘI ĐỎ (RED)');
          return;
        }
      } else if (attacker.kills >= FFA_KILL_LIMIT) {
        finishMatch(io, room, attacker.name);
        return;
      }

      // Schedule respawn
      const targetId = target.id;
      const roomCode = room.roomCode;
      setTimeout(() => {
        const r = rooms.get(roomCode);
        if (!r || r.status !== 'PLAYING') return;
        const p = r.players.get(targetId);
        if (!p) return;
        p.hp = 100;
        p.armor = 0;
        p.money = Math.min(MAX_MONEY, p.money + RESPAWN_STIPEND);
        p.alive = true;
        if (!r.sideSpawnCursor) r.sideSpawnCursor = { blue: 0, red: 0 };
        const side = p.spawnSide === 'red' ? 'red' : 'blue';
        p.spawnIdx = (r.sideSpawnCursor[side]++) % 4;
        p.spawnProtectUntil = Date.now() + SPAWN_PROTECT_MS;
        io.to(`sl:${roomCode}`).emit('sl:p_respawn', {
          playerId: p.id,
          spawnSide: side,
          spawnIdx: p.spawnIdx
        });
        broadcastRoom(io, r);
      }, RESPAWN_MS);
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
    if (p.money < item.price) {
      return reply(ack, { ok: false, error: `Không đủ tiền! Cần $${item.price}.` });
    }

    p.money -= item.price;
    if (item.slot === 'armor') {
      p.armor = 100;
    } else if (item.slot === 'primary') {
      p.primaryWeapon = itemId;
      p.activeWeapon = itemId;
    } else if (item.slot === 'secondary') {
      p.secondaryWeapon = itemId;
      p.activeWeapon = itemId;
    }

    broadcastRoom(io, room);
    reply(ack, { ok: true, itemId, money: p.money, armor: p.armor, activeWeapon: p.activeWeapon });
  });

  socket.on('sl:weapon_switch', ({ weaponId } = {}) => {
    const link = socketToRoom.get(socket.id);
    if (!link) return;
    const room = rooms.get(link.roomCode);
    if (!room) return;
    const p = room.players.get(link.playerId);
    if (!p) return;
    if (weaponId === p.primaryWeapon || weaponId === p.secondaryWeapon) {
      p.activeWeapon = weaponId;
      broadcastRoom(io, room);
    }
  });
}

export function handleSaltlineDisconnect(io, socket) {
  removeFromRoom(io, socket);
}
