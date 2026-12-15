<template>
  <div class="v2-arena" @contextmenu.prevent>
    <!-- 3D WebGL Canvas -->
    <canvas ref="canvasRef" class="v2-canvas" @click="requestLock" />

    <!-- Subtle ADS & Damage Vignette -->
    <div class="ads-vignette" :class="{ active: isAds && cameraMode === 'fps' }" />
    <div class="damage-flash" :style="{ opacity: damageFlash }" />

    <!-- Directional Damage Indicator -->
    <div
      v-if="damageArcOpacity > 0"
      class="damage-arc-wrap"
      :style="{ opacity: damageArcOpacity, transform: `translate(-50%, -50%) rotate(${damageArcDeg}deg)` }"
    >
      <div class="damage-arc" />
    </div>

    <!-- Dynamic Saltline Crosshair -->
    <div
      v-if="isLocked && myHud.alive"
      class="crosshair"
      :class="{ ads: isAds && cameraMode === 'fps', rocket: activeWeapon === 'rocket' }"
      :style="{ '--spread': `${crosshairSpread}px` }"
    >
      <span class="ch-line top" />
      <span class="ch-line bottom" />
      <span class="ch-line left" />
      <span class="ch-line right" />
      <span class="ch-dot" />
    </div>

    <!-- Crisp Hit Marker (White = Hit, Red = Kill) -->
    <div v-if="hitMarker > 0" class="hit-marker" :class="{ kill: hitMarkerKill }" :style="{ opacity: hitMarker }">
      <span class="hm-1" />
      <span class="hm-2" />
    </div>

    <!-- Top HUD: Score + Saltline Compass -->
    <div class="hud-top">
      <div class="team-score blue">
        <span class="eagle-dot" :class="{ dead: !room?.blueEagleAlive }">🦅</span>
        <span>XANH</span>
        <strong>{{ room?.teamScores.blue ?? 0 }}</strong>
      </div>

      <div class="compass-bar">
        <div class="compass-heading">{{ compassLabel }} • {{ compassDeg }}°</div>
        <div class="meta-sub">
          <span>{{ room?.mapName || 'Arena' }}</span>
          <span>•</span>
          <span>{{ pingMs }}ms</span>
          <span>•</span>
          <span>K/D {{ myHud.kills }}/{{ myHud.deaths }}</span>
        </div>
      </div>

      <div class="team-score red">
        <strong>{{ room?.teamScores.red ?? 0 }}</strong>
        <span>ĐỎ</span>
        <span class="eagle-dot" :class="{ dead: !room?.redEagleAlive }">🦅</span>
      </div>
    </div>

    <!-- Top-Right Kill Feed -->
    <div class="kill-feed">
      <div v-for="item in killFeed" :key="item.id" class="kf-item">
        {{ item.text }}
      </div>
    </div>

    <!-- Countdown / Respawn Banner -->
    <div v-if="countdown > 0" class="center-banner">
      <div class="cd-num">{{ countdown }}</div>
      <div class="cd-sub">CHUẨN BỊ CHIẾN ĐẤU</div>
    </div>

    <div v-else-if="!myHud.alive && room?.status === 'PLAYING'" class="center-banner">
      <div class="respawn-title">XE TĂNG BỊ PHÁ HỦY</div>
      <div class="respawn-sub">
        {{ myHud.lives > 0 ? `Đang hồi sinh... (Còn ${myHud.lives} mạng)` : 'Hết mạng — Đang theo dõi trận đấu' }}
      </div>
    </div>

    <!-- Bottom-Left: HP & Lives -->
    <div class="hud-bottom-left">
      <div class="vitals-box">
        <div class="lives-row">
          <span class="hp-num">{{ myHud.hp }}</span>
          <span class="hp-unit">HP</span>
          <span class="hearts">{{ '♥'.repeat(Math.max(0, myHud.lives)) || '☠' }}</span>
        </div>
        <div class="hp-track">
          <div
            class="hp-fill"
            :style="{ width: `${Math.max(0, Math.min(100, (myHud.hp / (myHud.maxHp || 100)) * 100))}%` }"
            :class="{ low: myHud.hp <= 35, mid: myHud.hp > 35 && myHud.hp <= 65 }"
          />
        </div>
      </div>
    </div>

    <!-- Bottom-Center: Saltline-style Weapon Switcher -->
    <div class="hud-weapons">
      <div class="w-card" :class="{ active: activeWeapon === 'cannon' }">
        <span class="w-key">1</span>
        <div class="w-info">
          <span class="w-name">RAIL CANNON</span>
          <span class="w-ammo">∞ ĐẠN</span>
        </div>
      </div>

      <div class="w-card rocket" :class="{ active: activeWeapon === 'rocket', empty: myHud.missiles <= 0 }">
        <span class="w-key">2</span>
        <div class="w-info">
          <span class="w-name">ROCKET POD <small>[Q/E]</small></span>
          <span class="w-ammo">🚀 {{ myHud.missiles }} / 5</span>
        </div>
      </div>
    </div>

    <!-- Bottom-Right: Live 2D Radar Minimap -->
    <div class="hud-minimap">
      <canvas ref="minimapRef" width="148" height="148" class="minimap-canvas" />
      <div class="minimap-label">RADAR • [V] {{ cameraMode.toUpperCase() }}</div>
    </div>

    <!-- Pause / Click-to-Lock Overlay -->
    <div v-if="!isLocked && room?.status === 'PLAYING'" class="pause-overlay">
      <div class="pause-card">
        <div class="pause-badge">TANK V2 • SALTLINE FPS EDITION</div>
        <h2>NHẤN ĐỂ KHÓA CHUỘT &amp; BẮT ĐẦU</h2>
        <p class="pause-hint">
          <b>WASD</b> di chuyển tự do • <b>Shift</b> tăng tốc • <b>Chuột trái</b> bắn • <b>Chuột phải</b> ADS Zoom • <b>1/2</b> hoặc <b>Cuộn chuột</b> đổi súng • <b>Q/E</b> bắn nhanh Tên lửa • <b>V</b> đổi góc nhìn
        </p>

        <button class="btn-resume" @click="requestLock">
          🎯 VÀO CHIẾN ĐẤU NGAY
        </button>

        <div class="pause-controls">
          <label class="sens-row">
            <span>Độ nhạy chuột: {{ sensitivity.toFixed(1) }}</span>
            <input v-model.number="sensitivity" type="range" min="0.4" max="3.0" step="0.1" />
          </label>

          <div class="pause-btns">
            <button class="btn-sec" @click="toggleCameraMode">
              🎥 Góc nhìn: {{ cameraMode === 'fps' ? 'Thứ nhất (FPS)' : 'Thứ ba (TPS)' }}
            </button>
            <button class="btn-sec" @click="toggleSound">
              {{ soundOn ? '🔊 Âm thanh: BẬT' : '🔇 Âm thanh: TẮT' }}
            </button>
            <button class="btn-danger" @click="handleLeave">
              🚪 Rời trận
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Game Over Overlay -->
    <div v-if="room?.status === 'FINISHED'" class="pause-overlay">
      <div class="pause-card">
        <div class="pause-badge">KẾT THÚC TRẬN ĐẤU</div>
        <h2 :class="room.winner === 'blue' ? 'win-blue' : 'win-red'">
          {{ room.winner === 'blue' ? '🔵 ĐỘI XANH CHIẾN THẮNG!' : '🔴 ĐỘI ĐỎ CHIẾN THẮNG!' }}
        </h2>
        <p class="pause-hint">
          {{ room.gameOverReason === 'eagle' ? 'Căn cứ Đại Bàng đối phương đã bị tiêu diệt!' : 'Toàn bộ xe tăng đối phương đã bị hạ gục!' }}
        </p>
        <div class="score-big">
          <span class="win-blue">{{ room.teamScores.blue }}</span>
          <span>—</span>
          <span class="win-red">{{ room.teamScores.red }}</span>
        </div>

        <div class="pause-btns">
          <button class="btn-resume" @click="rematch">🔄 ĐẤU LẠI (VỀ PHÒNG CHỜ)</button>
          <button class="btn-danger" @click="handleLeave">🚪 Rời phòng</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useTankV2Socket } from '~/composables/useTankV2Socket'
