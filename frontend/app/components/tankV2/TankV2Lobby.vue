<template>
  <div class="v2-lobby">
    <!-- Hero -->
    <div class="v2-hero">
      <div class="v2-pill">
        <LucideCrosshair class="icon" /> TANK V2 • 3D FPS 360°
      </div>
      <h1 class="v2-title">IRON SIGHT — BẮN TANK GÓC NHÌN THỨ NHẤT</h1>
      <p class="v2-sub">
        Lái xe bằng <strong>WASD</strong>, xoay tháp pháo 360° &amp; bắn bằng <strong>Chuột</strong>, giữ <strong>Chuột phải</strong> để bật ống ngắm Sniper.
      </p>
    </div>

    <div v-if="notice" class="v2-notice">
      <LucideAlertCircle class="icon" /> {{ notice }}
    </div>

    <!-- Waiting Room View -->
    <div v-if="room" class="v2-room-card">
      <div class="room-top">
        <div>
          <span class="room-label">MÃ PHÒNG</span>
          <div class="room-code-row">
            <span class="room-code">{{ room.roomCode }}</span>
            <button class="icon-btn" title="Copy mã phòng" @click="copyCode">
              <LucideCheck v-if="copied" class="icon" />
              <LucideCopy v-else class="icon" />
            </button>
          </div>
        </div>

        <div class="room-meta-pills">
          <span class="meta-chip">🗺️ {{ room.mapName }}</span>
          <span class="meta-chip" :class="{ active: room.botFill }">
            🤖 AI Bot: {{ room.botFill ? 'BẬT' : 'TẮT' }}
          </span>
          <span class="meta-chip">🏆 {{ room.teamScores.blue }} - {{ room.teamScores.red }}</span>
        </div>

        <button class="btn-leave" @click="leaveRoom">
          <LucideLogOut class="icon" /> Rời phòng
        </button>
      </div>

      <!-- Host settings -->
      <div v-if="isHost" class="host-bar">
        <div class="host-group">
          <label>Bản đồ:</label>
          <select :value="room.mapIndex" class="map-select" @change="onSelectMap">
            <option v-for="(name, idx) in PVP_MAP_NAMES" :key="idx" :value="idx">
              {{ idx + 1 }}. {{ name }}
            </option>
          </select>
        </div>

        <button class="toggle-bot-btn" :class="{ on: room.botFill }" @click="toggleBots">
          🤖 Tự thêm AI Bot đội trống: <strong>{{ room.botFill ? 'BẬT' : 'TẮT' }}</strong>
        </button>
      </div>

      <!-- Teams grid -->
      <div class="teams-grid">
        <!-- Blue Team -->
        <div class="team-col blue">
          <div class="team-header">
            <span>🔵 ĐỘI XANH ({{ bluePlayers.length }}/3)</span>
            <button v-if="myPlayer?.team !== 'blue'" class="switch-btn" @click="switchTeam('blue')">
              Vào đội này
            </button>
          </div>
          <div class="player-list">
            <div v-for="p in bluePlayers" :key="p.id" class="player-row" :class="{ me: p.id === myPlayerId }">
              <div class="p-info">
                <span class="p-name">
                  {{ p.name }}
                  <span v-if="p.id === room.hostPlayerId" class="tag host">HOST</span>
                  <span v-if="p.id === myPlayerId" class="tag you">BẠN</span>
                </span>
              </div>
              <div class="p-actions">
                <span class="ready-badge" :class="{ ok: p.ready }">
                  {{ p.ready ? 'Sẵn sàng' : 'Chờ...' }}
                </span>
                <button
                  v-if="isHost && p.id !== myPlayerId"
                  class="kick-btn"
                  title="Mời ra khỏi phòng"
                  @click="kickPlayer(p.id)"
                >
                  ✕
                </button>
              </div>
            </div>
            <div v-if="bluePlayers.length === 0" class="empty-slot">
              {{ room.botFill ? '🤖 AI Bot sẽ tự động thay thế' : 'Trống' }}
            </div>
          </div>
        </div>

        <!-- Red Team -->
        <div class="team-col red">
          <div class="team-header">
            <span>🔴 ĐỘI ĐỎ ({{ redPlayers.length }}/3)</span>
            <button v-if="myPlayer?.team !== 'red'" class="switch-btn" @click="switchTeam('red')">
              Vào đội này
            </button>
          </div>
          <div class="player-list">
            <div v-for="p in redPlayers" :key="p.id" class="player-row" :class="{ me: p.id === myPlayerId }">
              <div class="p-info">
                <span class="p-name">
                  {{ p.name }}
                  <span v-if="p.id === room.hostPlayerId" class="tag host">HOST</span>
                  <span v-if="p.id === myPlayerId" class="tag you">BẠN</span>
                </span>
              </div>
              <div class="p-actions">
                <span class="ready-badge" :class="{ ok: p.ready }">
                  {{ p.ready ? 'Sẵn sàng' : 'Chờ...' }}
                </span>
                <button
                  v-if="isHost && p.id !== myPlayerId"
                  class="kick-btn"
                  title="Mời ra khỏi phòng"
                  @click="kickPlayer(p.id)"
                >
                  ✕
                </button>
              </div>
            </div>
            <div v-if="redPlayers.length === 0" class="empty-slot">
              {{ room.botFill ? '🤖 AI Bot sẽ tự động thay thế' : 'Trống' }}
            </div>
          </div>
        </div>
      </div>

      <!-- Footer Action -->
      <div class="room-footer">
        <div class="controls-mini">
          <span><b>WASD</b> Di chuyển tự do</span>
          <span><b>Shift</b> Tăng tốc</span>
          <span><b>Chuột trái</b> Bắn</span>
          <span><b>Chuột phải</b> ADS Zoom</span>
          <span><b>1/2 • Q/E</b> Đổi súng / Tên lửa</span>
          <span><b>V</b> FPS / TPS</span>
        </div>

        <button v-if="isHost" class="btn-primary-launch" @click="startGame">
          <LucidePlay class="icon" /> BẮT ĐẦU TRẬN ĐẤU FPS
        </button>
        <button v-else class="btn-primary-launch" :class="{ ready: myPlayer?.ready }" @click="toggleReady">
          {{ myPlayer?.ready ? '✓ ĐÃ SẴN SÀNG' : 'BẤM SẴN SÀNG' }}
        </button>
      </div>
    </div>

    <!-- Create / Join Entry View -->
    <div v-else class="v2-entry-grid">
      <!-- Left: Create or Join -->
      <div class="entry-card">
        <h2 class="card-heading">TẠO HOẶC VÀO PHÒNG</h2>

        <div class="field">
          <label>Tên xạ thủ</label>
          <input
            v-model="playerName"
            type="text"
            maxlength="20"
            placeholder="Nhập tên của bạn..."
            class="text-input"
          />
        </div>

        <div class="action-block">
          <button class="btn-create" :disabled="busy" @click="handleCreate">
            <LucidePlusCircle class="icon" />
            {{ busy ? 'Đang tạo...' : 'TẠO PHÒNG MỚI (HỖ TRỢ CHƠI SOLO VỚI BOT)' }}
          </button>
        </div>

        <div class="divider"><span>HOẶC VÀO BẰNG MÃ PHÒNG</span></div>

        <div class="join-row">
          <input
            v-model="joinCode"
            type="text"
            maxlength="8"
            placeholder="VD: V2ABCD"
            class="text-input code-input"
            @keyup.enter="handleJoin(joinCode)"
          />
          <button class="btn-join" :disabled="busy || !joinCode.trim()" @click="handleJoin(joinCode)">
            VÀO PHÒNG
          </button>
        </div>

        <div class="controls-card">
          <div class="controls-title">ĐIỀU KHIỂN TANK V2 (SALTLINE FPS)</div>
          <div class="controls-grid">
            <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Di chuyển tự do theo chuột</div>
            <div><kbd>Shift</kbd> Tăng tốc (Sprint)</div>
            <div><kbd>Chuột trái</kbd> Bắn pháo Rail / Tên lửa</div>
            <div><kbd>Chuột phải</kbd> Giữ để ADS Zoom mượt</div>
            <div><kbd>1</kbd> / <kbd>2</kbd> / <kbd>Cuộn</kbd> Đổi Rail Cannon &amp; Rocket</div>
            <div><kbd>Q</kbd> / <kbd>E</kbd> / <kbd>F</kbd> Bắn nhanh tên lửa</div>
            <div><kbd>V</kbd> Đổi góc nhìn FPS / Thứ 3</div>
            <div><kbd>ESC</kbd> Mở khóa chuột / Tạm dừng</div>
          </div>
        </div>
      </div>

      <!-- Right: Open Rooms -->
      <div class="entry-card">
        <div class="rooms-header">
          <h2 class="card-heading">PHÒNG ĐANG CHỜ ({{ openRooms.length }})</h2>
          <button class="refresh-btn" @click="fetchOpenRooms">
            <LucideRefreshCw class="icon" /> Làm mới
          </button>
        </div>

        <div v-if="openRooms.length === 0" class="empty-rooms">
          Chưa có phòng nào đang mở. Tạo phòng mới để chơi ngay với bạn bè hoặc đấu với AI Bot!
        </div>

        <div v-else class="open-rooms-list">
          <div v-for="r in openRooms" :key="r.roomCode" class="open-room-item">
            <div>
              <div class="or-top">
                <span class="or-code">{{ r.roomCode }}</span>
                <span class="or-host">Host: {{ r.hostName || 'Ẩn danh' }}</span>
              </div>
              <div class="or-meta">
                🗺️ {{ r.mapName }} • 👥 {{ r.playerCount }}/{{ r.maxPlayers }}
                <span v-if="r.botFill">• 🤖 AI Bot</span>
              </div>
            </div>
            <button class="btn-join-sm" :disabled="busy" @click="handleJoin(r.roomCode)">
              Tham gia
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  LucideCrosshair,
  LucideAlertCircle,
  LucideCopy,
  LucideCheck,
  LucideLogOut,
  LucidePlay,
  LucidePlusCircle,
  LucideRefreshCw
} from '@lucide/vue'
import { useTankV2Socket } from '~/composables/useTankV2Socket'
import { PVP_MAP_NAMES } from '~/utils/tank/tankMaps'

