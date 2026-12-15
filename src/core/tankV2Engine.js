import {
  getPvPStageMap,
  PVP_MAP_NAMES,
  PVP_SPAWN_POINTS,
  MAP_SIZE,
  TILE_EMPTY,
  TILE_BRICK,
  TILE_STEEL,
  TILE_WATER,
  TILE_BASE_BLUE,
  TILE_BASE_RED,
  TILE_FORT_BLUE,
  TILE_FORT_RED
} from './tankMaps.js';

// Tank V2 — Saltline-Style 3D FPS Combat Engine (60Hz authoritative)
export const TICK_RATE = 60;
export const TILE_SIZE = 16;
export const WORLD_SIZE = MAP_SIZE * TILE_SIZE; // 416 x 416
export const TANK_RADIUS = 4.6; // Breathable radius inside 16-unit corridors
export const TANK_MAX_HP = 100;
export const MAX_LIVES = 3;

const MOVE_SPEED = 1.65; // world units / tick (99 u/s)
const SPRINT_MULT = 1.42;
const ACCEL = 0.32;
const FRICTION = 0.28;

// Main Rail-Cannon (authoritative hitscan raycast)
const CANNON_COOLDOWN_TICKS = 16; // ~0.27s (crisp semi/auto tactical cannon)
const CANNON_DAMAGE = 34; // 3 hits to kill
const CANNON_RANGE = 340;
const CANNON_HIT_PAD = 2.4;

// Heavy Rocket Launcher (fast projectile + big 3x3 shockwave)
const ROCKET_SPEED = 9.0; // 540 u/s — fast, punchy, easy to lead
const ROCKET_DIRECT_DAMAGE = 95;
const ROCKET_SPLASH_DAMAGE = 65;
const ROCKET_COOLDOWN_TICKS = 36; // 0.6s
const ROCKET_REGEN_TICKS = 600; // +1 rocket every 10s
const ROCKET_START_AMMO = 3;
const MAX_ROCKETS_HELD = 5;
const ROCKET_DROP_CHANCE = 0.16;

const RESPAWN_TICKS = 120; // 2.0s
const SHIELD_TICKS = 150; // 2.5s
const COUNTDOWN_TICKS = 90; // 1.5s
const FORT_WALL_HP = 5;

const BOT_NAMES = ['IRON-BOT', 'VIPER-AI', 'TITAN-BOT', 'GHOST-AI', 'APEX-BOT', 'NOVA-AI'];

function normalizeAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(a, b, t) {
  return normalizeAngle(a + normalizeAngle(b - a) * t);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function isSolidTile(tile) {
  return (
    tile === TILE_BRICK ||
    tile === TILE_STEEL ||
    tile === TILE_WATER ||
    tile === TILE_FORT_BLUE ||
    tile === TILE_FORT_RED ||
    tile === TILE_BASE_BLUE ||
    tile === TILE_BASE_RED
  );
}

function isBlockingSightTile(tile) {
  return (
    tile === TILE_BRICK ||
    tile === TILE_STEEL ||
    tile === TILE_FORT_BLUE ||
    tile === TILE_FORT_RED ||
    tile === TILE_BASE_BLUE ||
    tile === TILE_BASE_RED
  );
}

function cloneMap(mapIndex) {
  const src = getPvPStageMap(mapIndex);
  return src.map((row) => row.slice());
}

function initWallHp(map) {
  const wallHp = {};
  for (let r = 0; r < MAP_SIZE; r++) {
    for (let c = 0; c < MAP_SIZE; c++) {
      if (map[r][c] === TILE_FORT_BLUE || map[r][c] === TILE_FORT_RED) {
        wallHp[`${r},${c}`] = FORT_WALL_HP;
      }
    }
  }
  return wallHp;
}

function spawnPointFor(team, slotIdx) {
  const list = PVP_SPAWN_POINTS[team] || PVP_SPAWN_POINTS.blue;
  const pt = list[slotIdx % list.length];
  return {
    x: pt.x + 8,
    y: pt.y + 8,
    angle: team === 'blue' ? 0 : Math.PI
  };
}

function pushEvent(game, ev) {
  game.events.push(ev);
}

export function createGameV2(room, mapIndex = 0, botFill = true) {
  const idx = ((mapIndex % PVP_MAP_NAMES.length) + PVP_MAP_NAMES.length) % PVP_MAP_NAMES.length;
  const map = cloneMap(idx);
  const wallHp = initWallHp(map);

  const game = {
    mapIndex: idx,
    mapName: PVP_MAP_NAMES[idx] || `Arena ${idx + 1}`,
    map,
    wallHp,
    tick: 0,
    countdownTicks: COUNTDOWN_TICKS,
    tanks: new Map(),
    bullets: [],
    drops: [],
    nextBulletId: 1,
    nextDropId: 1,
    eagles: { blue: true, red: true },
    events: [],
    over: false,
    winner: null,
    reason: null
  };

  const teamCounts = { blue: 0, red: 0 };

  for (const player of room.players) {
    const team = player.team === 'red' ? 'red' : 'blue';
    const slot = teamCounts[team]++;
    const sp = spawnPointFor(team, slot);

    player.lives = MAX_LIVES;
    player.kills = 0;
    player.deaths = 0;

    game.tanks.set(player.id, {
      id: player.id,
      name: player.name,
      team,
      isBot: false,
      slot,
      x: sp.x,
      y: sp.y,
      vx: 0,
      vy: 0,
      hullAngle: sp.angle,
      turretAngle: sp.angle,
      hp: TANK_MAX_HP,
      maxHp: TANK_MAX_HP,
      alive: true,
      respawnTicks: 0,
      shieldTicks: SHIELD_TICKS,
      reloadTicks: 0,
      missileCooldown: 0,
      missileRegenTicks: ROCKET_REGEN_TICKS,
      missiles: ROCKET_START_AMMO,
      lives: MAX_LIVES,
      kills: 0,
      deaths: 0,
      online: player.connected !== false,
      playerRef: player,
      input: {
        moveForward: 0,
        moveRight: 0,
        sprint: false,
        yaw: sp.angle,
        fire: false
      }
    });
  }

  if (botFill) {
    let botIdx = 0;
    const ensureMinPerTeam = room.players.length <= 2 ? 2 : 1;
    for (const team of ['blue', 'red']) {
      const target = teamCounts[team] === 0 ? ensureMinPerTeam : 0;
      for (let i = 0; i < target; i++) {
        const slot = teamCounts[team]++;
        const sp = spawnPointFor(team, slot);
        const botId = `bot_${team}_${slot}`;
        game.tanks.set(botId, {
          id: botId,
          name: BOT_NAMES[botIdx++ % BOT_NAMES.length],
          team,
          isBot: true,
          slot,
          x: sp.x,
          y: sp.y,
          vx: 0,
          vy: 0,
          hullAngle: sp.angle,
          turretAngle: sp.angle,
          hp: TANK_MAX_HP,
          maxHp: TANK_MAX_HP,
          alive: true,
          respawnTicks: 0,
          shieldTicks: SHIELD_TICKS,
          reloadTicks: 24,
          missileCooldown: 0,
          missileRegenTicks: ROCKET_REGEN_TICKS,
          missiles: 0,
          lives: MAX_LIVES,
          kills: 0,
          deaths: 0,
          online: true,
          playerRef: null,
          input: {
            moveForward: 0,
            moveRight: 0,
            sprint: false,
            yaw: sp.angle,
            fire: false
          },
          ai: {
            steerDir: 0,
            steerTimer: 0,
            stuckTicks: 0,
            lastX: sp.x,
            lastY: sp.y,
            fireDelay: 25
          }
        });
      }
    }
  }

  return game;
}

export function setInputV2(game, playerId, input) {
  if (!game || !input) return;
  const tank = game.tanks.get(playerId);
  if (!tank || tank.isBot) return;

  if (typeof input.moveForward === 'number' && Number.isFinite(input.moveForward)) {
    tank.input.moveForward = clamp(input.moveForward, -1, 1);
  }
  if (typeof input.moveRight === 'number' && Number.isFinite(input.moveRight)) {
    tank.input.moveRight = clamp(input.moveRight, -1, 1);
  }
  if (typeof input.sprint === 'boolean') {
    tank.input.sprint = input.sprint;
  }
  if (typeof input.yaw === 'number' && Number.isFinite(input.yaw)) {
    tank.input.yaw = normalizeAngle(input.yaw);
  }
  if (typeof input.fire === 'boolean') {
    tank.input.fire = input.fire;
  }
}

export function triggerRocketV2(game, playerId, yaw) {
  if (!game || game.over || game.countdownTicks > 0) return;
  const tank = game.tanks.get(playerId);
  if (!tank || !tank.alive) return;
  if (tank.missiles <= 0 || tank.missileCooldown > 0) return;

  if (typeof yaw === 'number' && Number.isFinite(yaw)) {
    tank.turretAngle = normalizeAngle(yaw);
    tank.input.yaw = tank.turretAngle;
  }
  spawnRocket(game, tank);
}

export function triggerCannonV2(game, playerId, yaw) {
  if (!game || game.over || game.countdownTicks > 0) return;
  const tank = game.tanks.get(playerId);
  if (!tank || !tank.alive || tank.reloadTicks > 0) return;

  if (typeof yaw === 'number' && Number.isFinite(yaw)) {
    tank.turretAngle = normalizeAngle(yaw);
    tank.input.yaw = tank.turretAngle;
  }
  fireHitscanCannon(game, tank);
}

export function clearInputV2(game, playerId) {
  if (!game) return;
  const tank = game.tanks.get(playerId);
  if (!tank) return;
  tank.input.moveForward = 0;
  tank.input.moveRight = 0;
  tank.input.sprint = false;
  tank.input.fire = false;
}

function circleCollidesMap(map, cx, cy, radius) {
  if (cx - radius < 0 || cx + radius > WORLD_SIZE || cy - radius < 0 || cy + radius > WORLD_SIZE) {
    return true;
  }
  const minCol = Math.max(0, Math.floor((cx - radius) / TILE_SIZE));
  const maxCol = Math.min(MAP_SIZE - 1, Math.floor((cx + radius) / TILE_SIZE));
  const minRow = Math.max(0, Math.floor((cy - radius) / TILE_SIZE));
  const maxRow = Math.min(MAP_SIZE - 1, Math.floor((cy + radius) / TILE_SIZE));

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      if (!isSolidTile(map[r][c])) continue;
      const rx1 = c * TILE_SIZE;
      const ry1 = r * TILE_SIZE;
      const closestX = clamp(cx, rx1, rx1 + TILE_SIZE);
      const closestY = clamp(cy, ry1, ry1 + TILE_SIZE);
      const dx = cx - closestX;
      const dy = cy - closestY;
      if (dx * dx + dy * dy < radius * radius) return true;
    }
  }
  return false;
}