import {
  TankV2Renderer,
  WORLD_SIZE,
  TILE_SIZE,
  type CameraModeV2,
  type WeaponSlotV2
} from '~/utils/tankV2/tankV2Renderer'
import { tankV2Audio } from '~/utils/tankV2/tankV2Audio'
import {
  MAP_SIZE,
  TILE_BRICK,
  TILE_STEEL,
  TILE_WATER,
  TILE_TREES,
  TILE_FORT_BLUE,
  TILE_FORT_RED,
  TILE_BASE_BLUE,
  TILE_BASE_RED
} from '~/utils/tank/tankMaps'
import type { TankV2Event, TankV2FullState } from '~/types/tankV2'

const TANK_RADIUS = 4.6
const MOVE_SPEED_PER_SEC = 1.65 * 60
const SPRINT_MULT = 1.42

const {
  currentRoomState: room,
  myPlayerId,
  pingMs,
  liveWorld,
  sendInput,
  fireCannon,
  fireMissile,
  rematch,
  leaveRoom,
  setMatchCallbacks,
  clearMatchCallbacks
} = useTankV2Socket()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const minimapRef = ref<HTMLCanvasElement | null>(null)

const isLocked = ref(false)
const isAds = ref(false)
const cameraMode = ref<CameraModeV2>('fps')
const activeWeapon = ref<WeaponSlotV2>('cannon')
const sensitivity = ref(1.1)
const soundOn = ref(tankV2Audio.enabled)