const {
  currentRoomState: room,
  myPlayerId,
  openRooms,
  notice,
  fetchOpenRooms,
  createRoom,
  joinRoom,
  leaveRoom,
  switchTeam,
  toggleReady,
  toggleBots,
  selectMap,
  startGame,
  kickPlayer,
  getSavedPlayerName
} = useTankV2Socket()

const playerName = ref(getSavedPlayerName() || `Gunner-${Math.floor(100 + Math.random() * 900)}`)
const joinCode = ref('')
const busy = ref(false)
const copied = ref(false)

const isHost = computed(() => !!room.value && room.value.hostPlayerId === myPlayerId.value)
const myPlayer = computed(() => room.value?.players.find((p) => p.id === myPlayerId.value) || null)
const bluePlayers = computed(() => room.value?.players.filter((p) => p.team === 'blue') || [])
const redPlayers = computed(() => room.value?.players.filter((p) => p.team === 'red') || [])

let pollTimer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  void fetchOpenRooms()
  pollTimer = setInterval(() => {
    if (!room.value) void fetchOpenRooms()
  }, 4000)
})

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer)
})

async function handleCreate() {
  if (busy.value) return
  busy.value = true
  try {
    await createRoom(playerName.value.trim() || 'Gunner', { botFill: true })
  } catch (err: any) {
    notice.value = err?.message || 'Không thể tạo phòng.'
  } finally {
    busy.value = false
  }
}