function circleCollidesOtherTank(game, selfId, cx, cy, radius) {
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;
  for (const other of game.tanks.values()) {
    if (other.id === selfId || !other.alive) continue;
    const dx = cx - other.x;
    const dy = cy - other.y;
    if (dx * dx + dy * dy < minDistSq) return true;
  }
  return false;
}

function hasLineOfSight(map, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / 6));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const c = Math.floor((x1 + dx * t) / TILE_SIZE);
    const r = Math.floor((y1 + dy * t) / TILE_SIZE);
    if (r < 0 || r >= MAP_SIZE || c < 0 || c >= MAP_SIZE) return false;
    if (isBlockingSightTile(map[r][c])) return false;
  }
  return true;
}

function stepBotAI(game, bot) {
  const ai = bot.ai;
  if (!ai) return;

  let bestTarget = null;
  let bestDist = Infinity;
  let hasClearShot = false;

  for (const other of game.tanks.values()) {
    if (other.team === bot.team || !other.alive) continue;
    const d = Math.hypot(other.x - bot.x, other.y - bot.y);
    const los = d < 240 && hasLineOfSight(game.map, bot.x, bot.y, other.x, other.y);
    const score = los ? d * 0.45 : d;
    if (score < bestDist) {
      bestDist = score;
      bestTarget = { x: other.x, y: other.y, los, dist: d };
      hasClearShot = los;
    }
  }

  const enemyEagleX = 13 * TILE_SIZE;
  const enemyEagleY = bot.team === 'blue' ? 1 * TILE_SIZE : 25 * TILE_SIZE;
  const eagleDist = Math.hypot(enemyEagleX - bot.x, enemyEagleY - bot.y);
  if (!bestTarget || (!hasClearShot && eagleDist < bestDist * 0.85)) {
    const los = eagleDist < 200 && hasLineOfSight(game.map, bot.x, bot.y, enemyEagleX, enemyEagleY);
    bestTarget = { x: enemyEagleX, y: enemyEagleY, los, dist: eagleDist };
    hasClearShot = los;
  }

  if (bestTarget) {
    const desiredAngle = Math.atan2(bestTarget.x - bot.x, -(bestTarget.y - bot.y));
    const diff = normalizeAngle(desiredAngle - bot.turretAngle);
    bot.input.yaw = normalizeAngle(bot.turretAngle + clamp(diff, -0.055, 0.055));
    if (hasClearShot && Math.abs(diff) < 0.14 && bestTarget.dist < 240) {
      ai.fireDelay--;
      if (ai.fireDelay <= 0) {
        bot.input.fire = true;
        ai.fireDelay = 36 + Math.floor(Math.random() * 24);
      } else {
        bot.input.fire = false;
      }
    } else {
      bot.input.fire = false;
    }
  } else {
    bot.input.fire = false;
  }

  const moved = Math.hypot(bot.x - ai.lastX, bot.y - ai.lastY);
  ai.lastX = bot.x;
  ai.lastY = bot.y;
  if (moved < 0.25) ai.stuckTicks++;
  else ai.stuckTicks = 0;

  const lookAhead = 15;
  const fx = bot.x + Math.sin(bot.input.yaw) * lookAhead;
  const fy = bot.y - Math.cos(bot.input.yaw) * lookAhead;
  const blockedAhead = circleCollidesMap(game.map, fx, fy, TANK_RADIUS);

  if (ai.steerTimer > 0) {
    ai.steerTimer--;
    bot.input.moveRight = ai.steerDir;
    bot.input.moveForward = ai.stuckTicks > 16 ? -0.5 : 0.45;
  } else if (blockedAhead || ai.stuckTicks > 18) {
    ai.steerDir = Math.random() < 0.5 ? -1 : 1;
    ai.steerTimer = 22 + Math.floor(Math.random() * 18);
    bot.input.moveRight = ai.steerDir;
    bot.input.moveForward = -0.35;
  } else if (bestTarget) {
    if (hasClearShot && bestTarget.dist < 68) {
      bot.input.moveForward = 0;
      bot.input.moveRight = Math.sin(game.tick * 0.04 + bot.slot) > 0 ? 0.55 : -0.55;
    } else {
      bot.input.moveForward = 0.72;
      bot.input.moveRight = 0;
    }
  } else {
    bot.input.moveForward = 0.65;
    bot.input.moveRight = 0;
  }
}