const damageFlash = ref(0)
const damageArcOpacity = ref(0)
const damageArcDeg = ref(0)
const hitMarker = ref(0)
const hitMarkerKill = ref(false)
const crosshairSpread = ref(8)
const countdown = ref(0)
const compassDeg = ref(0)

const killFeed = ref<{ id: number; text: string }[]>([])
let kfSeq = 1

const myHud = reactive({
  hp: 100,
  maxHp: 100,
  lives: 3,
  kills: 0,
  deaths: 0,
  missiles: 3,
  alive: true
})

const compassLabel = computed(() => {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  const idx = Math.round(compassDeg.value / 45) % 8
  return dirs[idx] || 'N'
})

let renderer: TankV2Renderer | null = null
let mapGrid: number[][] = []
let rafId = 0
let inputTimer: ReturnType<typeof setInterval> | null = null

// Client-side predicted state (zero-lag Saltline movement)
const keys = new Set<string>()
let localYaw = 0
let localPitch = 0
let yawInitialized = false
let predX = 0
let predY = 0
let predVx = 0
let predVy = 0
let predReady = false
let wasAlive = true

let holdingFire = false
let lastCannonFireAt = 0
let lastRocketFireAt = 0
let lastFrameTs = performance.now()

function pushKillFeed(text: string) {
  const id = kfSeq++
  killFeed.value.push({ id, text })
  if (killFeed.value.length > 4) killFeed.value.shift()
  setTimeout(() => {
    const idx = killFeed.value.findIndex((i) => i.id === id)
    if (idx !== -1) killFeed.value.splice(idx, 1)
  }, 4200)
}

function isSolidTile(t: number): boolean {
  return (
    t === TILE_BRICK ||
    t === TILE_STEEL ||
    t === TILE_WATER ||
    t === TILE_FORT_BLUE ||
    t === TILE_FORT_RED ||
    t === TILE_BASE_BLUE ||
    t === TILE_BASE_RED
  )
}

function collidesMapClient(cx: number, cy: number): boolean {
  if (cx - TANK_RADIUS < 0 || cx + TANK_RADIUS > WORLD_SIZE || cy - TANK_RADIUS < 0 || cy + TANK_RADIUS > WORLD_SIZE) {
    return true
  }
  const minCol = Math.max(0, Math.floor((cx - TANK_RADIUS) / TILE_SIZE))
  const maxCol = Math.min(MAP_SIZE - 1, Math.floor((cx + TANK_RADIUS) / TILE_SIZE))
  const minRow = Math.max(0, Math.floor((cy - TANK_RADIUS) / TILE_SIZE))
  const maxRow = Math.min(MAP_SIZE - 1, Math.floor((cy + TANK_RADIUS) / TILE_SIZE))
  for (let r = minRow; r <= maxRow; r++) {
    const row = mapGrid[r]
    if (!row) continue
    for (let c = minCol; c <= maxCol; c++) {
      if (!isSolidTile(row[c] ?? 0)) continue
      const rx1 = c * TILE_SIZE
      const ry1 = r * TILE_SIZE
      const clx = Math.max(rx1, Math.min(cx, rx1 + TILE_SIZE))
      const cly = Math.max(ry1, Math.min(cy, ry1 + TILE_SIZE))
      const dx = cx - clx
      const dy = cy - cly
      if (dx * dx + dy * dy < TANK_RADIUS * TANK_RADIUS) return true
    }
  }
  return false
}

function requestLock() {
  if (room.value?.status !== 'PLAYING') return
  const el = canvasRef.value
  if (el && document.pointerLockElement !== el) {
    try {
      el.requestPointerLock()
    } catch {
      // ignore
    }
  }
}

function toggleCameraMode() {
  cameraMode.value = cameraMode.value === 'fps' ? 'tps' : 'fps'
  if (renderer) renderer.cameraMode = cameraMode.value
  if (cameraMode.value === 'tps') isAds.value = false
}

function toggleSound() {
  soundOn.value = !soundOn.value
  tankV2Audio.enabled = soundOn.value
}

function handleLeave() {
  if (document.pointerLockElement) document.exitPointerLock()
  void leaveRoom()
}