async function handleJoin(code: string) {
  if (busy.value || !code.trim()) return
  busy.value = true
  try {
    await joinRoom(code, playerName.value.trim() || 'Gunner')
  } catch (err: any) {
    notice.value = err?.message || 'Không tìm thấy phòng hoặc trận đã bắt đầu.'
  } finally {
    busy.value = false
  }
}

function onSelectMap(e: Event) {
  const val = parseInt((e.target as HTMLSelectElement).value, 10)
  if (!Number.isNaN(val)) selectMap(val)
}

async function copyCode() {
  if (!room.value) return
  try {
    await navigator.clipboard.writeText(room.value.roomCode)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    // ignore
  }
}
</script>

<style scoped>
.v2-lobby {
  width: 100%;
  max-width: 1120px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.v2-hero {
  text-align: center;
  margin-bottom: 4px;
}

.v2-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(249, 115, 22, 0.14);
  border: 1px solid rgba(249, 115, 22, 0.45);
  color: #fb923c;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.74rem;
  font-weight: 800;
  letter-spacing: 1.4px;
  margin-bottom: 10px;
}

.v2-title {
  font-family: 'Orbitron', sans-serif;
  font-size: clamp(1.4rem, 3vw, 2.1rem);
  font-weight: 900;
  color: #f8fafc;
  margin: 0 0 8px;
  letter-spacing: 0.5px;
}