function destroyBrickAt(game, r, c, ownerId) {
  game.map[r][c] = TILE_EMPTY;
  const cx = c * TILE_SIZE + 8;
  const cy = r * TILE_SIZE + 8;
  pushEvent(game, { type: 'brick', x: cx, y: cy, ownerId });

  if (Math.random() < ROCKET_DROP_CHANCE && game.drops.length < 6) {
    game.drops.push({
      id: game.nextDropId++,
      x: cx,
      y: cy,
      type: 'missile'
    });
    pushEvent(game, { type: 'drop_spawn', item: 'missile', x: cx, y: cy });
  }
}

function damageTank(game, target, amount, attackerId, fromX, fromY) {
  if (!target.alive || target.shieldTicks > 0) return;

  target.hp = Math.max(0, target.hp - amount);
  const killed = target.hp <= 0;

  pushEvent(game, {
    type: 'hit',
    targetId: target.id,
    attackerId,
    dmg: amount,
    x: target.x,
    y: target.y,
    fromX,
    fromY,
    killed
  });

  if (killed) {
    target.alive = false;
    target.deaths++;
    target.lives = Math.max(0, target.lives - 1);
    target.respawnTicks = target.lives > 0 ? RESPAWN_TICKS : 0;

    if (target.playerRef) {
      target.playerRef.deaths = target.deaths;
      target.playerRef.lives = target.lives;
    }

    const attacker = attackerId ? game.tanks.get(attackerId) : null;
    if (attacker && attacker.team !== target.team) {
      attacker.kills++;
      if (attacker.playerRef) attacker.playerRef.kills = attacker.kills;
    }

    pushEvent(game, {
      type: 'explosion',
      x: target.x,
      y: target.y,
      big: true,
      victimId: target.id,
      victimName: target.name,
      killerId: attackerId || '',
      killerName: attacker ? attacker.name : ''
    });

    checkLivesVictory(game);
  }
}