function tryFireCannonLocal() {
  const now = performance.now()
  if (now - lastCannonFireAt < 250) return
  if (!myHud.alive || countdown.value > 0) return
  lastCannonFireAt = now
  fireCannon(localYaw)
  renderer?.triggerWeaponKick(false)
  tankV2Audio.cannonFire()
  crosshairSpread.value = Math.min(22, crosshairSpread.value + 7)
}

function tryFireRocketLocal() {
  const now = performance.now()
  if (now - lastRocketFireAt < 580) return
  if (!myHud.alive || countdown.value > 0 || myHud.missiles <= 0) return
  lastRocketFireAt = now
  fireMissile(localYaw)
  renderer?.triggerWeaponKick(true)
  tankV2Audio.rocketFire()
  crosshairSpread.value = Math.min(26, crosshairSpread.value + 12)
}

function onPointerLockChange() {
  isLocked.value = document.pointerLockElement === canvasRef.value
  if (!isLocked.value) {
    holdingFire = false
    isAds.value = false
    keys.clear()
  }
}

function onMouseMove(e: MouseEvent) {
  if (!isLocked.value) return
  const adsScale = isAds.value ? 0.45 : 1.0
  const radPerPx = 0.0022 * sensitivity.value * adsScale
  localYaw += e.movementX * radPerPx
  while (localYaw > Math.PI) localYaw -= Math.PI * 2
  while (localYaw < -Math.PI) localYaw += Math.PI * 2

  localPitch = Math.max(-0.26, Math.min(0.32, localPitch - e.movementY * radPerPx * 0.72))
  renderer?.addMouseSway(e.movementX, e.movementY)
}

function onMouseDown(e: MouseEvent) {
  if (!isLocked.value) return
  if (e.button === 0) {
    if (activeWeapon.value === 'rocket') {
      tryFireRocketLocal()
    } else {
      holdingFire = true
      tryFireCannonLocal()
    }
  } else if (e.button === 2) {
    if (cameraMode.value === 'fps') isAds.value = true
  } else if (e.button === 1) {
    e.preventDefault()
    tryFireRocketLocal()
  }
}

function onMouseUp(e: MouseEvent) {
  if (e.button === 0) holdingFire = false
  if (e.button === 2) isAds.value = false
}

function onWheel(e: WheelEvent) {
  if (!isLocked.value) return
  activeWeapon.value = activeWeapon.value === 'cannon' ? 'rocket' : 'cannon'
}

function onKeyDown(e: KeyboardEvent) {
  if (e.code === 'Digit1') {
    activeWeapon.value = 'cannon'
    return
  }
  if (e.code === 'Digit2') {
    activeWeapon.value = 'rocket'
    return
  }
  if (e.code === 'KeyV') {
    toggleCameraMode()
    return
  }
  if (e.code === 'KeyE' || e.code === 'KeyQ' || e.code === 'KeyF') {
    tryFireRocketLocal()
    return
  }
  keys.add(e.code)
}

function onKeyUp(e: KeyboardEvent) {
  keys.delete(e.code)
}

function onResize() {
  renderer?.resize(window.innerWidth, window.innerHeight)
}

