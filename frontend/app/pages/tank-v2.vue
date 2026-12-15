<template>
  <div class="tank-v2-page" :class="{ 'in-game': inGame }">
    <div v-if="!inGame" class="tank-nav-bar">
      <NuxtLink to="/" class="btn btn-secondary back-btn">
        <LucideArrowLeft class="icon" /> QUAY LẠI CHỌN GAME
      </NuxtLink>

      <div class="game-switch-pills">
        <NuxtLink to="/matrix" class="pill-item">
          <LucideGrid3x3 class="icon" /> MATRIX
        </NuxtLink>
        <NuxtLink to="/tank" class="pill-item">
          <LucideShield class="icon" /> TANK V1
        </NuxtLink>
        <span class="pill-item active">
          <LucideCrosshair class="icon" /> TANK V2 FPS
        </span>
        <NuxtLink to="/caro" class="pill-item">
          <LucideSwords class="icon" /> CARO
        </NuxtLink>
      </div>
    </div>

    <div v-if="booting || isResuming" class="resuming">
      <LucideLoader2 class="icon spin" /> Đang khôi phục phòng Tank V2...
    </div>
    <TankV2Game v-else-if="inGame" />
    <TankV2Lobby v-else />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import {
  LucideArrowLeft,
  LucideGrid3x3,
  LucideShield,
  LucideCrosshair,
  LucideSwords,
  LucideLoader2
} from '@lucide/vue'
import TankV2Lobby from '~/components/tankV2/TankV2Lobby.vue'
import TankV2Game from '~/components/tankV2/TankV2Game.vue'
import { useTankV2Socket } from '~/composables/useTankV2Socket'

const { currentRoomState, isResuming, hasStoredSession, resumeSession, leaveRoom } = useTankV2Socket()

const booting = ref(!currentRoomState.value && hasStoredSession())
const inGame = computed(() => !!currentRoomState.value && currentRoomState.value.status !== 'LOBBY')

onMounted(async () => {
  try {
    if (!currentRoomState.value) await resumeSession()
  } finally {
    booting.value = false
  }
})

onBeforeUnmount(() => {
  if (currentRoomState.value?.status === 'LOBBY') {
    void leaveRoom()
  }
})
</script>

<style scoped>
.tank-v2-page {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-height: calc(100vh - 80px);
  width: 100%;
  padding: 0 var(--space-4) var(--space-6);
}

.tank-v2-page.in-game {
  position: fixed;
  inset: 0;
  z-index: 50;
  min-height: 100vh;
  padding: 0;
  background: #020617;
  overflow: hidden;
}

.tank-nav-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  max-width: 1120px;
  width: 100%;
  padding: var(--space-4) 0;
}

.back-btn {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  text-decoration: none;
  font-size: 0.85rem;
}

.game-switch-pills {
  display: flex;
  background: var(--card-bg-soft);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 4px;
  gap: 4px;
  flex-wrap: wrap;
}

.pill-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-family: 'Orbitron', sans-serif;
  font-size: 0.72rem;
  font-weight: 700;
  text-decoration: none;
  color: var(--text-muted);
  transition: all 0.2s;
}

.pill-item:hover:not(.active) {
  color: var(--text-main);
  background: rgba(255, 255, 255, 0.05);
}

.pill-item.active {
  background: linear-gradient(135deg, #f97316, #ea580c);
  color: #fff;
  font-weight: 800;
  box-shadow: 0 0 12px rgba(249, 115, 22, 0.45);
}

.resuming {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: var(--space-6);
  color: var(--text-muted);
  font-size: 0.9rem;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.icon {
  width: 15px;
  height: 15px;
}

@media (max-width: 768px) {
  .tank-nav-bar {
    flex-direction: column;
    gap: var(--space-3);
    align-items: stretch;
  }
}
</style>