function fireHitscanCannon(game, tank) {
  tank.reloadTicks = CANNON_COOLDOWN_TICKS;
  const angle = tank.turretAngle;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  const startX = tank.x + dx * (TANK_RADIUS + 2.5);
  const startY = tank.y + dy * (TANK_RADIUS + 2.5);

  const stepSize = 2.5;
  const maxSteps = Math.floor(CANNON_RANGE / stepSize);
  let hitX = startX + dx * CANNON_RANGE;
  let hitY = startY + dy * CANNON_RANGE;
  let hitKind = 'none';

  for (let i = 1; i <= maxSteps; i++) {
    const px = startX + dx * (i * stepSize);
    const py = startY + dy * (i * stepSize);

    if (px < 0 || px >= WORLD_SIZE || py < 0 || py >= WORLD_SIZE) {
      hitX = clamp(px, 2, WORLD_SIZE - 2);
      hitY = clamp(py, 2, WORLD_SIZE - 2);
      hitKind = 'steel';
      pushEvent(game, { type: 'steel', x: hitX, y: hitY, ownerId: tank.id });
      break;
    }

    // Check enemy tank hit first
    let hitEnemy = null;
    for (const other of game.tanks.values()) {
      if (!other.alive || other.id === tank.id || other.team === tank.team) continue;
      if (Math.hypot(px - other.x, py - other.y) <= TANK_RADIUS + CANNON_HIT_PAD) {
        hitEnemy = other;
        break;
      }
    }
    if (hitEnemy) {
      hitX = px;
      hitY = py;
      hitKind = 'tank';
      damageTank(game, hitEnemy, CANNON_DAMAGE, tank.id, tank.x, tank.y);
      break;
    }

    // Check tile hit
    const c = Math.floor(px / TILE_SIZE);
    const r = Math.floor(py / TILE_SIZE);
    const tile = game.map[r]?.[c] ?? TILE_EMPTY;

    if (tile === TILE_BRICK) {
      hitX = px;
      hitY = py;
      hitKind = 'brick';
      destroyBrickAt(game, r, c, tank.id);
      break;
    } else if (tile === TILE_STEEL) {
      hitX = px;
      hitY = py;
      hitKind = 'steel';
      pushEvent(game, { type: 'steel', x: hitX, y: hitY, ownerId: tank.id });
      break;
    } else if (tile === TILE_FORT_BLUE || tile === TILE_FORT_RED) {
      hitX = px;
      hitY = py;
      hitKind = 'fort';
      const key = `${r},${c}`;
      const hp = (game.wallHp[key] ?? FORT_WALL_HP) - 1;
      if (hp <= 0) {
        delete game.wallHp[key];
        game.map[r][c] = TILE_EMPTY;
        pushEvent(game, { type: 'brick', x: c * TILE_SIZE + 8, y: r * TILE_SIZE + 8, ownerId: tank.id });
      } else {
        game.wallHp[key] = hp;
        pushEvent(game, { type: 'fort', x: hitX, y: hitY, ownerId: tank.id });
      }
      break;
    } else if (tile === TILE_BASE_BLUE || tile === TILE_BASE_RED) {
      hitX = px;
      hitY = py;
      hitKind = 'eagle';
      const eagleTeam = tile === TILE_BASE_BLUE ? 'blue' : 'red';
      if (game.eagles[eagleTeam]) destroyEagle(game, eagleTeam);
      break;
    }
  }

  pushEvent(game, {
    type: 'shoot',
    ownerId: tank.id,
    team: tank.team,
    x: startX,
    y: startY,
    hitX,
    hitY,
    hitKind
  });
}