function pushInputToServer() {
  if (room.value?.status !== 'PLAYING') return
  const moveForward =
    (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
  const moveRight =
    (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')

  sendInput({
    moveForward,
    moveRight,
    sprint,
    yaw: localYaw,
    fire: holdingFire && activeWeapon.value === 'cannon'
  })
}

function handleEvents(events: TankV2Event[]) {
  for (const ev of events) {
    const isMe = ev.ownerId === myPlayerId.value

    if (ev.type === 'shoot') {
      renderer?.triggerTankRecoil(ev.ownerId || '', false)
      if (ev.x !== undefined && ev.y !== undefined && ev.hitX !== undefined && ev.hitY !== undefined) {
        renderer?.spawnTracer(ev.x, ev.y, ev.hitX, ev.hitY, ev.team || 'blue')
      }
      if (!isMe) {
        // Subtle distant cannon sound for other tanks
        tankV2Audio.cannonFire()
      }
    } else if (ev.type === 'missile_launch') {
      renderer?.triggerTankRecoil(ev.ownerId || '', true)
      if (!isMe) tankV2Audio.rocketFire()
    } else if (ev.type === 'brick' && ev.x !== undefined && ev.y !== undefined) {
      renderer?.triggerExplosion(ev.x, ev.y, 'brick')
    } else if ((ev.type === 'steel' || ev.type === 'fort') && ev.x !== undefined && ev.y !== undefined) {
      renderer?.triggerExplosion(ev.x, ev.y, 'steel')
      if (isMe) tankV2Audio.impactSteel()
    } else if (ev.type === 'hit' && ev.x !== undefined && ev.y !== undefined) {
      renderer?.triggerExplosion(ev.x, ev.y, 'hit')
      if (ev.attackerId === myPlayerId.value) {
        hitMarker.value = 1
        hitMarkerKill.value = Boolean(ev.killed)
        tankV2Audio.hitMarker(Boolean(ev.killed))
      }
      if (ev.targetId === myPlayerId.value) {
        damageFlash.value = 0.7
        renderer?.addScreenShake(0.4)
        tankV2Audio.hurt()
        if (ev.fromX !== undefined && ev.fromY !== undefined && predReady) {
          const attackAngle = Math.atan2(ev.fromX - predX, -(ev.fromY - predY))
          damageArcDeg.value = ((attackAngle - localYaw) * 180) / Math.PI
          damageArcOpacity.value = 1
        }
      }
    } else if (ev.type === 'explosion' && ev.x !== undefined && ev.y !== undefined) {
      renderer?.triggerExplosion(ev.x, ev.y, 'big')
      tankV2Audio.explosion(true)
      if (ev.killerName && ev.victimName) {
        pushKillFeed(`💥 ${ev.killerName} hạ gục ${ev.victimName}`)
      }
    } else if (ev.type === 'missile_explosion' && ev.x !== undefined && ev.y !== undefined) {
      renderer?.triggerExplosion(ev.x, ev.y, 'missile')
      renderer?.addScreenShake(0.45)
      tankV2Audio.explosion(true)
    } else if (ev.type === 'pickup' && ev.playerId === myPlayerId.value) {
      tankV2Audio.pickup()
      pushKillFeed('🚀 +1 TÊN LỬA!')
    }
  }
}

function drawMinimap() {
  const canvas = minimapRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const size = canvas.width
  const cell = size / MAP_SIZE
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(0, 0, size, size)

  for (let r = 0; r < MAP_SIZE; r++) {
    const row = mapGrid[r]
    if (!row) continue
    for (let c = 0; c < MAP_SIZE; c++) {
      const t = row[c]
      if (!t) continue
      if (t === TILE_BRICK) ctx.fillStyle = '#b45309'
      else if (t === TILE_STEEL) ctx.fillStyle = '#94a3b8'
      else if (t === TILE_WATER) ctx.fillStyle = '#0284c7'
      else if (t === TILE_TREES) ctx.fillStyle = 'rgba(34, 197, 94, 0.45)'
      else if (t === TILE_FORT_BLUE) ctx.fillStyle = '#38bdf8'
      else if (t === TILE_FORT_RED) ctx.fillStyle = '#f43f5e'
      else if (t === TILE_BASE_BLUE) ctx.fillStyle = liveWorld.blueEagleAlive ? '#facc15' : '#475569'
      else if (t === TILE_BASE_RED) ctx.fillStyle = liveWorld.redEagleAlive ? '#facc15' : '#475569'
      else continue
      ctx.fillRect(c * cell, r * cell, Math.ceil(cell), Math.ceil(cell))
    }
  }

  const scale = size / WORLD_SIZE

  ctx.fillStyle = '#fb923c'
  for (const d of liveWorld.drops) {
    ctx.fillRect(d.x * scale - 2, d.y * scale - 2, 4, 4)
  }

  for (const t of liveWorld.tanks) {
    if (!t.alive) continue
    const isMe = t.id === myPlayerId.value
    const px = (isMe && predReady ? predX : t.x) * scale
    const py = (isMe && predReady ? predY : t.y) * scale

    if (isMe) {
      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(localYaw)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.arc(0, 0, 26, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55)
      ctx.closePath()
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)'
      ctx.fill()
      ctx.restore()
    }

    ctx.beginPath()
    ctx.arc(px, py, isMe ? 4.2 : 3.2, 0, Math.PI * 2)
    ctx.fillStyle = isMe ? '#facc15' : t.team === 'blue' ? '#38bdf8' : '#f43f5e'
    ctx.fill()
    if (isMe) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
  }
}

function loop() {
  rafId = requestAnimationFrame(loop)

  const now = performance.now()
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000))
  lastFrameTs = now

  // Decay visual HUD flashes
  if (damageFlash.value > 0) damageFlash.value = Math.max(0, damageFlash.value - dt * 2.2)
  if (damageArcOpacity.value > 0) damageArcOpacity.value = Math.max(0, damageArcOpacity.value - dt * 1.1)
  if (hitMarker.value > 0) hitMarker.value = Math.max(0, hitMarker.value - dt * 4.5)

  countdown.value = liveWorld.countdown

  // Compass degree 0..359
  const deg = (((localYaw * 180) / Math.PI) % 360 + 360) % 360
  compassDeg.value = Math.round(deg) % 360

  const me = liveWorld.tanks.find((t) => t.id === myPlayerId.value)
  let moveSpeedRatio = 0
  const isSprinting = keys.has('ShiftLeft') || keys.has('ShiftRight')

  if (me) {
    if (!yawInitialized) {
      localYaw = me.turretAngle
      yawInitialized = true
    }
    if (!predReady || (!wasAlive && me.alive)) {
      predX = me.x
      predY = me.y
      predVx = 0
      predVy = 0
      predReady = true
    }
    wasAlive = me.alive

    myHud.hp = me.hp
    myHud.maxHp = me.maxHp
    myHud.lives = me.lives
    myHud.kills = me.kills
    myHud.deaths = me.deaths
    myHud.missiles = me.missiles
    myHud.alive = me.alive

    // Client-side FPS movement prediction (60/120Hz silky smooth)
    if (me.alive && countdown.value <= 0 && isLocked.value) {
      const mf = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)
      const mr = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)

      if (mf !== 0 || mr !== 0) {
        const fwdX = Math.sin(localYaw)
        const fwdY = -Math.cos(localYaw)
        const rightX = Math.cos(localYaw)
        const rightY = Math.sin(localYaw)
        let wx = fwdX * mf + rightX * mr
        let wy = fwdY * mf + rightY * mr
        const len = Math.hypot(wx, wy)
        if (len > 0.001) {
          wx /= len
          wy /= len
        }
        const spd = MOVE_SPEED_PER_SEC * (isSprinting ? SPRINT_MULT : 1.0)
        const accel = Math.min(1, dt * 18)
        predVx += (wx * spd - predVx) * accel
        predVy += (wy * spd - predVy) * accel
        moveSpeedRatio = isSprinting ? 1.0 : 0.7
      } else {
        const damp = Math.max(0, 1 - dt * 16)
        predVx *= damp
        predVy *= damp
      }

      const nx = predX + predVx * dt
      if (!collidesMapClient(nx, predY)) predX = nx
      else predVx = 0

      const ny = predY + predVy * dt
      if (!collidesMapClient(predX, ny)) predY = ny
      else predVy = 0

      // Gentle server reconciliation (snap only if huge desync, otherwise soft blend)
      const errX = me.x - predX
      const errY = me.y - predY
      const errDist = Math.hypot(errX, errY)
      if (errDist > 26) {
        predX = me.x
        predY = me.y
      } else if (errDist > 0.4) {
        const blend = Math.min(1, dt * 8)
        predX += errX * blend
        predY += errY * blend
      }

      // Continuous auto-fire feedback when holding LMB on cannon
      if (holdingFire && activeWeapon.value === 'cannon') {
        tryFireCannonLocal()
      }
    }
  }

  // Dynamic crosshair spread
  const baseSpread = isAds.value ? 3 : 7 + moveSpeedRatio * 5
  crosshairSpread.value += (baseSpread - crosshairSpread.value) * Math.min(1, dt * 14)

  renderer?.renderFrame({
    tanks: liveWorld.tanks,
    bullets: liveWorld.bullets,
    drops: liveWorld.drops,
    myPlayerId: myPlayerId.value,
    predictedSelfPos: predReady ? { x: predX, y: predY } : null,
    localYaw,
    localPitch,
    moveSpeedRatio,
    isSprinting,
    isAds: isAds.value,
    activeWeapon: activeWeapon.value,
    blueEagleAlive: liveWorld.blueEagleAlive,
    redEagleAlive: liveWorld.redEagleAlive
  })

  drawMinimap()
}

