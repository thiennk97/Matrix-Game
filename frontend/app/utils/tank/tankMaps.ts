// Shared tile ids and world dimensions. Map layouts live on the server (src/core/tankMaps.js)
// and arrive with the match state, so every player renders the identical battlefield.

export const TILE_EMPTY = 0
export const TILE_BRICK = 1
export const TILE_STEEL = 2
export const TILE_WATER = 3
export const TILE_TREES = 4
export const TILE_BASE_BLUE = 5 // Blue eagle (south)
export const TILE_BASE_RED = 6 // Red eagle (north)
export const TILE_FORT_BLUE = 7 // Blue fortified wall (5 hits)
export const TILE_FORT_RED = 8 // Red fortified wall (5 hits)

export const MAP_SIZE = 26
export const TILE_SIZE = 16
export const WORLD_SIZE = MAP_SIZE * TILE_SIZE
export const TANK_SIZE = 28
export const BULLET_SIZE = 6
export const FORT_MAX_HP = 12

export const PVP_MAP_NAMES = [
  'Pháo Đài Cổ',
  'Rừng Rậm Phục Kích',
  'Mê Cung Thép',
  'Độc Đạo Qua Sông',
  'Lưỡng Cầu Huyết Chiến',
  'Đại Địa Đạo - Vạn Gạch',
  'Bàn Cờ Chiến Thuật',
  'Song Đảo Sinh Tử',
  'Đấu Trường Đẫm Máu',
  'Ngã Ba Lửa',
  'Chiến Hào Song Song',
  'Trọng Trấn Bất Khả Xâm Phạm',
  'Kim Cương Lửa',
  'Ba Cầu Vượt Sông',
  'Mê Cung Xoắn Ốc',
  'Rừng Ma Ám',
  'Hành Lang Tử Thần',
  'Thập Tự Chiến',
  'Tam Giác Quỷ',
  'Hồ Trung Tâm',
  'Quần Đảo Thép',
  'Bão Gạch',
  'Cổng Địa Ngục',
  'Ma Trận Cột',
  'Sa Mạc Lửa',
  'Dòng Sông Zigzag',
  'Pháo Đài Kép',
  'Vòng Xoáy Tử Thần',
  'Đảo Hoang Hỗn Loạn',
  'Hang Ổ Quái Vật'
]