function spawnRocket(game, tank) {
  const angle = tank.turretAngle;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  const bx = tank.x + dx * (TANK_RADIUS + 4);
  const by = tank.y + dy * (TANK_RADIUS + 4);

  game.bullets.push({
    id: game.nextBulletId++,
    x: bx,
    y: by,
    vx: dx * ROCKET_SPEED,
    vy: dy * ROCKET_SPEED,
    angle,
    team: tank.team,
    ownerId: tank.id,
    isMissile: true
  });

  tank.missiles = Math.max(0, tank.missiles - 1);
  tank.missileCooldown = ROCKET_COOLDOWN_TICKS;
  pushEvent(game, { type: 'missile_launch', ownerId: tank.id, team: tank.team, x: bx, y: by });
}

function explodeMissileAt(game, cx, cy, team, ownerId) {
  const centerCol = clamp(Math.floor(cx / TILE_SIZE), 0, MAP_SIZE - 1);
  const centerRow = clamp(Math.floor(cy / TILE_SIZE), 0, MAP_SIZE - 1);

  pushEvent(game, { type: 'missile_explosion', x: cx, y: cy, ownerId });

  for (let r = centerRow - 1; r <= centerRow + 1; r++) {
    for (let c = centerCol - 1; c <= centerCol + 1; c++) {
      if (r < 0 || r >= MAP_SIZE || c < 0 || c >= MAP_SIZE) continue;
      const tile = game.map[r][c];
      if (tile === TILE_BRICK) {
        destroyBrickAt(game, r, c, ownerId);
      } else if (tile === TILE_FORT_BLUE || tile === TILE_FORT_RED) {
        const key = `${r},${c}`;
        const hp = (game.wallHp[key] ?? FORT_WALL_HP) - 2;
        if (hp <= 0) {
          delete game.wallHp[key];
          game.map[r][c] = TILE_EMPTY;
        } else {
          game.wallHp[key] = hp;
        }
      } else if (tile === TILE_BASE_BLUE || tile === TILE_BASE_RED) {
        const eagleTeam = tile === TILE_BASE_BLUE ? 'blue' : 'red';
        if (game.eagles[eagleTeam]) destroyEagle(game, eagleTeam);
      }
    }
  }

  const splashRadius = 32;
  for (const t of game.tanks.values()) {
    if (!t.alive || t.team === team) continue;
    const dist = Math.hypot(t.x - cx, t.y - cy);
    if (dist <= splashRadius) {
      const dmg = dist < 13 ? ROCKET_DIRECT_DAMAGE : ROCKET_SPLASH_DAMAGE;
      damageTank(game, t, dmg, ownerId, cx, cy);
    }
  }
}