onMounted(() => {
  if (canvasRef.value) {
    renderer = new TankV2Renderer(canvasRef.value)
    renderer.resize(window.innerWidth, window.innerHeight)
  }

  setMatchCallbacks({
    onFullState(state: TankV2FullState) {
      mapGrid = state.map.map((row) => row.slice())
      renderer?.setFullMap(mapGrid)
      yawInitialized = false
      predReady = false
    },
    onMapPatch(changes) {
      for (const [r, c, v] of changes) {
        if (mapGrid[r]) mapGrid[r][c] = v
      }
      renderer?.applyMapPatch(changes)
    },
    onEvents(events) {
      handleEvents(events)
    },
    onGameOver() {
      if (document.pointerLockElement) document.exitPointerLock()
    }
  })

  document.addEventListener('pointerlockchange', onPointerLockChange)
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mousedown', onMouseDown)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('wheel', onWheel, { passive: true })
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('resize', onResize)

  inputTimer = setInterval(pushInputToServer, 1000 / 60)
  rafId = requestAnimationFrame(loop)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  if (inputTimer) clearInterval(inputTimer)
  clearMatchCallbacks()

  document.removeEventListener('pointerlockchange', onPointerLockChange)
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('mousedown', onMouseDown)
  window.removeEventListener('mouseup', onMouseUp)
  window.removeEventListener('wheel', onWheel)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('resize', onResize)

  if (document.pointerLockElement === canvasRef.value) document.exitPointerLock()
  renderer?.dispose()
  renderer = null
})
</script>