.v2-sub {
  color: var(--text-muted);
  font-size: 0.92rem;
  margin: 0;
}

.v2-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(239, 68, 68, 0.15);
  border: 1px solid rgba(239, 68, 68, 0.45);
  color: #fca5a5;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 0.88rem;
}

.v2-entry-grid {
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  gap: 20px;
}

@media (max-width: 860px) {
  .v2-entry-grid {
    grid-template-columns: 1fr;
  }
}

.entry-card,
.v2-room-card {
  background: var(--card-bg-soft);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.card-heading {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.92rem;
  font-weight: 800;
  letter-spacing: 1px;
  color: #f8fafc;
  margin: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field label {
  font-size: 0.8rem;
  color: var(--text-muted);
  font-weight: 600;
}

.text-input {
  background: rgba(15, 23, 42, 0.75);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 14px;
  color: #f8fafc;
  font-size: 0.95rem;
  outline: none;
}

.text-input:focus {
  border-color: #fb923c;
}

.btn-create {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 13px 16px;
  border-radius: 11px;
  border: none;
  background: linear-gradient(135deg, #f97316, #ea580c);
  color: #fff;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.82rem;
  font-weight: 800;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s;
}

.btn-create:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 24px rgba(249, 115, 22, 0.35);
}

.divider {
  text-align: center;
  position: relative;
  font-size: 0.72rem;
  color: var(--text-muted);
  letter-spacing: 1px;
}

.join-row {
  display: flex;
  gap: 10px;
}

.code-input {
  flex: 1;
  text-transform: uppercase;
  font-family: 'Orbitron', sans-serif;
  letter-spacing: 2px;
}

.btn-join {
  padding: 0 20px;
  border-radius: 10px;
  border: 1px solid rgba(56, 189, 248, 0.5);
  background: rgba(56, 189, 248, 0.15);
  color: #7dd3fc;
  font-family: 'Orbitron', sans-serif;
  font-weight: 800;
  font-size: 0.8rem;
  cursor: pointer;
}

.controls-card {
  margin-top: 4px;
  background: rgba(15, 23, 42, 0.55);
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 12px;
  padding: 14px;
}

.controls-title {
  font-family: 'Orbitron', sans-serif;
  font-size: 0.72rem;
  font-weight: 800;
  color: #fb923c;
  margin-bottom: 10px;
  letter-spacing: 1px;
}

.controls-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 12px;
  font-size: 0.8rem;
  color: #cbd5e1;
}

.controls-grid kbd {
  display: inline-block;
  padding: 2px 6px;
  margin-right: 4px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.16);
  font-family: monospace;
  font-size: 0.75rem;
  color: #f8fafc;
}

.rooms-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.refresh-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: 1px solid var(--border);
  color: var(--text-muted);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 0.78rem;
  cursor: pointer;
}

.empty-rooms {
  color: var(--text-muted);
  font-size: 0.88rem;
  text-align: center;
  padding: 36px 16px;
  background: rgba(15, 23, 42, 0.35);
  border-radius: 12px;
}

.open-rooms-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.open-room-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.55);
  border: 1px solid rgba(148, 163, 184, 0.16);
}

.or-top {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 4px;
}

.or-code {
  font-family: 'Orbitron', sans-serif;
  font-weight: 800;
  color: #fb923c;
  font-size: 0.9rem;
}

.or-host {
  font-size: 0.82rem;
  color: #e2e8f0;
}

.or-meta {
  font-size: 0.78rem;
  color: var(--text-muted);
}