function destroyEagle(game, eagleTeam) {
  if (!game.eagles[eagleTeam]) return;
  game.eagles[eagleTeam] = false;
  const ex = 13 * TILE_SIZE;
  const ey = eagleTeam === 'blue' ? 25 * TILE_SIZE : 1 * TILE_SIZE;
  pushEvent(game, { type: 'explosion', x: ex, y: ey, big: true });
  pushEvent(game, { type: 'eagle_destroyed', team: eagleTeam, x: ex, y: ey });

  game.over = true;
  game.winner = eagleTeam === 'blue' ? 'red' : 'blue';
  game.reason = 'eagle';
}

function checkLivesVictory(game) {
  if (game.over) return;
  let blueRemaining = 0;
  let redRemaining = 0;
  for (const t of game.tanks.values()) {
    if (t.alive || t.lives > 0) {
      if (t.team === 'blue') blueRemaining++;
      else redRemaining++;
    }
  }
  if (blueRemaining === 0 && redRemaining > 0) {
    game.over = true;
    game.winner = 'red';
    game.reason = 'lives';
  } else if (redRemaining === 0 && blueRemaining > 0) {
    game.over = true;
    game.winner = 'blue';
    game.reason = 'lives';
  }
}

export function stepGameV2(game) {
  if (!game || game.over) return;
  game.tick++;

  if (game.countdownTicks > 0) {
    game.countdownTicks--;
    return;
  }

  for (const tank of game.tanks.values()) {
    if (!tank.alive) {
      if (tank.respawnTicks > 0) {
        tank.respawnTicks--;
        if (tank.respawnTicks === 0 && tank.lives > 0) {
          const sp = spawnPointFor(tank.team, tank.slot);
          tank.x = sp.x;
          tank.y = sp.y;
          tank.vx = 0;
          tank.vy = 0;
          tank.hullAngle = sp.angle;
          tank.turretAngle = sp.angle;
          tank.input.yaw = sp.angle;
          tank.hp = tank.maxHp;
          tank.alive = true;
          tank.shieldTicks = SHIELD_TICKS;
          if (!tank.isBot && tank.missiles < 2) tank.missiles = 2;
        }
      }
      continue;
    }

    if (tank.shieldTicks > 0) tank.shieldTicks--;
    if (tank.reloadTicks > 0) tank.reloadTicks--;
    if (tank.missileCooldown > 0) tank.missileCooldown--;

    // Passive rocket ammo regeneration for human players
    if (!tank.isBot && tank.missiles < MAX_ROCKETS_HELD) {
      tank.missileRegenTicks--;
      if (tank.missileRegenTicks <= 0) {
        tank.missiles++;
        tank.missileRegenTicks = ROCKET_REGEN_TICKS;
      }
    }

    if (tank.isBot) {
      stepBotAI(game, tank);
    }

    tank.turretAngle = tank.input.yaw;

    // Camera-relative FPS strafe movement
    const mf = tank.input.moveForward;
    const mr = tank.input.moveRight;
    let wishX = 0;
    let wishY = 0;
    if (mf !== 0 || mr !== 0) {
      const fwdX = Math.sin(tank.turretAngle);
      const fwdY = -Math.cos(tank.turretAngle);
      const rightX = Math.cos(tank.turretAngle);
      const rightY = Math.sin(tank.turretAngle);
      wishX = fwdX * mf + rightX * mr;
      wishY = fwdY * mf + rightY * mr;
      const len = Math.hypot(wishX, wishY);
      if (len > 0.001) {
        wishX /= len;
        wishY /= len;
      }
      const speed = MOVE_SPEED * (tank.input.sprint ? SPRINT_MULT : 1.0);
      tank.vx += (wishX * speed - tank.vx) * ACCEL;
      tank.vy += (wishY * speed - tank.vy) * ACCEL;

      // Smoothly orient hull toward travel direction
      const travelAngle = Math.atan2(wishX, -wishY);
      tank.hullAngle = lerpAngle(tank.hullAngle, travelAngle, 0.2);
    } else {
      tank.vx *= 1 - FRICTION;
      tank.vy *= 1 - FRICTION;
      if (Math.abs(tank.vx) < 0.01) tank.vx = 0;
      if (Math.abs(tank.vy) < 0.01) tank.vy = 0;
    }

    // Axis-separated wall sliding
    if (tank.vx !== 0) {
      const nx = tank.x + tank.vx;
      if (
        !circleCollidesMap(game.map, nx, tank.y, TANK_RADIUS) &&
        !circleCollidesOtherTank(game, tank.id, nx, tank.y, TANK_RADIUS)
      ) {
        tank.x = nx;
      } else {
        tank.vx = 0;
      }
    }
    if (tank.vy !== 0) {
      const ny = tank.y + tank.vy;
      if (
        !circleCollidesMap(game.map, tank.x, ny, TANK_RADIUS) &&
        !circleCollidesOtherTank(game, tank.id, tank.x, ny, TANK_RADIUS)
      ) {
        tank.y = ny;
      } else {
        tank.vy = 0;
      }
    }

    // Pickups
    for (let i = game.drops.length - 1; i >= 0; i--) {
      const drop = game.drops[i];
      if (Math.hypot(tank.x - drop.x, tank.y - drop.y) < TANK_RADIUS + 8) {
        if (drop.type === 'missile' && tank.missiles < MAX_ROCKETS_HELD) {
          tank.missiles++;
          pushEvent(game, { type: 'pickup', item: 'missile', playerId: tank.id, x: drop.x, y: drop.y });
          game.drops.splice(i, 1);
        }
      }
    }

    // Continuous firing while holding trigger
    if (tank.input.fire && tank.reloadTicks === 0) {
      fireHitscanCannon(game, tank);
    }
  }

  // Step rockets (sub-stepped 3x per tick for crisp collision at high speed)
  for (let i = game.bullets.length - 1; i >= 0; i--) {
    const b = game.bullets[i];
    let removed = false;

    for (let sub = 0; sub < 3 && !removed; sub++) {
      b.x += b.vx / 3;
      b.y += b.vy / 3;

      if (b.x < 0 || b.x >= WORLD_SIZE || b.y < 0 || b.y >= WORLD_SIZE) {
        explodeMissileAt(game, clamp(b.x, 4, WORLD_SIZE - 4), clamp(b.y, 4, WORLD_SIZE - 4), b.team, b.ownerId);
        removed = true;
        break;
      }

      const c = Math.floor(b.x / TILE_SIZE);
      const r = Math.floor(b.y / TILE_SIZE);
      const tile = game.map[r]?.[c] ?? TILE_EMPTY;

      if (
        tile === TILE_BRICK ||
        tile === TILE_STEEL ||
        tile === TILE_FORT_BLUE ||
        tile === TILE_FORT_RED ||
        tile === TILE_BASE_BLUE ||
        tile === TILE_BASE_RED
      ) {
        explodeMissileAt(game, b.x, b.y, b.team, b.ownerId);
        removed = true;
        break;
      }

      for (const tank of game.tanks.values()) {
        if (!tank.alive || tank.id === b.ownerId || tank.team === b.team) continue;
        if (Math.hypot(b.x - tank.x, b.y - tank.y) <= TANK_RADIUS + 3.5) {
          explodeMissileAt(game, b.x, b.y, b.team, b.ownerId);
          removed = true;
          break;
        }
      }
    }

    if (removed) game.bullets.splice(i, 1);
  }
}

export function drainEventsV2(game) {
  if (!game || game.events.length === 0) return [];
  const out = game.events;
  game.events = [];
  return out;
}

export function buildFullStateV2(game) {
  return {
    mapIndex: game.mapIndex,
    mapName: game.mapName,
    map: game.map.map((row) => row.slice()),
    wallHp: { ...game.wallHp },
    tick: game.tick,
    countdown: Math.ceil(game.countdownTicks / TICK_RATE),
    eagles: { ...game.eagles }
  };
}