<style scoped>
.v2-arena {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  user-select: none;
  background: #020617;
}

.v2-canvas {
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
}

.ads-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at center, transparent 42%, rgba(2, 6, 23, 0.72) 100%);
  opacity: 0;
  transition: opacity 0.16s ease;
}

.ads-vignette.active {
  opacity: 1;
}

.damage-flash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  box-shadow: inset 0 0 110px 32px rgba(239, 68, 68, 0.85);
}

/* Directional Damage Arc */
.damage-arc-wrap {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 150px;
  height: 150px;
  pointer-events: none;
}

.damage-arc {
  width: 60px;
  height: 8px;
  margin: 0 auto;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, #ef4444, transparent);
  box-shadow: 0 0 14px #ef4444;
}

/* Dynamic Crosshair */
.crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.ch-dot {
  position: absolute;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #38bdf8;
  left: -1.5px;
  top: -1.5px;
  box-shadow: 0 0 6px #38bdf8;
}

.crosshair.rocket .ch-dot {
  background: #fb923c;
  box-shadow: 0 0 8px #fb923c;
}

.ch-line {
  position: absolute;
  background: rgba(248, 250, 252, 0.9);
  box-shadow: 0 0 3px rgba(0, 0, 0, 0.85);
}

.crosshair.rocket .ch-line {
  background: #fb923c;
}

.ch-line.top {
  width: 2px;
  height: 10px;
  left: -1px;
  bottom: var(--spread, 8px);
}

.ch-line.bottom {
  width: 2px;
  height: 10px;
  left: -1px;
  top: var(--spread, 8px);
}

.ch-line.left {
  width: 10px;
  height: 2px;
  right: var(--spread, 8px);
  top: -1px;
}

.ch-line.right {
  width: 10px;
  height: 2px;
  left: var(--spread, 8px);
  top: -1px;
}

/* Hit Marker */
.hit-marker {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.hm-1,
.hm-2 {
  position: absolute;
  width: 20px;
  height: 2.5px;
  background: #f8fafc;
  left: -10px;
  top: -1px;
  box-shadow: 0 0 8px rgba(255, 255, 255, 0.8);
}

.hit-marker.kill .hm-1,
.hit-marker.kill .hm-2 {
  background: #ef4444;
  width: 26px;
  left: -13px;
  box-shadow: 0 0 12px #ef4444;
}

.hm-1 {
  transform: rotate(45deg);
}

.hm-2 {
  transform: rotate(-45deg);
}

/* Top HUD */
.hud-top {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  pointer-events: none;
}

.team-score {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.25);
  font-family: 'Orbitron', sans-serif;
  font-size: 0.8rem;
  color: #f8fafc;
}

.team-score.blue {
  border-color: rgba(56, 189, 248, 0.55);
}

.team-score.red {
  border-color: rgba(244, 63, 94, 0.55);
}

.team-score strong {
  font-size: 1.1rem;
}

.eagle-dot.dead {
  filter: grayscale(1);
  opacity: 0.35;
}

.compass-bar {
  text-align: center;
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.22);
  padding: 5px 18px;
  border-radius: 10px;
  min-width: 190px;
}

.compass-heading {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.82rem;
  font-weight: 800;
  color: #f8fafc;
  letter-spacing: 2px;
}

.meta-sub {
  display: flex;
  gap: 6px;
  justify-content: center;
  font-size: 0.68rem;
  color: #94a3b8;
}

/* Kill Feed */
.kill-feed {
  position: absolute;
  top: 16px;
  right: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-end;
  pointer-events: none;
}

.kf-item {
  background: rgba(15, 23, 42, 0.8);
  border-right: 3px solid #fb923c;
  padding: 5px 11px;
  border-radius: 6px;
  font-size: 0.76rem;
  font-weight: 600;
  color: #f8fafc;
}

/* Center Banners */
.center-banner {
  position: absolute;
  left: 50%;
  top: 32%;
  transform: translate(-50%, -50%);
  text-align: center;
  pointer-events: none;
}

.cd-num {
  font-family: 'Orbitron', sans-serif;
  font-size: 4.5rem;
  font-weight: 900;
  color: #38bdf8;
  text-shadow: 0 0 30px rgba(56, 189, 248, 0.8);
}