.btn-join-sm {
  padding: 7px 14px;
  border-radius: 8px;
  border: none;
  background: #38bdf8;
  color: #020617;
  font-weight: 800;
  font-size: 0.78rem;
  cursor: pointer;
}

/* Inside room */
.room-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}

.room-label {
  font-size: 0.7rem;
  color: var(--text-muted);
  letter-spacing: 1px;
}

.room-code-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.room-code {
  font-family: 'Orbitron', sans-serif;
  font-size: 1.45rem;
  font-weight: 900;
  color: #fb923c;
  letter-spacing: 2px;
}

.icon-btn {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--border);
  color: #e2e8f0;
  border-radius: 8px;
  padding: 6px;
  cursor: pointer;
}

.room-meta-pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.meta-chip {
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.7);
  border: 1px solid var(--border);
  font-size: 0.8rem;
  color: #cbd5e1;
}

.meta-chip.active {
  border-color: rgba(34, 197, 94, 0.5);
  color: #86efac;
}

.btn-leave {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid rgba(239, 68, 68, 0.45);
  background: rgba(239, 68, 68, 0.12);
  color: #fca5a5;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
}

.host-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.55);
}

.host-group {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.84rem;
  color: #cbd5e1;
}

.map-select {
  background: #0f172a;
  border: 1px solid var(--border);
  color: #f8fafc;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 0.84rem;
}

.toggle-bot-btn {
  padding: 7px 14px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: rgba(255, 255, 255, 0.04);
  color: #cbd5e1;
  font-size: 0.82rem;
  cursor: pointer;
}

.toggle-bot-btn.on {
  border-color: rgba(34, 197, 94, 0.5);
  background: rgba(34, 197, 94, 0.12);
  color: #86efac;
}

.teams-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

@media (max-width: 700px) {
  .teams-grid {
    grid-template-columns: 1fr;
  }
}

.team-col {
  border-radius: 12px;
  padding: 14px;
  background: rgba(15, 23, 42, 0.55);
  border: 1px solid var(--border);
}

.team-col.blue {
  border-top: 3px solid #38bdf8;
}

.team-col.red {
  border-top: 3px solid #f43f5e;
}

.team-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.82rem;
  font-weight: 800;
  margin-bottom: 12px;
}

.switch-btn {
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  font-size: 0.74rem;
  cursor: pointer;
}

.player-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.player-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 9px 12px;
  border-radius: 9px;
  background: rgba(30, 41, 59, 0.65);
}

.player-row.me {
  border: 1px solid rgba(251, 146, 60, 0.55);
}

.p-name {
  font-size: 0.88rem;
  font-weight: 600;
  color: #f8fafc;
  display: flex;
  align-items: center;
  gap: 6px;
}

.tag {
  font-size: 0.65rem;
  font-weight: 800;
  padding: 2px 6px;
  border-radius: 4px;
}

.tag.host {
  background: rgba(250, 204, 21, 0.2);
  color: #fde047;
}

.tag.you {
  background: rgba(56, 189, 248, 0.2);
  color: #7dd3fc;
}

.p-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ready-badge {
  font-size: 0.74rem;
  color: var(--text-muted);
}

.ready-badge.ok {
  color: #4ade80;
  font-weight: 700;
}

.kick-btn {
  background: transparent;
  border: none;
  color: #f87171;
  cursor: pointer;
  font-weight: 800;
}

.empty-slot {
  font-size: 0.82rem;
  color: var(--text-muted);
  text-align: center;
  padding: 18px 8px;
  border: 1px dashed rgba(148, 163, 184, 0.2);
  border-radius: 9px;
}

.room-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}

.controls-mini {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 0.78rem;
  color: var(--text-muted);
}

.controls-mini b {
  color: #e2e8f0;
}

.btn-primary-launch {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
  border-radius: 11px;
  border: none;
  background: linear-gradient(135deg, #f97316, #ea580c);
  color: #fff;
  font-family: 'Orbitron', sans-serif;
  font-size: 0.86rem;
  font-weight: 900;
  cursor: pointer;
}

.btn-primary-launch.ready {
  background: linear-gradient(135deg, #16a34a, #15803d);
}

.icon {
  width: 16px;
  height: 16px;
}
</style>