.cd-sub,
.respawn-title {
  font-family: 'Orbitron', sans-serif;
  font-size: 1.05rem;
  font-weight: 800;
  color: #f8fafc;
  text-shadow: 0 2px 10px #000;
}

.respawn-sub {
  margin-top: 6px;
  font-size: 0.88rem;
  color: #cbd5e1;
}

/* Bottom Left Vitals */
.hud-bottom-left {
  position: absolute;
  left: 18px;
  bottom: 18px;
  pointer-events: none;
}

.vitals-box {
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 12px;
  padding: 10px 14px;
  min-width: 195px;
}

.lives-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 6px;
}

.hp-num {
  font-family: 'Orbitron', sans-serif;
  font-size: 1.4rem;
  font-weight: 900;
  color: #f8fafc;
  line-height: 1;
}

.hp-unit {
  font-size: 0.7rem;
  color: #94a3b8;
  font-weight: 700;
}

.hearts {
  margin-left: auto;
  color: #f43f5e;
  letter-spacing: 2px;
  font-size: 0.95rem;
}

.hp-track {
  height: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}

.hp-fill {
  height: 100%;
  background: linear-gradient(90deg, #22c55e, #4ade80);
  transition: width 0.12s;
}

.hp-fill.mid {
  background: linear-gradient(90deg, #eab308, #facc15);
}

.hp-fill.low {
  background: linear-gradient(90deg, #dc2626, #f87171);
}

/* Bottom Center Weapons */
.hud-weapons {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  display: flex;
  gap: 10px;
  pointer-events: none;
}

.w-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.22);
  opacity: 0.65;
  transition: all 0.15s;
}

.w-card.active {
  opacity: 1;
  border-color: #38bdf8;
  background: rgba(15, 23, 42, 0.92);
  box-shadow: 0 0 18px rgba(56, 189, 248, 0.25);
}

.w-card.rocket.active {
  border-color: #fb923c;
  box-shadow: 0 0 18px rgba(249, 115, 22, 0.3);
}

.w-card.empty {
  opacity: 0.4;
}

.w-key {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.12);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.72rem;
  font-weight: 800;
  color: #f8fafc;
}

.w-info {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.w-name {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.7rem;
  font-weight: 800;
  color: #e2e8f0;
}

.w-name small {
  color: #94a3b8;
  font-weight: 600;
}

.w-ammo {
  font-size: 0.74rem;
  font-weight: 700;
  color: #38bdf8;
}

.w-card.rocket .w-ammo {
  color: #fb923c;
}

/* Bottom Right Minimap */
.hud-minimap {
  position: absolute;
  right: 18px;
  bottom: 18px;
  padding: 6px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.82);
  border: 1px solid rgba(56, 189, 248, 0.35);
  pointer-events: none;
}

.minimap-canvas {
  display: block;
  border-radius: 8px;
}

.minimap-label {
  text-align: center;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.62rem;
  color: #38bdf8;
  margin-top: 4px;
  letter-spacing: 1.2px;
}

/* Pause / Result Overlay */
.pause-overlay {
  position: absolute;
  inset: 0;
  background: rgba(2, 6, 23, 0.72);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 20;
}

.pause-card {
  width: min(92vw, 500px);
  background: #0f172a;
  border: 1px solid rgba(56, 189, 248, 0.45);
  border-radius: 18px;
  padding: 26px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
}

.pause-badge {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.72rem;
  font-weight: 800;
  color: #38bdf8;
  letter-spacing: 1.5px;
}

.pause-card h2 {
  margin: 0;
  font-family: 'Orbitron', sans-serif;
  font-size: 1.2rem;
  color: #f8fafc;
}

.pause-hint {
  margin: 0;
  font-size: 0.84rem;
  color: #94a3b8;
  line-height: 1.55;
}

.btn-resume {
  padding: 13px 20px;
  border-radius: 11px;
  border: none;
  background: linear-gradient(135deg, #0284c7, #2563eb);
  color: #fff;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.9rem;
  font-weight: 900;
  cursor: pointer;
}

.pause-controls {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 8px;
  border-top: 1px solid rgba(148, 163, 184, 0.16);
}

.sens-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 0.82rem;
  color: #cbd5e1;
}

.pause-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}

.btn-sec {
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(255, 255, 255, 0.06);
  color: #e2e8f0;
  font-size: 0.8rem;
  cursor: pointer;
}

.btn-danger {
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid rgba(239, 68, 68, 0.45);
  background: rgba(239, 68, 68, 0.15);
  color: #fca5a5;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}

.score-big {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 16px;
  font-family: 'Orbitron', sans-serif;
  font-size: 2.2rem;
  font-weight: 900;
}

.win-blue {
  color: #38bdf8;
}

.win-red {
  color: #fb7185;
}
</style>
