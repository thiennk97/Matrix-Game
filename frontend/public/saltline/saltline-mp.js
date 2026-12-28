(() => {
  'use strict';

  const NAME_KEY = 'saltline_mp_name';
  const QUALITY_KEY = 'saltline_quality';
  const MAC_MODE_KEY = 'saltline_mac_mode';
  const IS_MAC_PLATFORM = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  let macTrackpadMode = (() => {
    try {
      const saved = localStorage.getItem(MAC_MODE_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch { /* ignore */ }
    return IS_MAC_PLATFORM;
  })();
  let kbFireHeld = false;
  let rawShiftHeld = false;
  let qKeyDownAt = 0;
  let prevWeaponId = null;
  let tpSmoothDx = 0;
  let tpSmoothDy = 0;
  let suppressPauseTimer = null;
  const lastBuyMemory = {
    primary: null,
    secondary: null,
    melee: null,
    wantArmor: true,
    wantHe: 1,
    wantFlash: 1
  };
  let G = null;
  let THREE = null;
  let socket = null;

  let mpActive = false;
  let myPlayerId = null;
  let currentRoom = null;
  let openRooms = [];
  let spawnPoints = [];
  let teamSpawns = { blue: [], red: [], all: [] };
  const remotePlayers = new Map();
  let originalEnemySpawn = null;
  let originalEnemyRaycast = null;
  let originalPlayerShot = null;
  let origMenusShow = null;
  let stateSendTimer = null;
  let animHookInstalled = false;
  let fireHookInstalled = false;

  // Articulated CS Operator GLB cache (6 random skins!)
  const OPERATOR_LABELS = {
    ct_gign: 'GIGN',
    ct_sas: 'SAS',
    ct_seal: 'SEAL',
    t_phoenix: 'PHOENIX',
    t_leet: 'ELITE',
    t_arctic: 'ARCTIC'
  };
  const operatorTemplates = new Map(); // skinId -> GLTF scene
  const operatorLoading = new Set();
  const deathPuffs = [];
  let localDeathState = {
    active: false,
    t: 0,
    killerPos: null,
    startY: 0,
    startYaw: 0,
    startPitch: 0,
    remaining: 3.0,
    killerName: '',
    weaponName: '',
    baseLabel: ''
  };
  let localDeathTimer = null;
  let killBannerTimer = 0;

  // Solo loadout state (so [B] Buy Menu & all 16 Blender weapons + grenades work in Solo too!)
  const soloLoadout = {
    primaryWeapon: 'pac9',
    secondaryWeapon: 'usp',
    meleeWeapon: 'knife',
    activeWeapon: 'pac9',
    heCount: 2,
    flashCount: 3
  };

  // Pre-allocated scratch vectors (zero GC per shot / frame!)
  let _scOrigin, _scDir, _scTarget, _scCenter, _scMuzzle, _scSpread;

  // ---------------------------------------------------------------------------
  // 1. Complete Tactical Weapon Arsenal (CS-Calibrated Recoil + 6 Distinct 3D Reticles)
  // ---------------------------------------------------------------------------
  const WEAPONS = {
    usp: {
      id: 'usp', name: 'USP-S Tactical', slot: 'secondary', price: 0,
      dmg: 24, pellets: 1, magSize: 12, reserveMax: 60, reloadSec: 1.55,
      fireDelayMs: 165, auto: false,
      baseSpread: 0.009, adsSpread: 0.0018, moveInacc: 0.010, jumpInacc: 0.050,
      recoilPitch: 0.0075, recoilYaw: 0.0020, climbShots: 4, bloomAdd: 0.0045, maxBloom: 0.024,
      adsFov: 60, muzzleZ: -0.34, soundClass: 'silenced', opticType: 'tritium_3dot', opticColor: '#22ff66', scope: false
    },
    g34: {
      id: 'g34', name: 'Glock 34 Match', slot: 'secondary', price: 500,
      dmg: 29, pellets: 1, magSize: 17, reserveMax: 85, reloadSec: 1.5,
      fireDelayMs: 135, auto: false,
      baseSpread: 0.010, adsSpread: 0.0022, moveInacc: 0.009, jumpInacc: 0.045,
      recoilPitch: 0.0085, recoilYaw: 0.0028, climbShots: 5, bloomAdd: 0.0050, maxBloom: 0.028,
      adsFov: 60, muzzleZ: -0.30, soundClass: 'pistol', opticType: 'reflex_dot', opticColor: '#ff2b2b', scope: false
    },
    deagle: {
      id: 'deagle', name: 'Desert Eagle .50', slot: 'secondary', price: 650,
      dmg: 56, pellets: 1, magSize: 7, reserveMax: 35, reloadSec: 1.85,
      fireDelayMs: 350, auto: false,
      baseSpread: 0.009, adsSpread: 0.0012, moveInacc: 0.020, jumpInacc: 0.072,
      recoilPitch: 0.0260, recoilYaw: 0.0055, climbShots: 2, bloomAdd: 0.0140, maxBloom: 0.048,
      adsFov: 54, muzzleZ: -0.32, soundClass: 'deagle', opticType: 'tritium_3dot', opticColor: '#ff2820', scope: false
    },
    p250: {
      id: 'p250', name: 'P250 Compact', slot: 'secondary', price: 300,
      dmg: 34, pellets: 1, magSize: 13, reserveMax: 65, reloadSec: 1.55,
      fireDelayMs: 150, auto: false,
      baseSpread: 0.009, adsSpread: 0.0016, moveInacc: 0.011, jumpInacc: 0.052,
      recoilPitch: 0.0105, recoilYaw: 0.0032, climbShots: 4, bloomAdd: 0.0055, maxBloom: 0.030,
      adsFov: 58, muzzleZ: -0.31, soundClass: 'pistol', opticType: 'tritium_3dot', opticColor: '#22ff66', scope: false
    },
    fiveseven: {
      id: 'fiveseven', name: 'FN Five-seveN', slot: 'secondary', price: 500,
      dmg: 31, pellets: 1, magSize: 20, reserveMax: 100, reloadSec: 1.65,
      fireDelayMs: 140, auto: false,
      baseSpread: 0.0085, adsSpread: 0.0014, moveInacc: 0.010, jumpInacc: 0.048,
      recoilPitch: 0.0082, recoilYaw: 0.0026, climbShots: 6, bloomAdd: 0.0046, maxBloom: 0.028,
      adsFov: 58, muzzleZ: -0.33, soundClass: 'pistol', opticType: 'reflex_dot', opticColor: '#22d3ee', scope: false
    },
    revolver: {
      id: 'revolver', name: 'R8 Revolver .44', slot: 'secondary', price: 700,
      dmg: 74, pellets: 1, magSize: 6, reserveMax: 24, reloadSec: 2.15,
      fireDelayMs: 480, auto: false,
      baseSpread: 0.0075, adsSpread: 0.0008, moveInacc: 0.016, jumpInacc: 0.068,
      recoilPitch: 0.0320, recoilYaw: 0.0065, climbShots: 1, bloomAdd: 0.0150, maxBloom: 0.044,
      adsFov: 52, muzzleZ: -0.34, soundClass: 'deagle', opticType: 'tritium_3dot', opticColor: '#ff2820', scope: false
    },
    m3: {
      id: 'm3', name: 'M3 Super 90', slot: 'primary', price: 1500,
      dmg: 19, pellets: 7, magSize: 8, reserveMax: 32, reloadSec: 2.35,
      fireDelayMs: 740, auto: false, pumpAction: true,
      baseSpread: 0.056, adsSpread: 0.040, moveInacc: 0.015, jumpInacc: 0.038,
      recoilPitch: 0.0320, recoilYaw: 0.0080, climbShots: 1, bloomAdd: 0.0080, maxBloom: 0.026,
      adsFov: 62, muzzleZ: -0.58, soundClass: 'shotgun', opticType: 'shotgun_circle', opticColor: '#4ade80', scope: false
    },
    mp5: {
      id: 'mp5', name: 'MP5 Navy', slot: 'primary', price: 1200,
      dmg: 22, pellets: 1, magSize: 30, reserveMax: 120, reloadSec: 1.9,
      fireDelayMs: 80, auto: true,
      baseSpread: 0.015, adsSpread: 0.0038, moveInacc: 0.009, jumpInacc: 0.040,
      recoilPitch: 0.0052, recoilYaw: 0.0026, climbShots: 8, bloomAdd: 0.0032, maxBloom: 0.030,
      sprayCurve: [0, 0.001, 0.002, 0.003, -0.002, -0.004, -0.002, 0.003, 0.004, -0.003],
      adsFov: 56, muzzleZ: -0.46, soundClass: 'smg', opticType: 'reflex_dot', opticColor: '#ff3030', scope: false
    },
    p90: {
      id: 'p90', name: 'FN P90', slot: 'primary', price: 1800,
      dmg: 20, pellets: 1, magSize: 50, reserveMax: 150, reloadSec: 2.3,
      fireDelayMs: 68, auto: true,
      baseSpread: 0.018, adsSpread: 0.0048, moveInacc: 0.007, jumpInacc: 0.036,
      recoilPitch: 0.0056, recoilYaw: 0.0038, climbShots: 12, bloomAdd: 0.0028, maxBloom: 0.036,
      sprayCurve: [0, 0.001, 0.003, 0.005, 0.004, -0.002, -0.006, -0.005, 0.002, 0.006, 0.003, -0.005],
      adsFov: 56, muzzleZ: -0.42, soundClass: 'smg', opticType: 'reflex_dot', opticColor: '#22d3ee', scope: false
    },
    pac9: {
      id: 'pac9', name: 'PAC-9 Carbine', slot: 'primary', price: 2200,
      dmg: 28, pellets: 1, magSize: 30, reserveMax: 150, reloadSec: 2.1,
      fireDelayMs: 85, auto: true,
      baseSpread: 0.012, adsSpread: 0.0016, moveInacc: 0.013, jumpInacc: 0.045,
      recoilPitch: 0.0088, recoilYaw: 0.0036, climbShots: 9, bloomAdd: 0.0045, maxBloom: 0.036,
      adsFov: 52, muzzleZ: -0.52, soundClass: 'rifle', opticType: 'native', opticColor: '#ff2b14', scope: false
    },
    ak47: {
      id: 'ak47', name: 'AK-47 (Blender)', slot: 'primary', price: 2500,
      dmg: 38, pellets: 1, magSize: 30, reserveMax: 90, reloadSec: 2.15,
      fireDelayMs: 100, auto: true,
      baseSpread: 0.013, adsSpread: 0.0018, moveInacc: 0.024, jumpInacc: 0.080,
      recoilPitch: 0.0122, recoilYaw: 0.0060, climbShots: 9, bloomAdd: 0.0062, maxBloom: 0.044,
      // Authentic CS AK-47 "7" spray pattern (3 straight up, pull left, then horizontal weave)
      sprayCurve: [0, 0.0008, 0.0015, -0.0055, -0.0085, -0.0095, -0.0060, 0.0045, 0.0105, 0.0110, 0.0050, -0.0085, -0.0110, -0.0040, 0.0090],
      adsFov: 52, muzzleZ: -0.58, soundClass: 'ak', opticType: 'kobra_chevron', opticColor: '#ff9818', scope: false
    },
    m4a1: {
      id: 'm4a1', name: 'M4A1-S (Blender)', slot: 'primary', price: 2700,
      dmg: 33, pellets: 1, magSize: 25, reserveMax: 100, reloadSec: 2.0,
      fireDelayMs: 92, auto: true,
      baseSpread: 0.009, adsSpread: 0.0012, moveInacc: 0.015, jumpInacc: 0.058,
      recoilPitch: 0.0072, recoilYaw: 0.0032, climbShots: 8, bloomAdd: 0.0038, maxBloom: 0.028,
      // Tight CS M4A1-S suppressed spray (forgiving vertical + gentle left/right)
      sprayCurve: [0, 0.0005, 0.0010, -0.0028, -0.0042, -0.0035, 0.0022, 0.0048, 0.0035, -0.0030, -0.0045],
      adsFov: 50, muzzleZ: -0.58, soundClass: 'silenced', opticType: 'holo_eotech', opticColor: '#22ff66', scope: false
    },
    honey_badger: {
      id: 'honey_badger', name: 'Q Honey Badger', slot: 'primary', price: 2400,
      dmg: 31, pellets: 1, magSize: 30, reserveMax: 120, reloadSec: 1.9,
      fireDelayMs: 82, auto: true,
      baseSpread: 0.010, adsSpread: 0.0015, moveInacc: 0.013, jumpInacc: 0.050,
      recoilPitch: 0.0076, recoilYaw: 0.0034, climbShots: 8, bloomAdd: 0.0040, maxBloom: 0.030,
      sprayCurve: [0, 0.0008, 0.0018, -0.0030, -0.0045, 0.0025, 0.0048, -0.0032, -0.0042],
      adsFov: 52, muzzleZ: -0.52, soundClass: 'silenced', opticType: 'holo_eotech', opticColor: '#38bdf8', scope: false
    },
    awp: {
      id: 'awp', name: 'AWP Magnum (Blender)', slot: 'primary', price: 4200,
      dmg: 118, pellets: 1, magSize: 5, reserveMax: 20, reloadSec: 2.7,
      fireDelayMs: 1280, auto: false, boltAction: true,
      baseSpread: 0.048, adsSpread: 0.0004, moveInacc: 0.045, jumpInacc: 0.14,
      recoilPitch: 0.0380, recoilYaw: 0.0050, climbShots: 1, bloomAdd: 0.0080, maxBloom: 0.032,
      adsFov: 22, muzzleZ: -0.68, soundClass: 'sniper', opticType: 'sniper', opticColor: '#ef4444', scope: true
    },
    mac10: {
      id: 'mac10', name: 'MAC-10 SMG', slot: 'primary', price: 1050,
      dmg: 21, pellets: 1, magSize: 30, reserveMax: 120, reloadSec: 1.85,
      fireDelayMs: 60, auto: true,
      baseSpread: 0.022, adsSpread: 0.0068, moveInacc: 0.008, jumpInacc: 0.038,
      recoilPitch: 0.0068, recoilYaw: 0.0046, climbShots: 10, bloomAdd: 0.0038, maxBloom: 0.042,
      sprayCurve: [0, 0.002, 0.004, 0.005, 0.003, -0.004, -0.006, 0.003, 0.006, -0.005],
      adsFov: 58, muzzleZ: -0.34, soundClass: 'smg', opticType: 'reflex_dot', opticColor: '#f59e0b', scope: false
    },
    famas: {
      id: 'famas', name: 'FAMAS F1', slot: 'primary', price: 2050,
      dmg: 29, pellets: 1, magSize: 25, reserveMax: 90, reloadSec: 2.1,
      fireDelayMs: 84, auto: true,
      baseSpread: 0.011, adsSpread: 0.0018, moveInacc: 0.017, jumpInacc: 0.060,
      recoilPitch: 0.0092, recoilYaw: 0.0044, climbShots: 7, bloomAdd: 0.0048, maxBloom: 0.038,
      sprayCurve: [0, 0.0012, -0.0035, -0.0055, 0.0030, 0.0062, -0.0045, -0.0060, 0.0050],
      adsFov: 52, muzzleZ: -0.52, soundClass: 'rifle', opticType: 'kobra_chevron', opticColor: '#84cc16', scope: false
    },
    aug: {
      id: 'aug', name: 'Steyr AUG A3', slot: 'primary', price: 3300,
      dmg: 38, pellets: 1, magSize: 30, reserveMax: 90, reloadSec: 2.25,
      fireDelayMs: 175, auto: false, hideModelInAds: true,
      baseSpread: 0.011, adsSpread: 0.0010, moveInacc: 0.018, jumpInacc: 0.062,
      recoilPitch: 0.011, recoilYaw: 0.0034, climbShots: 6, bloomAdd: 0.0042, maxBloom: 0.032,
      sprayCurve: [0, 0.0008, -0.0025, -0.0042, -0.0030, 0.0032, 0.0048, -0.0035],
      adsFov: 36, muzzleZ: -0.54, soundClass: 'rifle', opticType: 'acog', opticColor: '#4ade80', scope: false
    },
    sg553: {
      id: 'sg553', name: 'SG 553 Scoped', slot: 'primary', price: 3000,
      dmg: 44, pellets: 1, magSize: 30, reserveMax: 90, reloadSec: 2.25,
      fireDelayMs: 195, auto: false, hideModelInAds: true,
      baseSpread: 0.011, adsSpread: 0.0009, moveInacc: 0.020, jumpInacc: 0.068,
      recoilPitch: 0.013, recoilYaw: 0.0046, climbShots: 6, bloomAdd: 0.0048, maxBloom: 0.038,
      sprayCurve: [0, -0.0015, -0.0040, -0.0065, -0.0050, 0.0045, 0.0072, -0.0055],
      adsFov: 34, muzzleZ: -0.56, soundClass: 'ak', opticType: 'acog', opticColor: '#ef4444', scope: false
    },
    ssg08: {
      id: 'ssg08', name: 'SSG 08 Scout', slot: 'primary', price: 1700,
      dmg: 82, pellets: 1, magSize: 10, reserveMax: 50, reloadSec: 2.15,
      fireDelayMs: 920, auto: false, boltAction: true,
      baseSpread: 0.032, adsSpread: 0.0006, moveInacc: 0.022, jumpInacc: 0.010,
      recoilPitch: 0.0220, recoilYaw: 0.0030, climbShots: 1, bloomAdd: 0.0050, maxBloom: 0.020,
      adsFov: 26, muzzleZ: -0.64, soundClass: 'sniper', opticType: 'sniper', opticColor: '#4ade80', scope: true
    },
    m249: {
      id: 'm249', name: 'M249 SAW (51)', slot: 'primary', price: 5200,
      dmg: 32, pellets: 1, magSize: 100, reserveMax: 200, reloadSec: 3.1,
      fireDelayMs: 78, auto: true,
      baseSpread: 0.018, adsSpread: 0.0032, moveInacc: 0.026, jumpInacc: 0.085,
      recoilPitch: 0.0140, recoilYaw: 0.0078, climbShots: 14, bloomAdd: 0.0052, maxBloom: 0.056,
      sprayCurve: [0, 0.002, 0.005, -0.006, -0.010, 0.008, 0.012, -0.011, -0.013, 0.011, 0.013, -0.012],
      adsFov: 52, muzzleZ: -0.66, soundClass: 'lmg', opticType: 'kobra_chevron', opticColor: '#facc15', scope: false
    },
    knife: {
      id: 'knife', name: '🔪 Dao Găm Chiến Thuật', slot: 'melee', price: 0, melee: true,
      dmg: 48, heavyDmg: 95, meleeRange: 2.5, heavyRange: 2.7,
      pellets: 1, magSize: 1, reserveMax: 0, reloadSec: 0.5,
      fireDelayMs: 420, heavyDelayMs: 760, auto: true,
      baseSpread: 0, adsSpread: 0, moveInacc: 0, jumpInacc: 0,
      recoilPitch: 0.006, recoilYaw: 0.003, bloomAdd: 0, maxBloom: 0,
      adsFov: 70, muzzleZ: -0.3, soundClass: 'melee_blade', opticType: '', scope: false
    },
    axe: {
      id: 'axe', name: '🪓 Rìu Chiến BC-Axe (CF)', slot: 'melee', price: 1200, melee: true,
      dmg: 68, heavyDmg: 125, meleeRange: 2.8, heavyRange: 3.0,
      pellets: 1, magSize: 1, reserveMax: 0, reloadSec: 0.5,
      fireDelayMs: 560, heavyDelayMs: 900, auto: true,
      baseSpread: 0, adsSpread: 0, moveInacc: 0, jumpInacc: 0,
      recoilPitch: 0.012, recoilYaw: 0.005, bloomAdd: 0, maxBloom: 0,
      adsFov: 70, muzzleZ: -0.35, soundClass: 'melee_axe', opticType: '', scope: false
    },
    katana: {
      id: 'katana', name: '⚔️ Kiếm Katana (CF)', slot: 'melee', price: 1800, melee: true,
      dmg: 62, heavyDmg: 118, meleeRange: 3.4, heavyRange: 3.7,
      pellets: 1, magSize: 1, reserveMax: 0, reloadSec: 0.5,
      fireDelayMs: 480, heavyDelayMs: 850, auto: true,
      baseSpread: 0, adsSpread: 0, moveInacc: 0, jumpInacc: 0,
      recoilPitch: 0.010, recoilYaw: 0.006, bloomAdd: 0, maxBloom: 0,
      adsFov: 70, muzzleZ: -0.45, soundClass: 'melee_katana', opticType: '', scope: false
    },
    chicken: {
      id: 'chicken', name: '🐔 Con Gà Cao Su (CF)', slot: 'melee', price: 900, melee: true,
      dmg: 55, heavyDmg: 110, meleeRange: 2.6, heavyRange: 2.8,
      pellets: 1, magSize: 1, reserveMax: 0, reloadSec: 0.5,
      fireDelayMs: 440, heavyDelayMs: 780, auto: true,
      baseSpread: 0, adsSpread: 0, moveInacc: 0, jumpInacc: 0,
      recoilPitch: 0.008, recoilYaw: 0.005, bloomAdd: 0, maxBloom: 0,
      adsFov: 70, muzzleZ: -0.35, soundClass: 'melee_chicken', opticType: '', scope: false
    },
    he_hand: {
      id: 'he_hand', name: '💣 Bom Nổ (HE)', slot: 'grenade', price: 300, grenadeType: 'he',
      dmg: 96, pellets: 1, magSize: 1, reserveMax: 0, reloadSec: 0.5,
      fireDelayMs: 650, auto: false,
      baseSpread: 0, adsSpread: 0, moveInacc: 0, jumpInacc: 0,
      recoilPitch: 0, recoilYaw: 0, bloomAdd: 0, maxBloom: 0,
      adsFov: 72, muzzleZ: -0.3, soundClass: 'grenade', opticType: '', scope: false
    },
    flash_hand: {
      id: 'flash_hand', name: '⚡ Bom Choáng (Flash)', slot: 'grenade', price: 200, grenadeType: 'flash',
      dmg: 0, pellets: 1, magSize: 1, reserveMax: 0, reloadSec: 0.5,
      fireDelayMs: 650, auto: false,
      baseSpread: 0, adsSpread: 0, moveInacc: 0, jumpInacc: 0,
      recoilPitch: 0, recoilYaw: 0, bloomAdd: 0, maxBloom: 0,
      adsFov: 72, muzzleZ: -0.3, soundClass: 'grenade', opticType: '', scope: false
    }
  };

  // All 16 unified Blender GLB weapons (Blender +Y muzzle => glTF -Z FORWARD, Blender Z=0 => exact sight axis!)
  // adsY / adsZ mathematically calibrated so backZ <= -0.095 (zero near-plane clipping even at max recoil)
  // and center sightline is 100% unobstructed (0/9 rays blocked).
  const WEAPON_GLB_FILES = {
    ak47:         { url: '/saltline/models/weapons/ak47.glb?v=11',         targetLen: 0.86, offsetZ: -0.10, adsY: -0.020, adsZ: -0.19 },
    m4a1:         { url: '/saltline/models/weapons/m4a1.glb?v=11',         targetLen: 0.84, offsetZ: -0.10, adsY: -0.002, adsZ: -0.18 },
    awp:          { url: '/saltline/models/weapons/awp.glb?v=11',          targetLen: 1.00, offsetZ: -0.12, adsY: -0.010, adsZ: -0.22 },
    m3:           { url: '/saltline/models/weapons/m3.glb?v=11',           targetLen: 0.90, offsetZ: -0.10, adsY: -0.022, adsZ: -0.20 },
    deagle:       { url: '/saltline/models/weapons/deagle.glb?v=11',       targetLen: 0.28, offsetZ: -0.18, adsY: -0.020, adsZ: -0.03 },
    p250:         { url: '/saltline/models/weapons/p250.glb?v=1',          targetLen: 0.25, offsetZ: -0.18, adsY: -0.018, adsZ: -0.03 },
    fiveseven:    { url: '/saltline/models/weapons/fiveseven.glb?v=1',     targetLen: 0.27, offsetZ: -0.18, adsY: -0.018, adsZ: -0.03 },
    revolver:     { url: '/saltline/models/weapons/revolver.glb?v=1',      targetLen: 0.31, offsetZ: -0.18, adsY: -0.022, adsZ: -0.03 },
    p90:          { url: '/saltline/models/weapons/p90.glb?v=11',          targetLen: 0.50, offsetZ: -0.06, adsY: -0.002, adsZ: -0.13 },
    mp5:          { url: '/saltline/models/weapons/mp5.glb?v=11',          targetLen: 0.64, offsetZ: -0.09, adsY: -0.005, adsZ: -0.17 },
    usp:          { url: '/saltline/models/weapons/usp.glb?v=11',          targetLen: 0.34, offsetZ: -0.18, adsY: -0.016, adsZ: -0.03 },
    honey_badger: { url: '/saltline/models/weapons/honey_badger.glb?v=11', targetLen: 0.70, offsetZ: -0.09, adsY: -0.002, adsZ: -0.16 },
    g34:          { url: '/saltline/models/weapons/g34.glb?v=11',          targetLen: 0.25, offsetZ: -0.18, adsY: -0.002, adsZ: -0.03 },
    m249:         { url: '/saltline/models/weapons/m249.glb?v=11',         targetLen: 0.94, offsetZ: -0.11, adsY: -0.026, adsZ: -0.21 },
    aug:          { url: '/saltline/models/weapons/aug.glb?v=11',          targetLen: 0.78, offsetZ: -0.09, adsY: -0.010, adsZ: -0.16 },
    sg553:        { url: '/saltline/models/weapons/sg553.glb?v=11',        targetLen: 0.82, offsetZ: -0.10, adsY: -0.010, adsZ: -0.19 },
    ssg08:        { url: '/saltline/models/weapons/ssg08.glb?v=11',        targetLen: 0.96, offsetZ: -0.12, adsY: -0.010, adsZ: -0.21 },
    famas:        { url: '/saltline/models/weapons/famas.glb?v=11',        targetLen: 0.76, offsetZ: -0.09, adsY: -0.024, adsZ: -0.18 },
    mac10:        { url: '/saltline/models/weapons/mac10.glb?v=11',        targetLen: 0.34, offsetZ: -0.15, adsY: -0.026, adsZ: -0.04 },
    knife:        { url: '/saltline/models/weapons/knife.glb?v=1',         targetLen: 0.34, offsetX: 0.02, offsetY: -0.02, offsetZ: -0.14, rotX: 0.08, rotY: 0.18, rotZ: 0.16 },
    axe:          { url: '/saltline/models/weapons/axe.glb?v=1',           targetLen: 0.48, offsetX: 0.03, offsetY: -0.04, offsetZ: -0.15, rotX: 0.12, rotY: -0.22, rotZ: 0.24 },
    katana:       { url: '/saltline/models/weapons/katana.glb?v=1',        targetLen: 0.78, offsetX: 0.04, offsetY: -0.06, offsetZ: -0.18, rotX: 0.28, rotY: 0.26, rotZ: 0.44 },
    chicken:      { url: '/saltline/models/weapons/chicken.glb?v=1',       targetLen: 0.44, offsetX: 0.03, offsetY: -0.04, offsetZ: -0.15, rotX: 0.10, rotY: -0.16, rotZ: 0.18 },
    he_hand:      { url: '/saltline/models/weapons/he_grenade.glb?v=1',    targetLen: 0.15, offsetX: 0.01, offsetY: 0.01,  offsetZ: -0.15, rotX: 0.15, rotY: 0.35, rotZ: -0.10 },
    flash_hand:   { url: '/saltline/models/weapons/flashbang.glb?v=1',     targetLen: 0.17, offsetX: 0.01, offsetY: 0.01,  offsetZ: -0.15, rotX: 0.15, rotY: 0.35, rotZ: -0.10 }
  };

  const BUY_CATEGORIES = [
    {
      key: '1',
      label: '1. PISTOLS (6 KHẨU BLENDER)',
      items: [
        { key: '1', id: 'usp', price: 0, label: 'USP-S Tactical (Giảm thanh • 24 DMG)' },
        { key: '2', id: 'g34', price: 500, label: 'Glock 34 Match (17v • 29 DMG)' },
        { key: '3', id: 'p250', price: 300, label: 'P250 Compact (13v • 34 DMG • Rẻ)' },
        { key: '4', id: 'deagle', price: 650, label: 'Desert Eagle .50 (7v • 56 DMG)' },
        { key: '5', id: 'fiveseven', price: 500, label: 'FN Five-seveN (20v • 31 DMG • Bắn nhanh)' },
        { key: '6', id: 'revolver', price: 700, label: 'R8 Revolver .44 (6v • 74 DMG • 1-tap đầu!)' }
      ]
    },
    { key: '2', label: '2. SHOTGUNS', items: [{ key: '1', id: 'm3', price: 1500, label: 'M3 Super 90 (7 viên/phát)' }] },
    {
      key: '3',
      label: '3. SMGs',
      items: [
        { key: '1', id: 'mp5', price: 1200, label: 'MP5 Navy (Gọn • Chính xác)' },
        { key: '2', id: 'mac10', price: 1050, label: 'MAC-10 SMG (Siêu nhanh)' },
        { key: '3', id: 'p90', price: 1800, label: 'FN P90 (50 viên • Spray)' }
      ]
    },
    {
      key: '4',
      label: '4. RIFLES & SNIPERS',
      items: [
        { key: '1', id: 'pac9', price: 2200, label: 'PAC-9 Carbine (41 • 5.56mm)' },
        { key: '2', id: 'ak47', price: 2500, label: 'AK-47 (Spray • Headshot)' },
        { key: '3', id: 'm4a1', price: 2700, label: 'M4A1-S (EOTech • Giảm thanh)' },
        { key: '4', id: 'aug', price: 3300, label: 'Steyr AUG A3 (ACOG 2×)' },
        { key: '5', id: 'sg553', price: 3000, label: 'SG 553 Scoped (ACOG 2×)' },
        { key: '6', id: 'awp', price: 4200, label: 'AWP Magnum (Scope 4×/8×)' },
        { key: '7', id: 'ssg08', price: 1700, label: 'SSG 08 Scout (Nhẹ • Nhảy bắn)' },
        { key: '8', id: 'famas', price: 2050, label: 'FAMAS F1 (Cân bằng • Rẻ)' },
        { key: '9', id: 'honey_badger', price: 2400, label: 'Q Honey Badger (PDW)' }
      ]
    },
    { key: '5', label: '5. MACHINE GUNS', items: [{ key: '1', id: 'm249', price: 5200, label: 'M249 SAW (51 • 100 viên!)' }] },
    {
      key: '6', label: '6. CẬN CHIẾN BLENDER (CF MELEE • PHÍM [3] • [Q] ĐÂM MẠNH)',
      items: [
        { key: '1', id: 'knife', price: 0, label: '🔪 Dao Găm Chiến Thuật (Nhanh • [Q] Đâm mạnh)' },
        { key: '2', id: 'axe', price: 1200, label: '🪓 Rìu Chiến BC-Axe CF ([Q] Bổ 1-hit!)' },
        { key: '3', id: 'katana', price: 1800, label: '⚔️ Kiếm Katana CF (Tầm xa • [Q] Chém 1-hit!)' },
        { key: '4', id: 'chicken', price: 900, label: '🐔 Con Gà Cao Su CF (Kêu quang quác • [Q] 1-hit!)' }
      ]
    },
    {
      key: '8', label: '8. EQUIPMENT & BOM',
      items: [
        { key: '2', id: 'kevlar', price: 800, label: 'Kevlar + Helmet (+100 Giáp)' },
        { key: '3', id: 'flash', price: 200, label: '⚡ Bom Choáng (Flashbang • Phím [5] • Max 4)' },
        { key: '4', id: 'he', price: 300, label: '💣 Bom Nổ (HE Grenade • Phím [4] • Max 3)' }
      ]
    }
  ];

  // Weapon runtime state
  const weaponAmmo = {};
  function resetAllWeaponAmmo() {
    for (const [id, w] of Object.entries(WEAPONS)) {
      weaponAmmo[id] = { ammo: w.magSize, reserve: w.reserveMax };
    }
  }
  resetAllWeaponAmmo();

  let buyMenuOpen = false;
  let buyCategory = null;
  let qAdsToggle = false;
  let awpScoped = false;
  let awpZoomStage = 0; // 0 = hip, 1 = 4x (22deg), 2 = 8x (11deg)
  let currentOpticSig = '';

  // Custom weapon controller state
  let lastCustomShotAt = 0;
  let customBurst = 0;
  let customBloom = 0;
  let customReloadT = -1; // -1 = not reloading
  let customEquipT = 0; // >0 = raising weapon
  let customBoltT = 0; // >0 = AWP bolt / M3 pump cycle
  let prevFireHeld = false;
  let prevAdsHeld = false;
  let rawAdsHeld = false;
  let sharedLensGlassMat = null;
  let dryClickLocked = false;
  let currentRigWeaponId = '';

  // Custom 3D weapon viewmodel rig
  let fpWeaponRig = null;
  let origPac9Children = null;
  let pac9HandGroups = [];
  let pac9HoloReticle = null;
  let customHoloReticle = null;
  let customHoloMat = null;
  const RETICLE_STYLE_INDEX = {
    holo_eotech: 0,
    kobra_chevron: 1,
    reflex_dot: 2,
    tritium_3dot: 3,
    shotgun_circle: 4
  };

  function buildCustom3dHoloReticle() {
    if (customHoloReticle || !pac9HoloReticle || !THREE) return;
    customHoloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uStyle: { value: 0 },
        uColor: { value: new THREE.Color(0x22ff66) },
        uBright: { value: 4.5 },
        uOpacity: { value: 1.0 }
      },
      vertexShader: `
        varying vec3 vView, vFwd, vRight, vUp;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = mv.xyz;
          vFwd = (modelViewMatrix * vec4(0.0, 0.0, -1.0, 0.0)).xyz;
          vRight = (modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
          vUp = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vView, vFwd, vRight, vUp;
        uniform float uStyle;
        uniform vec3 uColor;
        uniform float uBright;
        uniform float uOpacity;
        void main() {
          vec3 d = normalize(vView);
          vec3 fw = normalize(vFwd);
          float k = max(dot(d, fw), 1e-3);
          vec2 a = vec2(dot(d, normalize(vRight)), dot(d, normalize(vUp))) / k;
          float r = length(a);
          float px = max(fwidth(r), 1e-4);
          float ret = 0.0;

          if (uStyle < 0.5) {
            // 0: EOTech Holo (crisp ring + 4 ticks + micro center dot)
            float dotI = 1.0 - smoothstep(0.0010, 0.0010 + px, r);
            float ring = 1.0 - smoothstep(0.00045, 0.00045 + px, abs(r - 0.0130));
            float tick = (1.0 - smoothstep(0.0, 0.0005 + px, min(abs(a.x), abs(a.y))))
              * step(0.0130, r) * (1.0 - smoothstep(0.0172, 0.0182, r));
            ret = clamp(dotI + ring * 0.85 + tick * 0.85, 0.0, 1.0);
          } else if (uStyle < 1.5) {
            // 1: Russian Kobra T-Chevron (^ + horizontal side bars + bottom post)
            float chevY = abs(a.y + abs(a.x) * 1.15);
            float chev = (1.0 - smoothstep(0.00055, 0.00055 + px, chevY)) * step(abs(a.x), 0.0075);
            float hBar = (1.0 - smoothstep(0.00045, 0.00045 + px, abs(a.y)))
              * step(0.0095, abs(a.x)) * (1.0 - smoothstep(0.0175, 0.0185, abs(a.x)));
            float vPost = (1.0 - smoothstep(0.00045, 0.00045 + px, abs(a.x)))
              * step(a.y, -0.0095) * (1.0 - smoothstep(-0.0185, -0.0175, -a.y));
            ret = clamp(chev + hBar * 0.8 + vPost * 0.75, 0.0, 1.0);
          } else if (uStyle < 2.5) {
            // 2: CQB Reflex Micro-Dot + Open Brackets [ . ]
            float dotI = 1.0 - smoothstep(0.0014, 0.0014 + px, r);
            float bSide = (1.0 - smoothstep(0.0005, 0.0005 + px, abs(abs(a.x) - 0.0135)))
              * (1.0 - smoothstep(0.0080, 0.0088, abs(a.y)));
            float bCap = (1.0 - smoothstep(0.0005, 0.0005 + px, abs(abs(a.y) - 0.0082)))
              * step(0.0102, abs(a.x)) * (1.0 - smoothstep(0.0135, 0.0142, abs(a.x)));
            ret = clamp(dotI + (bSide + bCap) * 0.72, 0.0, 1.0);
          } else if (uStyle < 3.5) {
            // 3: Glowing Tritium 3-Dot Pistol Sight ( .  o  . )
            float cDot = 1.0 - smoothstep(0.0018, 0.0018 + px, r);
            float lDot = 1.0 - smoothstep(0.0013, 0.0013 + px, length(a - vec2(-0.0115, -0.0012)));
            float rDot = 1.0 - smoothstep(0.0013, 0.0013 + px, length(a - vec2( 0.0115, -0.0012)));
            ret = clamp(cDot + (lDot + rDot) * 0.8, 0.0, 1.0);
          } else {
            // 4: Wide Shotgun Ghost-Ring Spread Circle
            float dotI = 1.0 - smoothstep(0.0013, 0.0013 + px, r);
            float ring = 1.0 - smoothstep(0.0006, 0.0006 + px, abs(r - 0.0255));
            float tick = (1.0 - smoothstep(0.0, 0.00055 + px, min(abs(a.x), abs(a.y))))
              * step(0.0255, r) * (1.0 - smoothstep(0.0315, 0.0325, r));
            ret = clamp(dotI * 0.9 + ring * 0.85 + tick * 0.85, 0.0, 1.0);
          }

          ret += 0.04 * exp(-r * r / 0.00003);
          if (ret < 0.01) discard;
          gl_FragColor = vec4(uColor * ret * uBright, clamp(ret * uOpacity, 0.0, 1.0));
        }`
    });
    customHoloReticle = new THREE.Mesh(pac9HoloReticle.geometry, customHoloMat);
    customHoloReticle.name = 'slmp_custom_3d_holo';
    customHoloReticle.frustumCulled = false;
    customHoloReticle.renderOrder = 20;
    customHoloReticle.layers.set(1);
    customHoloReticle.visible = false;
    G.weapon.root.add(customHoloReticle);
  }
  const fpWeaponModels = {};
  const fpWeaponLoading = new Set();
  // PAC-9-grade damped harmonic spring recoil (silky kick & settle instead of harsh linear snap)
  const fpSpringZ = { x: 0, v: 0, k: 240, c: 26 };
  const fpSpringPitch = { x: 0, v: 0, k: 210, c: 24 };
  const fpSpringRoll = { x: 0, v: 0, k: 170, c: 19 };
  function stepSpring(s, dt) {
    const steps = dt > 0.012 ? Math.ceil(dt / 0.008) : 1;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      s.v += (-s.x * s.k - s.v * s.c) * h;
      s.x += s.v * h;
    }
    return s.x;
  }
  let fpMuzzleFlash = null;
  let fpMuzzleTimer = 0;
  let gltfLoaderPromise = null;
  const ONE_HAND_WEAPONS = new Set(['usp', 'g34', 'deagle', 'p250', 'fiveseven', 'revolver', 'mac10', 'knife', 'axe', 'katana', 'chicken', 'he_hand', 'flash_hand']);
  let pac9RightHandBasePos = null;
  let pac9RightHandBaseQuat = null;
  let _handSwingQuat = null;
  let _handSwingEuler = null;
  let meleeSwingT = 0;
  let meleeSwingDur = 0.44;
  let meleeSwingHeavy = false;
  let meleeComboAlt = 0;
  let meleeHitDone = false;
  let meleeHitStopT = 0;
  let meleeSlashArc = null;
  let meleeSlashArcMat = null;
  let grenadeThrowDipT = 0;

  function isPac9HandGroup(ch) {
    if (!ch || !ch.isGroup) return false;
    let hasGunPart = false;
    let meshCount = 0;
    ch.traverse((o) => {
      if (o.isMesh) {
        meshCount++;
        const mn = (o.material && o.material.name) || '';
        if (/pac9_|brass/i.test(mn)) hasGunPart = true;
      }
    });
    return meshCount > 0 && !hasGunPart;
  }

  // Object-space triplanar AAA PBR micro-detail shader (matches native PAC-9 quality even without UVs)
  function applyAaaWeaponPbr(mat, kind) {
    if (!mat || mat.userData.__aaaPbrApplied) return mat;
    mat.userData.__aaaPbrApplied = true;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWpnKind = { value: kind };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWpnObjP;\nvarying vec3 vWpnObjN;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWpnObjP = position;\nvWpnObjN = normalize(normal);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uWpnKind;
varying vec3 vWpnObjP;
varying vec3 vWpnObjN;
float wpnHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float wpnNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(wpnHash(i + vec3(0,0,0)), wpnHash(i + vec3(1,0,0)), f.x),
        mix(wpnHash(i + vec3(0,1,0)), wpnHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(wpnHash(i + vec3(0,0,1)), wpnHash(i + vec3(1,0,1)), f.x),
        mix(wpnHash(i + vec3(0,1,1)), wpnHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 wp = vWpnObjP;
  if (uWpnKind < 0.5) {
    // Kind 0: Brushed CNC gunmetal / steel / chrome / bronze
    float brush = wpnNoise(vec3(wp.x * 190.0, wp.y * 190.0, wp.z * 26.0));
    float micro = wpnNoise(wp * 140.0);
    float edge = 1.0 - abs(vWpnObjN.y);
    diffuseColor.rgb *= (0.88 + 0.20 * brush + 0.06 * micro + 0.06 * edge);
  } else if (uWpnKind < 1.5) {
    // Kind 1: Bead-blasted tactical matte polymer / olive / tan
    float grain = wpnNoise(wp * 220.0);
    float macro = wpnNoise(wp * 32.0);
    diffuseColor.rgb *= (0.86 + 0.18 * grain + 0.08 * macro);
  } else if (uWpnKind < 2.5) {
    // Kind 2: Diamond stippled rubber grip
    float st = sin(wp.z * 320.0 + wp.y * 320.0) * sin(wp.z * 320.0 - wp.y * 320.0);
    float gr = wpnNoise(wp * 260.0);
    diffuseColor.rgb *= (0.82 + 0.16 * smoothstep(-0.2, 0.5, st) + 0.08 * gr);
  } else {
    // Kind 3: Laminated walnut wood grain (AK-47 / M3)
    float w1 = wpnNoise(vec3(wp.x * 24.0, wp.y * 24.0, wp.z * 6.0));
    float w2 = wpnNoise(vec3(wp.x * 95.0, wp.y * 95.0, wp.z * 18.0));
    float ring = 0.5 + 0.5 * sin((wp.y * 55.0 + wp.x * 35.0) + w1 * 6.5);
    float pore = smoothstep(0.35, 0.85, w2);
    diffuseColor.rgb *= mix(0.60, 1.24, ring * 0.72 + pore * 0.28);
  }
}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  vec3 wp = vWpnObjP;
  if (uWpnKind < 0.5) {
    float brush = wpnNoise(vec3(wp.x * 190.0, wp.y * 190.0, wp.z * 26.0));
    roughnessFactor = clamp(roughnessFactor + (brush - 0.5) * 0.20, 0.12, 0.78);
  } else if (uWpnKind < 1.5) {
    float grain = wpnNoise(wp * 220.0);
    roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.16, 0.35, 0.92);
  } else if (uWpnKind < 2.5) {
    float st = sin(wp.z * 320.0 + wp.y * 320.0) * sin(wp.z * 320.0 - wp.y * 320.0);
    roughnessFactor = clamp(roughnessFactor + (0.5 - st) * 0.18, 0.55, 0.96);
  } else {
    float w1 = wpnNoise(vec3(wp.x * 24.0, wp.y * 24.0, wp.z * 6.0));
    roughnessFactor = clamp(roughnessFactor + (w1 - 0.5) * 0.22, 0.28, 0.72);
  }
}`);
    };
    mat.customProgramCacheKey = () => `slmp-wpn-pbr-${kind}`;
    mat.needsUpdate = true;
    return mat;
  }

  function enhanceWeaponMeshMaterials(obj) {
    const mName = obj.name || '';
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const upgraded = rawMats.map((m) => {
      if (!m) return m;
      const mn = m.name || '';
      if (/lens|glass|dot_g|rmr_g/i.test(mName) || /lens|glass/i.test(mn)) {
        const isEmerald = /emerald|green/i.test(mn);
        return new THREE.MeshStandardMaterial({
          color: isEmerald ? 0x34d399 : 0x60a5fa,
          emissive: isEmerald ? 0x064e3b : 0x0c2d5e,
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          roughness: 0.05,
          metalness: 0.25,
          envMapIntensity: 1.8,
          side: THREE.DoubleSide
        });
      }
      if (/glowgreen/i.test(mn)) {
        m.emissive = new THREE.Color(0x22ff66);
        m.emissiveIntensity = 3.2;
        m.roughness = 0.15;
        m.metalness = 0.0;
        return m;
      }
      if (/glowred/i.test(mn)) {
        m.emissive = new THREE.Color(0xff2820);
        m.emissiveIntensity = 3.2;
        m.roughness = 0.15;
        m.metalness = 0.0;
        return m;
      }
      if (/walnut|wood/i.test(mn)) {
        m.roughness = 0.42;
        m.metalness = 0.04;
        m.envMapIntensity = 1.15;
        return applyAaaWeaponPbr(m, 3);
      }
      if (/griprubber|rubber|grip/i.test(mn)) {
        m.roughness = 0.78;
        m.metalness = 0.04;
        m.envMapIntensity = 0.95;
        return applyAaaWeaponPbr(m, 2);
      }
      if (/steel|gunmetal|chrome|bronze|brass|metal/i.test(mn) || (m.metalness !== undefined && m.metalness >= 0.5)) {
        m.metalness = Math.min(0.95, Math.max(0.72, m.metalness || 0.82));
        m.roughness = Math.max(0.16, Math.min(0.46, m.roughness || 0.32));
        m.envMapIntensity = 1.65;
        return applyAaaWeaponPbr(m, 0);
      }
      if (/smokedmag|ambermag/i.test(mn)) {
        m.transparent = true;
        m.opacity = 0.76;
        m.roughness = 0.22;
        m.metalness = 0.12;
        m.envMapIntensity = 1.35;
        return m;
      }
      // Matte polymer, OliveDrab, PolymerTan, StormGrey, MatteBlack, ShellRed
      m.roughness = Math.max(0.42, Math.min(0.76, m.roughness || 0.56));
      m.metalness = Math.min(0.25, m.metalness || 0.08);
      m.envMapIntensity = 1.1;
      return applyAaaWeaponPbr(m, 1);
    });
    obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
  }

  // Hitmarker & FPS/Quality state
  let hitmarkerTimer = 0;
  let qualityMode = 'med'; // 'high' | 'med' | 'fast'
  try {
    const savedQ = localStorage.getItem(QUALITY_KEY);
    if (savedQ === 'high' || savedQ === 'med' || savedQ === 'fast') qualityMode = savedQ;
  } catch { /* ignore */ }
  let fpsFrames = 0;
  let fpsLastCheck = performance.now();
  let currentFps = 0;

  // Dirty-flag caches
  let lastHudSig = '';
  let lastEconSig = '';
  let lastChGap = -1;
  let sharedPuffGeo = null;
  let applyingQuality = false;

  function setLayer1(obj) {
    obj.traverse((c) => {
      c.layers.set(1);
    });
    return obj;
  }

  function getMyPlayer() {
    if (mpActive && currentRoom && myPlayerId) {
      return currentRoom.players.find((p) => p.id === myPlayerId) || null;
    }
    return soloLoadout;
  }

  let pac9SavedAmmo = null;
  let localHeldGrenade = null;
  let grenadeCharging = false;
  let grenadeChargeT = 0;

  function getActiveWeaponId() {
    const me = getMyPlayer();
    if (localHeldGrenade) {
      if (localHeldGrenade === 'he_hand' && (!me || (me.heCount || 0) <= 0)) {
        localHeldGrenade = null;
      } else if (localHeldGrenade === 'flash_hand' && (!me || (me.flashCount || 0) <= 0)) {
        localHeldGrenade = null;
      } else {
        return localHeldGrenade;
      }
    }
    return (me && (me.activeWeapon || me.secondaryWeapon || me.meleeWeapon)) || 'usp';
  }

  function getActiveWeaponDef() {
    return WEAPONS[getActiveWeaponId()] || WEAPONS.pac9;
  }

  function getWeaponMoveMul(w) {
    if (!w) return 1.0;
    if (w.melee || w.grenadeType) return 1.12;
    if (w.slot === 'secondary') return 1.05;
    if (w.id === 'awp' || w.id === 'm249') return 0.92;
    if (w.id === 'mp5' || w.id === 'mac10' || w.id === 'p90' || w.id === 'honey_badger') return 1.03;
    return 1.0;
  }

  function setMacTrackpadMode(enabled) {
    macTrackpadMode = Boolean(enabled);
    try { localStorage.setItem(MAC_MODE_KEY, macTrackpadMode ? '1' : '0'); } catch { /* ignore */ }
    tpSmoothDx = 0;
    tpSmoothDy = 0;
    if (macModeEl) {
      macModeEl.textContent = macTrackpadMode ? '💻 MAC TRACKPAD: BẬT [M]' : '🖱️ CHUỘT RỜI [M]';
      macModeEl.classList.toggle('active', macTrackpadMode);
    }
    updateEconAndArsenal(true);
    updateHudBar(true);
    if (G && G.hud && G.hud.message) {
      G.hud.message(
        macTrackpadMode
          ? '💻 MacBook Mode BẬT: Lướt Trackpad ngắm • [F / ⌥Option] Bắn • [Q/E] Bật/Tắt Ngắm • Tự chạy nhanh (giữ Shift đi êm)'
          : '🖱️ Chế độ Chuột Rời: Chuột trái bắn • Chuột phải/Q ngắm • Shift chạy nhanh',
        2.8
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Lazy On-Demand GLTF Weapon Loader (510 KB total, zero Draco CDN lag!)
  // ---------------------------------------------------------------------------
  async function ensureGltfLoader() {
    if (!gltfLoaderPromise) {
      gltfLoaderPromise = (async () => {
        if (!window.__SaltlineGLTF) {
          await loadScript('/saltline/saltline-gltf.js?v=7');
        }
        return new window.__SaltlineGLTF.GLTFLoader();
      })();
    }
    return gltfLoaderPromise;
  }

  function buildWeaponFallbackMesh(id) {
    const g = new THREE.Group();
    const isPistol = id === 'usp' || id === 'g34' || id === 'deagle';
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.05, isPistol ? 0.24 : 0.56),
      new THREE.MeshStandardMaterial({ color: 0x28303c, roughness: 0.45, metalness: 0.7 })
    );
    body.position.set(0.02, -0.02, -0.22);
    g.add(body);
    return setLayer1(g);
  }

  function buildProceduralMeleeModel(id) {
    const holder = new THREE.Group();
    const steel = applyAaaWeaponPbr(new THREE.MeshStandardMaterial({ color: 0xdbe2ea, metalness: 0.92, roughness: 0.22, envMapIntensity: 1.7 }), 0);
    const darkSteel = applyAaaWeaponPbr(new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.85, roughness: 0.35, envMapIntensity: 1.5 }), 0);
    const grip = applyAaaWeaponPbr(new THREE.MeshStandardMaterial({ color: 0x181a1f, metalness: 0.08, roughness: 0.78, envMapIntensity: 0.9 }), 2);
    const wood = applyAaaWeaponPbr(new THREE.MeshStandardMaterial({ color: 0x6b3a1c, metalness: 0.05, roughness: 0.45, envMapIntensity: 1.15 }), 3);
    const gold = applyAaaWeaponPbr(new THREE.MeshStandardMaterial({ color: 0xdca83c, metalness: 0.9, roughness: 0.25, envMapIntensity: 1.7 }), 0);

    if (id === 'knife') {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.13, 10), grip);
      handle.position.set(0, -0.02, 0.04);
      handle.rotation.x = 0.22;
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.055, 0.018), darkSteel);
      guard.position.set(0, 0.035, -0.01);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.032, 0.21), steel);
      blade.position.set(0, 0.048, -0.115);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.055, 4), steel);
      tip.scale.set(0.28, 1, 1);
      tip.rotation.x = -Math.PI / 2;
      tip.position.set(0, 0.048, -0.245);
      holder.add(handle, guard, blade, tip);
      holder.position.set(0.03, 0.01, -0.14);
    } else if (id === 'axe') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.019, 0.42, 10), wood);
      shaft.position.set(0, 0.04, -0.04);
      shaft.rotation.x = -0.35;
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0195, 0.021, 0.14, 10), grip);
      wrap.position.set(0, -0.07, 0.01);
      wrap.rotation.x = -0.35;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.04, 10), gold);
      collar.position.set(0, 0.17, -0.095);
      collar.rotation.x = -0.35;
      const headCore = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.075, 0.09), darkSteel);
      headCore.position.set(0, 0.22, -0.12);
      const edge = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.010, 14, 1, false, -0.8, 1.6), steel);
      edge.rotation.z = Math.PI / 2;
      edge.position.set(0, 0.22, -0.155);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.06, 6), darkSteel);
      spike.rotation.x = Math.PI / 2;
      spike.position.set(0, 0.22, -0.05);
      holder.add(shaft, wrap, collar, headCore, edge, spike);
      holder.position.set(0.04, -0.06, -0.14);
    } else if (id === 'katana') {
      const tsuka = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.015, 0.20, 10), grip);
      tsuka.position.set(0, -0.04, 0.05);
      tsuka.rotation.x = 0.25;
      const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.008, 16), gold);
      tsuba.rotation.x = Math.PI / 2 + 0.25;
      tsuba.position.set(0, 0.045, -0.015);
      const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.03), gold);
      habaki.position.set(0, 0.055, -0.038);
      const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.024, 0.34), steel);
      blade1.position.set(0, 0.085, -0.21);
      blade1.rotation.x = 0.14;
      const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.28), steel);
      blade2.position.set(0, 0.145, -0.50);
      blade2.rotation.x = 0.22;
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.006, 0.60), darkSteel);
      spine.position.set(0, 0.125, -0.34);
      spine.rotation.x = 0.18;
      holder.add(tsuka, tsuba, habaki, blade1, blade2, spine);
      holder.position.set(0.05, -0.04, -0.12);
    } else {
      const yellow = applyAaaWeaponPbr(new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.02, roughness: 0.42, envMapIntensity: 1.0 }), 1);
      const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 });
      const orange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 });
      const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
      const black = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1 });

      const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.15, 8), yellow);
      legL.position.set(-0.012, -0.05, 0.02);
      const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.15, 8), yellow);
      legR.position.set(0.012, -0.05, 0.02);
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), yellow);
      body.scale.set(0.88, 1.35, 0.92);
      body.position.set(0, 0.065, -0.02);
      body.rotation.x = -0.35;
      const wingL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), yellow);
      wingL.scale.set(0.45, 1.4, 0.8);
      wingL.position.set(-0.048, 0.065, -0.02);
      const wingR = wingL.clone();
      wingR.position.x = 0.048;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.16, 10), yellow);
      neck.position.set(0, 0.18, -0.075);
      neck.rotation.x = -0.35;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), yellow);
      head.position.set(0, 0.265, -0.11);
      const comb = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.042), redMat);
      comb.position.set(0, 0.302, -0.105);
      const beakTop = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.048, 6), orange);
      beakTop.rotation.x = -Math.PI / 2 - 0.25;
      beakTop.position.set(0, 0.268, -0.155);
      const beakBot = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.042, 6), orange);
      beakBot.rotation.x = -Math.PI / 2 + 0.35;
      beakBot.position.set(0, 0.246, -0.15);
      const wattle = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), redMat);
      wattle.position.set(0, 0.232, -0.13);
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.010, 8, 8), white);
      eyeL.position.set(-0.024, 0.278, -0.132);
      const eyeR = eyeL.clone(); eyeR.position.x = 0.024;
      const pupL = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 6, 6), black);
      pupL.position.set(-0.026, 0.278, -0.140);
      const pupR = pupL.clone(); pupR.position.x = 0.026;

      holder.add(legL, legR, body, wingL, wingR, neck, head, comb, beakTop, beakBot, wattle, eyeL, eyeR, pupL, pupR);
      holder.position.set(0.04, -0.05, -0.14);
    }

    holder.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    setLayer1(holder);
    return holder;
  }

  function ensureWeaponModelLoaded(id) {
    if (!fpWeaponRig || !id || id === 'pac9') return;
    const cfg = WEAPON_GLB_FILES[id];
    if (!cfg) return;
    if (fpWeaponModels[id] && fpWeaponModels[id].userData.isGlb) return;
    if (fpWeaponLoading.has(id)) return;
    fpWeaponLoading.add(id);

    if (!fpWeaponModels[id]) {
      const fb = buildWeaponFallbackMesh(id);
      fb.visible = false;
      fpWeaponRig.add(fb);
      fpWeaponModels[id] = fb;
    }

    ensureGltfLoader()
      .then((loader) => {
        loader.load(
          cfg.url,
          (gltf) => {
            const holder = new THREE.Group();
            holder.userData.isGlb = true;
            const model = gltf.scene;
            model.updateMatrixWorld(true);

            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const scale = cfg.targetLen / maxDim;
            model.scale.setScalar(scale);
            // Local Y=0 in Blender export IS the exact sight/optic centerline!
            // Shift to mi.sightY (0.069) (or melee offsetX/Y/Z) so every weapon aligns cleanly.
            model.position.set(
              cfg.offsetX || 0,
              cfg.offsetY !== undefined ? cfg.offsetY : 0.069,
              cfg.offsetZ || -0.10
            );
            if (cfg.rotX || cfg.rotY || cfg.rotZ) {
              model.rotation.set(cfg.rotX || 0, cfg.rotY || 0, cfg.rotZ || 0);
            }
            model.updateMatrixWorld(true);

            model.traverse((obj) => {
              if (obj.isMesh) {
                obj.frustumCulled = false;
                obj.castShadow = false;
                obj.receiveShadow = true;
                enhanceWeaponMeshMaterials(obj);
              }
            });

            holder.add(model);
            setLayer1(holder);

            const old = fpWeaponModels[id];
            const wasVis = old ? old.visible : false;
            if (old) fpWeaponRig.remove(old);
            holder.visible = wasVis || id === getActiveWeaponId();
            fpWeaponRig.add(holder);
            fpWeaponModels[id] = holder;
            currentRigWeaponId = '';
            syncActiveWeaponViewmodel(true);
          },
          undefined,
          (err) => console.warn('[Saltline] Weapon GLB load failed:', id, err)
        );
      })
      .finally(() => fpWeaponLoading.delete(id));
  }

  function buildWeaponRigContainer() {
    if (fpWeaponRig || !G || !G.weapon || !G.weapon.root) return;
    origPac9Children = G.weapon.root.children.slice();
    pac9HandGroups = origPac9Children.filter(isPac9HandGroup);
    if (pac9HandGroups[0]) {
      pac9RightHandBasePos = pac9HandGroups[0].position.clone();
      pac9RightHandBaseQuat = pac9HandGroups[0].quaternion.clone();
      _handSwingQuat = new THREE.Quaternion();
      _handSwingEuler = new THREE.Euler();
    }
    pac9HoloReticle = origPac9Children.find((ch) => ch && ch.isMesh && ch.material && ch.material.isShaderMaterial) || null;
    buildCustom3dHoloReticle();

    fpWeaponRig = new THREE.Group();
    fpWeaponRig.name = 'blender_weapon_rig';

    // Multi-fin star muzzle flash
    fpMuzzleFlash = new THREE.Group();
    const fMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.94, depthWrite: false });
    const fCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), fMat);
    const fWing1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.025), fMat);
    const fWing2 = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.22, 0.025), fMat);
    fpMuzzleFlash.add(fCore, fWing1, fWing2);
    fpMuzzleFlash.visible = false;
    fpWeaponRig.add(fpMuzzleFlash);

    setLayer1(fpWeaponRig);
    fpWeaponRig.visible = false;
    G.weapon.root.add(fpWeaponRig);

    // 3D Glowing Crescent Slash Arc VFX (attached to camera view layer 1)
    const arcGeo = new THREE.RingGeometry(0.16, 0.25, 24, 1, -Math.PI * 0.42, Math.PI * 0.84);
    meleeSlashArcMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    meleeSlashArc = new THREE.Mesh(arcGeo, meleeSlashArcMat);
    meleeSlashArc.position.set(0, -0.02, -0.44);
    meleeSlashArc.frustumCulled = false;
    meleeSlashArc.layers.set(1);
    meleeSlashArc.visible = false;
    G.camera.add(meleeSlashArc);
  }

  function mirrorAmmoToNativeHud(wId) {
    if (!G || !G.weapon) return;
    if (wId === 'pac9') {
      if (pac9SavedAmmo) {
        G.weapon.ammo = pac9SavedAmmo.ammo;
        G.weapon.magSize = pac9SavedAmmo.magSize;
        G.weapon.reserve = pac9SavedAmmo.reserve;
        pac9SavedAmmo = null;
      }
      return;
    }
    const w = WEAPONS[wId];
    if (!w || w.melee || w.grenadeType) return;
    const st = weaponAmmo[wId];
    if (!st) return;
    if (!pac9SavedAmmo) {
      pac9SavedAmmo = {
        ammo: G.weapon.ammo ?? 30,
        magSize: G.weapon.magSize ?? 30,
        reserve: G.weapon.reserve ?? 150
      };
    }
    G.weapon.ammo = st.ammo;
    G.weapon.magSize = w.magSize;
    G.weapon.reserve = st.reserve;
  }

  function syncActiveWeaponViewmodel(force = false) {
    if (!G || !G.weapon || !G.weapon.root) return;
    if (!fpWeaponRig) buildWeaponRigContainer();

    const wId = getActiveWeaponId();
    const wDef = WEAPONS[wId] || WEAPONS.pac9;
    const useNativePac9 = wId === 'pac9';
    const alive = Boolean(G.player && G.player.alive);
    const hideForAds = Boolean(wDef.hideModelInAds && G.player && ((G.player.ads || 0) > 0.24 || qAdsToggle) && !buyMenuOpen);

    // Toggle Saltline's native fire blocker cleanly:
    // PAC-9 uses native shooter; all Blender weapons use our custom ballistics controller!
    if (G.weapon.debug) {
      G.weapon.debug.noFire = !useNativePac9;
    }

    const sig = `${wId}|${alive ? 1 : 0}|${awpScoped ? 1 : 0}|${hideForAds ? 1 : 0}`;
    if (!force && currentRigWeaponId === sig) {
      return;
    }
    currentRigWeaponId = sig;

    if (useNativePac9) {
      mirrorAmmoToNativeHud('pac9');
    } else {
      ensureWeaponModelLoaded(wId);
      mirrorAmmoToNativeHud(wId);
      if (fpMuzzleFlash) fpMuzzleFlash.position.set(0.02, 0.005, wDef.muzzleZ || -0.52);
    }

    if (origPac9Children) {
      const showHands = !awpScoped && !hideForAds && alive;
      const isOneHand = ONE_HAND_WEAPONS.has(wId);
      const adsNow = Boolean(G.player && (G.player.ads || 0) > 0.25);
      const styleIdx = RETICLE_STYLE_INDEX[wDef.opticType];
      const useCustom3dHolo = !useNativePac9 && showHands && adsNow && styleIdx !== undefined;
      for (const ch of origPac9Children) {
        if (useNativePac9) {
          ch.visible = !awpScoped;
        } else if (ch === pac9HoloReticle) {
          ch.visible = false;
        } else {
          const handIdx = pac9HandGroups.indexOf(ch);
          if (handIdx === 0) {
            ch.visible = showHands;
          } else if (handIdx === 1) {
            ch.visible = showHands && !isOneHand;
          } else {
            ch.visible = false;
          }
        }
      }
      if (customHoloReticle && customHoloMat) {
        customHoloReticle.visible = useCustom3dHolo;
        if (useCustom3dHolo) {
          customHoloMat.uniforms.uStyle.value = styleIdx;
          customHoloMat.uniforms.uColor.value.set(wDef.opticColor || '#22ff66');
        }
      }
    }
    if (fpWeaponRig) {
      fpWeaponRig.visible = !useNativePac9 && !awpScoped && !hideForAds && alive;
      for (const [id, mesh] of Object.entries(fpWeaponModels)) {
        mesh.visible = id === wId;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Weapon-Specific Synthesized Audio (Zero-GC Shared Noise Buffers!)
  // ---------------------------------------------------------------------------
  let audioCtx = null;
  let sharedNoiseBuf = null;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      const len = Math.floor(audioCtx.sampleRate * 0.45);
      sharedNoiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = sharedNoiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playWeaponShotSound(soundClass, pos) {
    const ctx = ensureAudio();
    if (!ctx || !sharedNoiseBuf) return;
    const now = ctx.currentTime;

    let outNode = ctx.destination;
    if (pos && G && G.camera && ctx.createPanner) {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 4;
      panner.maxDistance = 85;
      panner.rolloffFactor = 1.3;
      const L = ctx.listener;
      if (L && L.positionX) {
        const cp = G.camera.position;
        const fwd = G.player.forward;
        L.positionX.setValueAtTime(cp.x, now);
        L.positionY.setValueAtTime(cp.y, now);
        L.positionZ.setValueAtTime(cp.z, now);
        L.forwardX.setValueAtTime(fwd.x, now);
        L.forwardY.setValueAtTime(fwd.y, now);
        L.forwardZ.setValueAtTime(fwd.z, now);
      }
      if (panner.positionX) {
        panner.positionX.setValueAtTime(pos.x, now);
        panner.positionY.setValueAtTime(pos.y, now);
        panner.positionZ.setValueAtTime(pos.z, now);
      }
      panner.connect(ctx.destination);
      outNode = panner;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = sharedNoiseBuf;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    let dur = 0.16;
    let vol = 0.36;
    if (soundClass === 'silenced') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1650, now);
      filter.Q.value = 1.4;
      dur = 0.085;
      vol = 0.22;
    } else if (soundClass === 'sniper') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.42);
      dur = 0.44;
      vol = 0.56;
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(130, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.32);
      sg.gain.setValueAtTime(0.45, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      sub.connect(sg).connect(outNode);
      sub.start(now);
      sub.stop(now + 0.36);
    } else if (soundClass === 'shotgun') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(190, now + 0.28);
      dur = 0.30;
      vol = 0.5;
    } else if (soundClass === 'ak') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(920, now);
      filter.Q.value = 0.7;
      dur = 0.17;
      vol = 0.44;
    } else if (soundClass === 'deagle') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(860, now);
      filter.Q.value = 0.65;
      dur = 0.26;
      vol = 0.48;
    } else if (soundClass === 'smg') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1350, now);
      filter.Q.value = 1.0;
      dur = 0.095;
      vol = 0.26;
    } else if (soundClass === 'lmg') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(760, now);
      filter.Q.value = 0.55;
      dur = 0.16;
      vol = 0.42;
      const thump = ctx.createOscillator();
      const tg = ctx.createGain();
      thump.type = 'sawtooth';
      thump.frequency.setValueAtTime(115, now);
      thump.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      tg.gain.setValueAtTime(0.18, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      thump.connect(tg).connect(outNode);
      thump.start(now);
      thump.stop(now + 0.11);
    } else {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1250, now);
      filter.Q.value = 0.85;
      dur = 0.12;
      vol = 0.32;
    }

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter).connect(gain).connect(outNode);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  function playMechanicalClick(freq = 1200, dur = 0.04, vol = 0.16) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.4, now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  function playDeathThump() {
    const ctx = ensureAudio();
    if (!ctx || !sharedNoiseBuf) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.55);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.64);

    const n = ctx.createBufferSource();
    n.buffer = sharedNoiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, now);
    f.frequency.exponentialRampToValueAtTime(95, now + 0.45);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    n.connect(f).connect(ng).connect(ctx.destination);
    n.start(now);
    n.stop(now + 0.5);
  }

  function playKillConfirmChime(headshot = false) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = headshot ? [880, 1320, 1760] : [660, 990];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.21);
    });
  }

  function playHitmarker(headshot = false) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1950 : 1400, now);
    if (headshot) osc.frequency.setValueAtTime(2600, now + 0.03);
    g.gain.setValueAtTime(headshot ? 0.22 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.14 : 0.055));
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  // ---------------------------------------------------------------------------
  // 4. Graphics Quality Preset & Live FPS Monitor
  // ---------------------------------------------------------------------------
  function applyQualityMode(mode) {
    qualityMode = mode === 'high' || mode === 'fast' ? mode : 'med';
    try { localStorage.setItem(QUALITY_KEY, qualityMode); } catch { /* ignore */ }
    if (!G || !G.renderer) return;

    const isCustomMap = Boolean(window.__SaltlineMaps && window.__SaltlineMaps.isActive());
    const preset = qualityMode === 'fast'
      ? { name: 'low', scale: 0.72, msaa: 0, shadow: 512, tex: 512, volSteps: 0, ao: false, planar: 0, bloom: false, motionBlur: false, rain: 0 }
      : qualityMode === 'high'
        ? { name: 'medium', scale: 0.96, msaa: 2, shadow: 2048, tex: 1024, volSteps: 8, ao: true, planar: isCustomMap ? 0 : 0.5, bloom: true, motionBlur: false, rain: isCustomMap ? 0 : 0.75 }
        : { name: 'low', scale: 0.85, msaa: 0, shadow: 1024, tex: 1024, volSteps: 0, ao: false, planar: 0, bloom: true, motionBlur: false, rain: isCustomMap ? 0 : 0.2 };

    // On baked-lightmap cs_italy, skip real-time shadow map pass completely for a huge GPU boost!
    const shadowsOn = !isCustomMap && qualityMode !== 'fast';
    G.renderer.shadowMap.enabled = shadowsOn;
    const dpr = window.devicePixelRatio || 1;
    const maxDpr = qualityMode === 'fast' ? 1.0 : (qualityMode === 'high' ? 1.5 : 1.25);
    G.renderer.setPixelRatio(Math.min(dpr, maxDpr));
    if (G.render && G.render.sun) {
      G.render.sun.castShadow = shadowsOn;
    }

    if (G.render && typeof G.render.setQuality === 'function' && !applyingQuality) {
      applyingQuality = true;
      try {
        G.render.setQuality(preset);
      } catch (err) {
        console.warn('[Saltline] setQuality fallback:', err);
      } finally {
        applyingQuality = false;
      }
    } else {
      const dpr = window.devicePixelRatio || 1;
      G.renderer.setPixelRatio(Math.min(dpr, qualityMode === 'high' ? 1.5 : 1.0));
      G.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }

    if (G.ground && G.ground.planar) {
      G.ground.planar.enabled = preset.planar > 0;
    }
    if (G.ground && G.ground.rain && !isCustomMap) {
      G.ground.rain.visible = preset.rain > 0;
    }
    if (shadowsOn) G.renderer.shadowMap.needsUpdate = true;
    if (perfEl) {
      perfEl.textContent = `${currentFps || '--'} FPS • ${qualityMode.toUpperCase()} [G]`;
    }
  }

  function cycleQualityMode() {
    const next = qualityMode === 'med' ? 'fast' : qualityMode === 'fast' ? 'high' : 'med';
    applyQualityMode(next);
    if (G && G.hud && G.hud.message) {
      G.hud.message(`Đồ họa: ${next.toUpperCase()}`, 1.4);
    }
  }

  // ---------------------------------------------------------------------------
  // 5. True Custom Weapon Controller (RPM, Reload, Spray, Bolt/Pump, Hitmarkers)
  // ---------------------------------------------------------------------------
  function triggerReload() {
    const wId = getActiveWeaponId();
    if (wId === 'pac9') return;
    const w = WEAPONS[wId];
    const st = weaponAmmo[wId];
    if (!w || !st || customReloadT >= 0) return;
    if (st.ammo >= w.magSize || st.reserve <= 0) return;
    customReloadT = 0;
    awpZoomStage = 0;
    qAdsToggle = false;
    playMechanicalClick(420, 0.055, 0.14);
  }

  function finishReload(wId) {
    const w = WEAPONS[wId];
    const st = weaponAmmo[wId];
    if (!w || !st) return;
    const take = Math.min(w.magSize - st.ammo, st.reserve);
    st.ammo += take;
    st.reserve -= take;
    mirrorAmmoToNativeHud(wId);
    playMechanicalClick(860, 0.06, 0.18);
  }

  function showHitmarker(headshot) {
    if (!hmEl) return;
    hitmarkerTimer = headshot ? 0.24 : 0.14;
    hmEl.classList.remove('slmp-hidden');
    hmEl.classList.toggle('hs', Boolean(headshot));
    playHitmarker(headshot);
  }

  function getWorldMuzzlePos(w) {
    _scMuzzle.set(0.06, -0.04, w.muzzleZ || -0.52);
    if (G && G.camera) {
      _scMuzzle.applyQuaternion(G.camera.quaternion).add(G.camera.position);
    }
    return _scMuzzle;
  }

  function playMeleeSound(soundClass, heavy, hitSomething) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (soundClass === 'melee_chicken') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const baseF = heavy ? 520 : 660;
      osc.frequency.setValueAtTime(baseF, now);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.75, now + 0.08);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.62, now + (heavy ? 0.34 : 0.22));
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350, now);
      bp.Q.value = 3.2;
      g.gain.setValueAtTime(hitSomething ? 0.34 : 0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.36 : 0.24));
      osc.connect(bp).connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (heavy ? 0.38 : 0.26));
      return;
    }
    if (sharedNoiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = sharedNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const f0 = soundClass === 'melee_katana' ? 1900 : soundClass === 'melee_axe' ? 520 : 1200;
      bp.frequency.setValueAtTime(f0, now);
      bp.frequency.exponentialRampToValueAtTime(f0 * 0.35, now + (heavy ? 0.22 : 0.14));
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(heavy ? 0.32 : 0.20, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.24 : 0.16));
      n.connect(bp).connect(g).connect(ctx.destination);
      n.start(now);
      n.stop(now + 0.26);
    }
    if (hitSomething) {
      playMechanicalClick(soundClass === 'melee_axe' ? 280 : 540, 0.07, 0.26);
    }
  }

  function resolveMeleeHit(w, heavy) {
    if (!w || !G || !G.player || !G.camera) return;
    const range = heavy ? (w.heavyRange || 2.9) : (w.meleeRange || 2.5);
    const dmg = heavy ? (w.heavyDmg || 110) : (w.dmg || 55);
    _scOrigin.copy(G.player.eye || G.camera.position);

    let hitEnemy = false;
    let hitHead = false;
    let hitAny = false;
    const angles = [0, -0.10, 0.10, -0.05, 0.05];
    for (const ang of angles) {
      _scDir.copy(G.player.forward).normalize();
      if (ang !== 0) {
        _scSpread.set(Math.sin(ang), 0, 0).applyQuaternion(G.camera.quaternion);
        _scDir.add(_scSpread).normalize();
      }
      const res = originalPlayerShot ? originalPlayerShot(_scOrigin, _scDir, { damage: dmg, range }) : null;
      if (res && res.point) {
        hitAny = true;
        if (res.enemy) {
          hitEnemy = true;
          if (res.part === 'weak') hitHead = true;
          break;
        }
      }
    }

    if (hitEnemy) {
      showHitmarker(hitHead);
      meleeHitStopT = heavy ? 0.055 : 0.032; // Visceral hitstop freeze on impact!
    }
    if (G.player.addShake) G.player.addShake(hitEnemy ? (heavy ? 0.22 : 0.12) : (heavy ? 0.09 : 0.04));
    playMeleeSound(w.soundClass, heavy, hitAny || hitEnemy);
  }

  function performMeleeAttack(heavy = false) {
    const wId = getActiveWeaponId();
    const w = WEAPONS[wId];
    if (!w || !w.melee || !G || !G.player || !G.camera) return;
    const now = performance.now();
    const cd = heavy ? (w.heavyDelayMs || 820) : (w.fireDelayMs || 440);
    if (now - lastCustomShotAt < cd) return;
    lastCustomShotAt = now;

    meleeSwingHeavy = heavy;
    meleeSwingDur = heavy ? (w.id === 'axe' ? 0.66 : 0.58) : (w.id === 'axe' ? 0.46 : 0.38);
    meleeSwingT = meleeSwingDur;
    meleeHitDone = false;
    meleeComboAlt = heavy ? 0 : (1 - meleeComboAlt);

    // Subtle wind-up sound
    playMechanicalClick(w.soundClass === 'melee_chicken' ? 880 : 380, 0.03, 0.08);
  }

  function fireCustomWeapon() {
    const wId = getActiveWeaponId();
    const w = WEAPONS[wId];
    if (w && w.grenadeType) {
      throwGrenade(w.grenadeType, false);
      return;
    }
    if (w && w.melee) {
      performMeleeAttack(false);
      return;
    }
    const st = weaponAmmo[wId];
    if (!w || !st || !G || !G.player || !G.camera) return;

    const now = performance.now();
    const adsPre = G.player.ads > 0.35 || awpZoomStage > 0;
    // Authentic CS 1.6 behavior: scoped rifles (AUG / SG 553) fire slower & punchier when zoomed in ACOG
    const effDelayMs = (adsPre && w.opticType === 'acog') ? Math.round(w.fireDelayMs * 1.42) : w.fireDelayMs;
    if (now - lastCustomShotAt < effDelayMs) return;
    if (customReloadT >= 0 || customEquipT > 0.06) return;

    if (st.ammo <= 0) {
      if (!dryClickLocked) {
        dryClickLocked = true;
        playMechanicalClick(1800, 0.03, 0.12);
        if (st.reserve > 0) triggerReload();
      }
      return;
    }

    lastCustomShotAt = now;
    st.ammo--;
    mirrorAmmoToNativeHud(wId);

    const ads = G.player.ads > 0.35 || awpZoomStage > 0;
    const speed = G.player.speed || 0;
    const airborne = G.player.onGround === false;

    const baseSp = ads ? w.adsSpread : w.baseSpread;
    const moveSp = Math.min(1, speed / 5.5) * w.moveInacc * (ads ? 0.45 : 1.0);
    const jumpSp = airborne ? w.jumpInacc : 0;
    const totalSpread = baseSp + moveSp + jumpSp + customBloom;

    // CS-style spray curve yaw kick + vertical climb
    // CS-style spray curve yaw kick + post-climb vertical taper (same physics as PAC-9 & CS2)
    const climbLimit = w.climbShots || 8;
    const climbTaper = customBurst <= climbLimit ? 1.0 : 0.36;
    const sprayIdx = Math.min(customBurst, (w.sprayCurve ? w.sprayCurve.length - 1 : 0));
    const sprayYaw = w.sprayCurve ? w.sprayCurve[sprayIdx] : (Math.random() - 0.5) * w.recoilYaw * 2;
    customBurst++;
    customBloom = Math.min(w.maxBloom, customBloom + w.bloomAdd);

    if (G.player.addRecoil) {
      const adsMul = ads ? (w.opticType === 'acog' ? 0.85 : 0.58) : 0.95;
      const jitter = 0.88 + Math.random() * 0.24;
      G.player.addRecoil(w.recoilPitch * climbTaper * adsMul * jitter, sprayYaw * adsMul);
    }
    if (G.player.addShake) {
      const shakeAmt = Math.min(0.14, 0.03 + w.recoilPitch * 2.2) * (ads ? 0.6 : 1.0);
      G.player.addShake(shakeAmt);
    }

    // PAC-9-grade damped spring recoil impulse scaled proportionally to weapon caliber
    const visAds = ads ? 0.54 : 1.0;
    fpSpringZ.v += (0.36 + w.recoilPitch * 14.0) * visAds;
    fpSpringPitch.v += (0.32 + w.recoilPitch * 18.0) * visAds;
    fpSpringRoll.v += ((Math.random() < 0.5 ? -1 : 1) * (0.12 + w.recoilYaw * 12.0)) * visAds;
    fpMuzzleTimer = w.soundClass === 'sniper' ? 0.075 : 0.045;
    chBloom = Math.min(18, chBloom + 3.5 + w.recoilPitch * 160);

    const muzzlePos = getWorldMuzzlePos(w);
    _scOrigin.copy(G.player.eye || G.camera.position);

    let hitAny = false;
    let hitHead = false;
    for (let i = 0; i < w.pellets; i++) {
      _scDir.copy(G.player.forward).normalize();
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.tan(totalSpread) * Math.sqrt(Math.random());
      _scSpread.set(Math.cos(ang) * rad, Math.sin(ang) * rad, 0).applyQuaternion(G.camera.quaternion);
      _scDir.add(_scSpread).normalize();

      const res = originalPlayerShot ? originalPlayerShot(_scOrigin, _scDir, { damage: w.dmg, range: 260 }) : null;
      if (res && res.point) {
        _scTarget.copy(res.point);
        if (res.enemy) {
          hitAny = true;
          if (res.part === 'weak') hitHead = true;
        }
      } else {
        _scTarget.copy(_scOrigin).addScaledVector(_scDir, 180);
      }
      if (G.fx && G.fx.tracer) G.fx.tracer(muzzlePos, _scTarget);

      // Relay PvP tracer + sound
      if (mpActive && socket && currentRoom && currentRoom.status === 'PLAYING' && i === 0) {
        socket.emit('sl:shoot', {
          ox: muzzlePos.x, oy: muzzlePos.y, oz: muzzlePos.z,
          tx: _scTarget.x, ty: _scTarget.y, tz: _scTarget.z,
          weapon: wId
        });
      }
    }

    if (hitAny) showHitmarker(hitHead);
    if (G.render && G.render.lightPool && G.render.lightPool.flash) {
      G.render.lightPool.flash(muzzlePos, 0xffd27a, w.soundClass === 'silenced' ? 16 : 42, 8, 0.045);
    }
    playWeaponShotSound(w.soundClass, null);

    // Bolt-action (AWP / SSG 08) unscope & rack cycle / Shotgun pump cycle
    if (w.boltAction) {
      customBoltT = w.id === 'ssg08' ? 0.52 : 0.72;
      awpZoomStage = 0;
      qAdsToggle = false;
      const boltId = w.id;
      setTimeout(() => { if (getActiveWeaponId() === boltId) playMechanicalClick(boltId === 'ssg08' ? 740 : 620, 0.06, 0.16); }, boltId === 'ssg08' ? 240 : 360);
    } else if (w.pumpAction) {
      customBoltT = 0.42;
      setTimeout(() => { if (getActiveWeaponId() === 'm3') playMechanicalClick(460, 0.07, 0.18); }, 200);
    }

    if (st.ammo <= 0 && st.reserve > 0) {
      setTimeout(() => triggerReload(), 220);
    }
  }

  function stepCustomWeapon(dt) {
    if (!G || !G.player || !G.input) return;
    const wId = getActiveWeaponId();
    const w = WEAPONS[wId];

    // Hitmarker fade
    if (hitmarkerTimer > 0) {
      hitmarkerTimer = Math.max(0, hitmarkerTimer - dt);
      if (hitmarkerTimer <= 0 && hmEl) hmEl.classList.add('slmp-hidden');
    }

    // Live FPS monitor
    fpsFrames++;
    const now = performance.now();
    if (now - fpsLastCheck >= 600) {
      currentFps = Math.round((fpsFrames * 1000) / (now - fpsLastCheck));
      fpsFrames = 0;
      fpsLastCheck = now;
      if (perfEl) {
        perfEl.textContent = `${currentFps} FPS • ${qualityMode.toUpperCase()} [G]`;
        if (G.render && typeof G.render.stats === 'function') {
          const st = G.render.stats();
          const res = Array.isArray(st.res) ? `${st.res[0]}×${st.res[1]}` : '';
          perfEl.title = `Calls: ${st.calls} | Tris: ${st.tris} | Res: ${res}`;
        }
      }
    }

    if (wId === 'pac9' || !G.player.alive || buyMenuOpen) {
      prevFireHeld = Boolean(G.input.fire);
      prevAdsHeld = rawAdsHeld;
      return;
    }

    // Ensure native PAC-9 auto-shooter is always blocked while using any custom weapon
    if (G.weapon && G.weapon.debug) {
      G.weapon.debug.noFire = true;
    }

    // Equip draw timer
    if (customEquipT > 0) customEquipT = Math.max(0, customEquipT - dt);
    if (customBoltT > 0) customBoltT = Math.max(0, customBoltT - dt);

    // Reload timer + progress bar
    if (customReloadT >= 0) {
      customReloadT += dt;
      const pct = Math.min(1, customReloadT / w.reloadSec);
      if (reloadBarEl) {
        reloadBarEl.classList.remove('slmp-hidden');
        reloadFillEl.style.width = `${Math.round(pct * 100)}%`;
      }
      if (customReloadT >= w.reloadSec) {
        customReloadT = -1;
        if (reloadBarEl) reloadBarEl.classList.add('slmp-hidden');
        finishReload(wId);
      }
    } else if (reloadBarEl) {
      reloadBarEl.classList.add('slmp-hidden');
    }

    // Decay bloom & burst counter
    customBloom = Math.max(0, customBloom - dt * (w.soundClass === 'ak' ? 0.055 : 0.048));
    if (now - lastCustomShotAt > Math.max(240, w.fireDelayMs * 2.2)) {
      customBurst = 0;
    }

    const adsHeld = rawAdsHeld;
    if (w.grenadeType) {
      if (adsHeld && !prevAdsHeld) {
        throwGrenade(w.grenadeType, true); // Right-click = short underhand lob!
      }
    } else if (w.melee) {
      if (adsHeld && !prevAdsHeld) {
        performMeleeAttack(true);
      }
    } else if (w.scope && adsHeld && !prevAdsHeld && customReloadT < 0 && customBoltT <= 0.15) {
      awpZoomStage = (awpZoomStage + 1) % 3;
      qAdsToggle = awpZoomStage > 0;
      playMechanicalClick(980, 0.03, 0.1);
    }
    prevAdsHeld = adsHeld;

    // Fire trigger (grenade hold-to-charge vs semi vs auto)
    const fireHeld = Boolean(G.input.fire);
    const justPressed = fireHeld && !prevFireHeld;
    prevFireHeld = fireHeld;
    if (!fireHeld) dryClickLocked = false;

    if (w.grenadeType) {
      if (fireHeld) {
        if (!grenadeCharging) {
          grenadeCharging = true;
          grenadeChargeT = 0;
          playMechanicalClick(1150, 0.03, 0.10); // Pin pull click!
        }
        grenadeChargeT = Math.min(0.85, grenadeChargeT + dt);
        if (reloadBarEl && reloadFillEl) {
          const pct = Math.round((grenadeChargeT / 0.85) * 100);
          reloadBarEl.classList.remove('slmp-hidden');
          reloadFillEl.style.width = `${Math.max(12, pct)}%`;
        }
      } else if (grenadeCharging) {
        const power = Math.min(1, grenadeChargeT / 0.85);
        const speed = 7.0 + power * 13.0; // Tap = near (7m/s), hold = far (20m/s)!
        grenadeCharging = false;
        grenadeChargeT = 0;
        if (reloadBarEl) reloadBarEl.classList.add('slmp-hidden');
        throwGrenade(w.grenadeType, speed);
      }
    } else if (w.auto ? fireHeld : justPressed) {
      fireCustomWeapon();
    }

    // Always step recoil springs (so ACOG scope recoil kick animates even when hideModelInAds is true)
    const recZ = Math.max(-0.015, Math.min(0.055, stepSpring(fpSpringZ, dt)));
    const recPitch = Math.max(-0.03, Math.min(0.095, stepSpring(fpSpringPitch, dt)));
    const recRoll = Math.max(-0.05, Math.min(0.05, stepSpring(fpSpringRoll, dt)));

    if (opticEl && opticEl.classList.contains('is-acog') && !opticEl.classList.contains('slmp-hidden')) {
      const acogRing = opticEl.querySelector('.optic-acog');
      if (acogRing) {
        const kickPx = -(recPitch * 190);
        const kickScale = 1 + recZ * 1.4;
        acogRing.style.transform = `translate3d(0, ${kickPx.toFixed(1)}px, 0) scale(${kickScale.toFixed(3)})`;
      }
      if (opticEl.style.transform) opticEl.style.transform = '';
    } else if (opticEl && opticEl.style.transform) {
      opticEl.style.transform = '';
    }

    // Animate rig (PAC-9 damped spring recoil + equip raise + reload tilt + bolt/pump dip + muzzle flash)
    if (fpWeaponRig && fpWeaponRig.visible) {
      if (fpMuzzleTimer > 0) fpMuzzleTimer = Math.max(0, fpMuzzleTimer - dt);
      if (fpMuzzleFlash) {
        fpMuzzleFlash.visible = fpMuzzleTimer > 0;
        fpMuzzleFlash.rotation.z += dt * 36;
      }

      const relFrac = customReloadT >= 0 ? Math.sin(Math.min(1, customReloadT / w.reloadSec) * Math.PI) : 0;
      const boltDur = w.id === 'ssg08' ? 0.52 : (w.boltAction ? 0.72 : 0.42);
      const boltDip = customBoltT > 0 ? Math.sin((customBoltT / boltDur) * Math.PI) : 0;
      const eqDrop = customEquipT > 0 ? (customEquipT / 0.28) : 0;
      const adsF = (G.player && G.player.ads) || 0;
      const gCfg = WEAPON_GLB_FILES[wId];
      const adsOffY = (gCfg && gCfg.adsY) || 0;
      const adsOffZ = (gCfg && gCfg.adsZ) || 0;

      // Keep weapon-specific 3D parallax reticle synced live with ADS transition
      if (customHoloReticle && customHoloMat && wId !== 'pac9') {
        const styleIdx = RETICLE_STYLE_INDEX[w.opticType];
        const show3d = Boolean(G.player.alive && !awpScoped && styleIdx !== undefined && adsF > 0.25);
        customHoloReticle.visible = show3d;
        if (show3d) {
          customHoloMat.uniforms.uStyle.value = styleIdx;
          customHoloMat.uniforms.uColor.value.set(w.opticColor || '#22ff66');
          customHoloMat.uniforms.uOpacity.value = Math.min(1, (adsF - 0.22) * 2.2);
        }
      }

      // 4-Phase AAA CrossFire Melee Animation (Wind-up -> Fast Whip Strike -> Hitstop -> Follow-Through -> Recovery)
      let swX = 0, swY = 0, swZ = 0, swRotX = 0, swRotY = 0, swRotZ = 0;
      if (w.melee && meleeSwingT > 0) {
        if (meleeHitStopT > 0) {
          meleeHitStopT = Math.max(0, meleeHitStopT - dt);
        } else {
          meleeSwingT = Math.max(0, meleeSwingT - dt);
        }
        const p = 1 - (meleeSwingT / Math.max(0.01, meleeSwingDur)); // 0 -> 1

        // Trigger authoritative hit check at the exact apex of the active whip slash (p >= 0.27)
        if (!meleeHitDone && p >= 0.27) {
          meleeHitDone = true;
          resolveMeleeHit(w, meleeSwingHeavy);
        }

        // Smoothstep & ease helpers
        const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
        const easeInOut = (t) => { const c = Math.min(1, Math.max(0, t)); return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2; };

        let kWind = 0, kStrike = 0;
        if (p < 0.22) {
          kWind = easeOut(p / 0.22);
        } else if (p < 0.36) {
          const s = easeInOut((p - 0.22) / 0.14);
          kWind = 1 - s;
          kStrike = s;
        } else if (p < 0.55) {
          kStrike = 1 - 0.18 * ((p - 0.36) / 0.19);
        } else {
          kStrike = 0.82 * (1 - easeOut((p - 0.55) / 0.45));
        }

        const dir = meleeComboAlt ? -1 : 1;
        if (meleeSwingHeavy) {
          if (w.id === 'axe' || w.id === 'chicken') {
            // Iconic CF BC-Axe / Chicken: raise high over right shoulder -> crushing vertical CHOP straight down!
            swX = kWind * 0.04 - kStrike * 0.06;
            swY = kWind * 0.16 - kStrike * 0.18;
            swZ = kWind * 0.06 - kStrike * 0.22;
            swRotX = kWind * 0.68 - kStrike * 1.10;
            swRotY = kWind * -0.10 + kStrike * 0.14;
            swRotZ = kWind * -0.14 + kStrike * 0.08;
          } else if (w.id === 'katana') {
            // Iconic CF Katana: pull right -> crisp horizontal sweep straight across center!
            swX = kWind * 0.14 - kStrike * 0.28;
            swY = kWind * -0.02 + kStrike * 0.02;
            swZ = kWind * 0.08 - kStrike * 0.20;
            swRotX = kWind * 0.15 - kStrike * 0.30;
            swRotY = kWind * -0.60 + kStrike * 1.15;
            swRotZ = kWind * -0.35 + kStrike * 0.72;
          } else {
            // Knife heavy: pull back -> fast forward lunge stab!
            swX = kWind * 0.04 - kStrike * 0.07;
            swY = kWind * -0.03 + kStrike * 0.01;
            swZ = kWind * 0.10 - kStrike * 0.26;
            swRotX = kWind * 0.22 - kStrike * 0.45;
            swRotY = kStrike * 0.24;
            swRotZ = kWind * -0.20 + kStrike * 0.52;
          }
        } else {
          // Light attacks: tight, snappy alternating CF slash
          swX = dir * (kWind * 0.09 - kStrike * 0.20);
          swY = kWind * 0.06 - kStrike * 0.08;
          swZ = kWind * 0.04 - kStrike * 0.15;
          swRotX = kWind * 0.24 - kStrike * 0.46;
          swRotY = dir * (kWind * -0.42 + kStrike * 0.85);
          swRotZ = dir * (kWind * -0.28 + kStrike * 0.58);
        }

        // Update 3D glowing crescent slash arc during active strike window (p: 0.21 -> 0.44)
        if (meleeSlashArc && meleeSlashArcMat) {
          if (p >= 0.21 && p <= 0.46) {
            const ap = (p - 0.21) / 0.25;
            meleeSlashArc.visible = true;
            const colHex = w.id === 'katana' ? 0x38bdf8 : w.id === 'axe' ? 0xfb923c : w.id === 'chicken' ? 0xfacc15 : 0xe2e8f0;
            meleeSlashArcMat.color.setHex(colHex);
            meleeSlashArcMat.opacity = Math.sin(ap * Math.PI) * (meleeSwingHeavy ? 0.85 : 0.62);
            const sc = (meleeSwingHeavy ? 1.32 : 1.0) * (0.85 + ap * 0.35);
            meleeSlashArc.scale.set(sc, sc, 1);
            if (meleeSwingHeavy && (w.id === 'axe' || w.id === 'chicken')) {
              // Vertical overhead chop arc
              meleeSlashArc.rotation.set(0.2, 0.35, -Math.PI * 0.5 + (ap - 0.5) * 0.9);
            } else {
              // Sweeping diagonal slash arc
              meleeSlashArc.rotation.set(0.15, 0, (dir > 0 ? 0.45 : -2.65) + dir * (ap - 0.5) * 1.4);
            }
          } else {
            meleeSlashArc.visible = false;
          }
        }
      } else if (meleeSlashArc && meleeSlashArc.visible) {
        meleeSlashArc.visible = false;
      }

      if (grenadeThrowDipT > 0) grenadeThrowDipT = Math.max(0, grenadeThrowDipT - dt);
      const grDip = grenadeThrowDipT > 0 ? Math.sin((grenadeThrowDipT / 0.34) * Math.PI) : 0;
      const grPull = (w.grenadeType && grenadeCharging) ? Math.min(1, grenadeChargeT / 0.85) : 0;

      const rigPosX = relFrac * -0.04 + swX + grPull * 0.04;
      const rigPosY = -eqDrop * 0.16 - relFrac * 0.11 - boltDip * 0.035 + adsOffY * adsF + swY - grDip * 0.16 + grPull * 0.07;
      const rigPosZ = recZ * (1 - adsF * 0.35) + adsOffZ * adsF + swZ + grDip * 0.08 + grPull * 0.12;
      const rigRotX = recPitch * (1 - adsF * 0.62) - eqDrop * 0.42 - relFrac * 0.45 + boltDip * 0.18 + swRotX - grDip * 0.5 + grPull * 0.38;
      const rigRotY = relFrac * 0.28 + swRotY;
      const rigRotZ = recRoll + relFrac * -0.35 + boltDip * 0.14 + swRotZ;

      fpWeaponRig.position.set(rigPosX, rigPosY, rigPosZ);
      fpWeaponRig.rotation.set(rigRotX, rigRotY, rigRotZ);

      // Sync the right gloved FPS hand with the exact melee swing / grenade throw transform so the hand NEVER detaches!
      if (pac9HandGroups[0] && pac9RightHandBasePos && pac9RightHandBaseQuat) {
        if (w.melee || w.grenadeType) {
          pac9HandGroups[0].position.set(
            pac9RightHandBasePos.x + swX + grPull * 0.04,
            pac9RightHandBasePos.y + swY - eqDrop * 0.16 - grDip * 0.16 + grPull * 0.07,
            pac9RightHandBasePos.z + swZ + grDip * 0.08 + grPull * 0.12
          );
          _handSwingEuler.set(swRotX - eqDrop * 0.42 - grDip * 0.5 + grPull * 0.38, swRotY, swRotZ);
          _handSwingQuat.setFromEuler(_handSwingEuler);
          pac9HandGroups[0].quaternion.copy(_handSwingQuat).multiply(pac9RightHandBaseQuat);
        } else {
          pac9HandGroups[0].position.copy(pac9RightHandBasePos);
          pac9HandGroups[0].quaternion.copy(pac9RightHandBaseQuat);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Load GLTFLoader bundle + 6 Articulated CS Operators asynchronously
  // ---------------------------------------------------------------------------
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = src;
      sc.onload = resolve;
      sc.onerror = reject;
      document.head.appendChild(sc);
    });
  }

  let soldierTemplate = null; // { scene, animations }
  let soldierLoading = false;
  const tpWeaponTemplates = new Map(); // weaponId -> normalized Layer-0 THREE.Group
  const tpWeaponLoading = new Set();

  const OPERATOR_TINTS = {
    ct_gign:   { body: 0x7eaee6, visor: 0x0ea5e9, visorInt: 1.8 },
    ct_sas:    { body: 0x769ec4, visor: 0x38bdf8, visorInt: 1.7 },
    ct_seal:   { body: 0x6c9bd0, visor: 0x22d3ee, visorInt: 1.8 },
    t_phoenix: { body: 0xe28a8a, visor: 0xef4444, visorInt: 1.8 },
    t_leet:    { body: 0xe0a282, visor: 0xf97316, visorInt: 1.7 },
    t_arctic:  { body: 0xd68496, visor: 0xfb7185, visorInt: 1.8 }
  };

  async function ensureOperatorModelLoaded(_skinId) {
    if (soldierTemplate || soldierLoading) return;
    soldierLoading = true;
    try {
      const loader = await ensureGltfLoader();
      const gltf = await new Promise((resolve, reject) => {
        loader.load('/saltline/models/Soldier.glb?v=2', resolve, undefined, reject);
      });
      soldierTemplate = { scene: gltf.scene, animations: gltf.animations || [] };
      for (const entry of remotePlayers.values()) {
        upgradeOperatorToModel(entry);
      }
    } catch (err) {
      console.warn('[Saltline MP] Could not load Soldier.glb:', err);
    } finally {
      soldierLoading = false;
    }
  }

  function ensureTpWeaponModelLoaded(weaponId) {
    const key = weaponId === 'pac9' ? 'm4a1' : weaponId;
    const cfg = WEAPON_GLB_FILES[key];
    if (!cfg || tpWeaponTemplates.has(key) || tpWeaponLoading.has(key)) return;
    tpWeaponLoading.add(key);
    ensureGltfLoader()
      .then((loader) => {
        loader.load(
          cfg.url,
          (gltf) => {
            const holder = new THREE.Group();
            const model = gltf.scene;
            model.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const wDef = WEAPONS[weaponId] || WEAPONS[key];
            const tpScaleMul = wDef && (wDef.melee || wDef.grenadeType) ? 1.25 : 1.12;
            const scale = (cfg.targetLen * tpScaleMul) / maxDim;
            model.scale.setScalar(scale);
            model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
            model.traverse((obj) => {
              if (obj.isMesh) {
                obj.layers.set(0);
                obj.frustumCulled = true;
                obj.castShadow = false;
                obj.receiveShadow = true;
                enhanceWeaponMeshMaterials(obj);
              }
            });
            holder.add(model);
            tpWeaponTemplates.set(key, holder);
            for (const entry of remotePlayers.values()) {
              const eKey = entry.activeWeapon === 'pac9' ? 'm4a1' : entry.activeWeapon;
              if (eKey === key) syncRemoteWeaponMesh(entry, true);
            }
          },
          undefined,
          (err) => console.warn('[Saltline MP] TP weapon GLB load failed:', key, err)
        );
      })
      .finally(() => tpWeaponLoading.delete(key));
  }

  function syncRemoteWeaponMesh(entry, force = false) {
    if (!entry || !entry.weaponMount) return;
    const wId = entry.activeWeapon || 'usp';
    if (!force && entry.mountedWeaponId === wId) return;

    const key = wId === 'pac9' ? 'm4a1' : wId;
    const tpl = tpWeaponTemplates.get(key);
    if (!tpl) {
      ensureTpWeaponModelLoaded(wId);
      return;
    }

    while (entry.weaponMount.children.length > 0) {
      entry.weaponMount.remove(entry.weaponMount.children[0]);
    }
    const clone = tpl.clone(true);
    const wDef = WEAPONS[wId] || WEAPONS[key];
    if (wDef && wDef.grenadeType) {
      clone.position.set(0.0, 0.02, -0.02);
      clone.rotation.set(0.15, 0.25, 0);
    } else if (wDef && wDef.melee) {
      // Hold knife / axe / katana / chicken blade-forward & clearly visible in right hand
      clone.position.set(0.01, 0.04, -0.14);
      clone.rotation.set(-0.25, 0.08, 0.12);
    } else if (wDef && wDef.slot === 'secondary') {
      clone.position.set(0.0, 0.04, -0.10);
      clone.rotation.set(0.0, 0.0, 0);
    } else {
      // Rifles / SMGs / Shotguns / Snipers: stock near right shoulder, handguard in left hand
      clone.position.set(-0.04, 0.04, -0.16);
      clone.rotation.set(0.0, 0.16, 0);
    }
    entry.weaponMount.add(clone);
    entry.mountedWeaponId = wId;
  }

  let _tpP0, _tpP1, _tpCurDir, _tpTgtDir, _tpDeltaQ, _tpParentQ, _tpCurW, _tpHandLocal, _tpModelInv, _tpModelQ;
  function ensureTpScratch() {
    if (_tpP0) return;
    _tpP0 = new THREE.Vector3();
    _tpP1 = new THREE.Vector3();
    _tpCurDir = new THREE.Vector3();
    _tpTgtDir = new THREE.Vector3();
    _tpDeltaQ = new THREE.Quaternion();
    _tpParentQ = new THREE.Quaternion();
    _tpCurW = new THREE.Quaternion();
    _tpHandLocal = new THREE.Vector3();
    _tpModelInv = new THREE.Matrix4();
    _tpModelQ = new THREE.Quaternion();
  }

  // Analytically aim a rigged Mixamo arm/forearm bone toward a model-local direction (zero GC)
  function aimBoneLocal(bone, child, modelWorldQ, lx, ly, lz) {
    if (!bone || !child || !bone.parent) return;
    bone.updateMatrixWorld(true);
    bone.getWorldPosition(_tpP0);
    child.getWorldPosition(_tpP1);
    _tpCurDir.copy(_tpP1).sub(_tpP0);
    if (_tpCurDir.lengthSq() < 1e-8) return;
    _tpCurDir.normalize();
    _tpTgtDir.set(lx, ly, lz).normalize().applyQuaternion(modelWorldQ);
    _tpDeltaQ.setFromUnitVectors(_tpCurDir, _tpTgtDir);
    bone.parent.getWorldQuaternion(_tpParentQ);
    bone.getWorldQuaternion(_tpCurW);
    _tpDeltaQ.multiply(_tpCurW);
    bone.quaternion.copy(_tpParentQ.invert().multiply(_tpDeltaQ));
    bone.updateMatrixWorld(true);
  }

  function applyRemoteWeaponPose(e) {
    if (!e || !e.bones || !e.modelRoot) return;
    ensureTpScratch();
    e.modelRoot.updateMatrixWorld(true);
    e.modelRoot.getWorldQuaternion(_tpModelQ);

    const wId = e.activeWeapon || 'usp';
    const wDef = WEAPONS[wId];
    const pitch = Math.max(-0.55, Math.min(0.55, e.targetPitch || 0));
    const pSin = Math.sin(pitch) * 0.65;
    const b = e.bones;

    if (wDef && (wDef.melee || wDef.grenadeType)) {
      // Tactical 1-handed melee / grenade combat ready pose
      aimBoneLocal(b.rArm, b.rForeArm, _tpModelQ, 0.32, -0.45 + pSin * 0.4, -0.82);
      aimBoneLocal(b.rForeArm, b.rHand, _tpModelQ, -0.10, 0.35 + pSin * 0.6, -0.92);
      aimBoneLocal(b.lArm, b.lForeArm, _tpModelQ, -0.25, -0.68, -0.68);
      aimBoneLocal(b.lForeArm, b.lHand, _tpModelQ, 0.25, 0.15, -0.95);
    } else if (wDef && wDef.slot === 'secondary') {
      // 2-handed tactical pistol stance
      aimBoneLocal(b.rArm, b.rForeArm, _tpModelQ, 0.15, -0.28 + pSin * 0.5, -0.94);
      aimBoneLocal(b.rForeArm, b.rHand, _tpModelQ, -0.22, 0.14 + pSin * 0.7, -0.96);
      aimBoneLocal(b.lArm, b.lForeArm, _tpModelQ, 0.20, -0.30 + pSin * 0.5, -0.93);
      aimBoneLocal(b.lForeArm, b.lHand, _tpModelQ, 0.45, 0.14 + pSin * 0.7, -0.88);
    } else {
      // 2-handed tactical rifle / SMG / shotgun / sniper aiming stance
      aimBoneLocal(b.rArm, b.rForeArm, _tpModelQ, 0.35, -0.55 + pSin * 0.45, -0.75);
      aimBoneLocal(b.rForeArm, b.rHand, _tpModelQ, -0.35, 0.25 + pSin * 0.75, -0.90);
      aimBoneLocal(b.lArm, b.lForeArm, _tpModelQ, 0.15, -0.50 + pSin * 0.45, -0.85);
      aimBoneLocal(b.lForeArm, b.lHand, _tpModelQ, 0.65, 0.25 + pSin * 0.75, -0.72);
    }

    // Snap Layer-0 weaponMount (scale 1.0, child of modelRoot) directly to RightHand position
    if (e.weaponMount && b.rHand) {
      b.rHand.getWorldPosition(_tpHandLocal);
      _tpModelInv.copy(e.modelRoot.matrixWorld).invert();
      _tpHandLocal.applyMatrix4(_tpModelInv);
      e.weaponMount.position.copy(_tpHandLocal);
      const kick = e.recoilKick || 0;
      e.weaponMount.rotation.set(pitch + kick * 0.14, 0, 0);
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Styles
  // ---------------------------------------------------------------------------
  function injectStyles() {
    const style = document.createElement('style');
    style.textContent = `
      .slmp-entry-btn {
        position: fixed; top: 18px; right: 20px; z-index: 120;
        padding: 10px 18px; border-radius: 6px;
        background: linear-gradient(135deg, #f97316, #ea580c);
        color: #fff; border: 1px solid rgba(255,255,255,0.28);
        font: 800 13px/1 'IBM Plex Mono', ui-monospace, monospace;
        letter-spacing: 1.2px; text-transform: uppercase;
        cursor: pointer; box-shadow: 0 8px 28px rgba(249,115,22,0.42);
      }
      .slmp-perf {
        position: fixed; top: 14px; left: 16px; z-index: 121;
        background: rgba(9,14,23,0.78); border: 1px solid rgba(148,163,184,0.28);
        color: #94a3b8; border-radius: 6px; padding: 5px 10px;
        font: 700 11px/1 ui-monospace, monospace; cursor: pointer;
      }
      .slmp-perf:hover { color: #f8fafc; border-color: #fb923c; }
      .slmp-mac-btn {
        position: fixed; top: 14px; left: 168px; z-index: 121;
        background: rgba(9,14,23,0.78); border: 1px solid rgba(148,163,184,0.28);
        color: #94a3b8; border-radius: 6px; padding: 5px 10px;
        font: 700 11px/1 ui-monospace, monospace; cursor: pointer;
      }
      .slmp-mac-btn.active { border-color: rgba(56,189,248,0.68); color: #7dd3fc; background: rgba(14,116,144,0.28); }
      .slmp-mac-btn:hover { color: #f8fafc; border-color: #38bdf8; }
      .slmp-hidden { display: none !important; }

      .slmp-overlay {
        position: fixed; inset: 0; z-index: 130;
        background: rgba(7, 11, 18, 0.78); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center;
        font-family: system-ui, -apple-system, sans-serif; color: #e2e8f0;
      }
      .slmp-modal {
        width: min(94vw, 760px); max-height: 90vh; overflow-y: auto;
        background: rgba(13, 19, 29, 0.96);
        border: 1px solid rgba(249, 115, 22, 0.45);
        border-radius: 14px; padding: 24px;
        box-shadow: 0 24px 70px rgba(0,0,0,0.75);
      }
      .slmp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; border-bottom: 1px solid rgba(148,163,184,0.18); padding-bottom: 12px; }
      .slmp-kicker { font: 800 11px/1 ui-monospace, monospace; letter-spacing: 2px; color: #fb923c; text-transform: uppercase; }
      .slmp-title { margin: 4px 0 0; font-size: 22px; font-weight: 800; color: #f8fafc; }
      .slmp-close { background: rgba(255,255,255,0.06); border: 1px solid rgba(148,163,184,0.25); color: #cbd5e1; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-weight: 700; }

      .slmp-grid { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 18px; }
      @media (max-width: 720px) { .slmp-grid { grid-template-columns: 1fr; } }

      .slmp-box { background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(148,163,184,0.16); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
      .slmp-label { font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px; display: block; margin-bottom: 5px; }
      .slmp-input { width: 100%; box-sizing: border-box; background: #090e17; border: 1px solid rgba(148,163,184,0.3); color: #f8fafc; padding: 9px 12px; border-radius: 8px; font-size: 14px; }
      .slmp-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .slmp-seg button { padding: 8px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.25); background: rgba(255,255,255,0.04); color: #cbd5e1; cursor: pointer; font-size: 12px; font-weight: 700; }
      .slmp-seg button.active { background: rgba(249,115,22,0.2); border-color: #fb923c; color: #fed7aa; }

      .slmp-btn { padding: 11px 16px; border-radius: 8px; border: none; font-weight: 800; font-size: 13px; letter-spacing: 0.8px; cursor: pointer; text-transform: uppercase; }
      .slmp-btn.primary { background: linear-gradient(135deg, #f97316, #ea580c); color: #fff; }
      .slmp-btn.cyan { background: rgba(56,189,248,0.18); border: 1px solid rgba(56,189,248,0.5); color: #7dd3fc; }
      .slmp-btn.danger { background: rgba(239,68,68,0.18); border: 1px solid rgba(239,68,68,0.45); color: #fca5a5; }

      .slmp-join-row { display: flex; gap: 8px; }
      .slmp-room-list { display: flex; flex-direction: column; gap: 8px; max-height: 250px; overflow-y: auto; }
      .slmp-room-item { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border-radius: 8px; background: rgba(2,6,23,0.6); border: 1px solid rgba(148,163,184,0.16); }
      .slmp-code { font: 800 15px/1 ui-monospace, monospace; color: #fb923c; letter-spacing: 1.5px; }
      .slmp-muted { font-size: 12px; color: #94a3b8; }
      .slmp-err { background: rgba(239,68,68,0.18); border: 1px solid rgba(239,68,68,0.45); color: #fca5a5; padding: 8px 12px; border-radius: 8px; font-size: 13px; margin-bottom: 12px; }
      .slmp-players { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
      .slmp-p-row { display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; border-radius: 8px; background: rgba(15,23,42,0.85); border-left: 3px solid #fb923c; }
      .slmp-p-row.blue { border-left-color: #38bdf8; }
      .slmp-p-row.red { border-left-color: #f43f5e; }
      .slmp-teams { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 14px 0; }
      @media (max-width: 680px) { .slmp-teams { grid-template-columns: 1fr; } }
      .slmp-team-box { background: rgba(15,23,42,0.72); border: 1px solid rgba(148,163,184,0.22); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
      .slmp-team-box.blue { border-color: rgba(56,189,248,0.45); box-shadow: inset 0 1px 0 rgba(56,189,248,0.18); }
      .slmp-team-box.red { border-color: rgba(244,63,94,0.45); box-shadow: inset 0 1px 0 rgba(244,63,94,0.18); }
      .slmp-team-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid rgba(148,163,184,0.14); }
      .slmp-team-title { margin: 0; font-size: 14px; font-weight: 800; letter-spacing: 0.4px; }
      .slmp-team-box.blue .slmp-team-title { color: #38bdf8; }
      .slmp-team-box.red .slmp-team-title { color: #fb7185; }
      .slmp-team-sub { font-size: 11px; color: #94a3b8; display: block; margin-top: 2px; }
      .slmp-switch-btn { padding: 6px 10px; border-radius: 7px; font-size: 11px; font-weight: 800; cursor: pointer; border: 1px solid transparent; transition: transform .12s, filter .12s; }
      .slmp-switch-btn.blue { background: rgba(56,189,248,0.18); border-color: rgba(56,189,248,0.55); color: #7dd3fc; }
      .slmp-switch-btn.red { background: rgba(244,63,94,0.18); border-color: rgba(244,63,94,0.55); color: #fda4af; }
      .slmp-switch-btn:hover:not(:disabled) { filter: brightness(1.18); transform: translateY(-1px); }
      .slmp-switch-btn:disabled { opacity: 0.4; cursor: not-allowed; }
      .slmp-slots { display: flex; flex-direction: column; gap: 7px; }
      .slmp-slot { display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 8px 10px; border-radius: 9px; background: rgba(2,6,23,0.45); border: 1px dashed rgba(148,163,184,0.22); }
      .slmp-slot.occupied { border-style: solid; background: rgba(15,23,42,0.92); border-color: rgba(148,163,184,0.28); }
      .slmp-slot.me { border-color: rgba(56,189,248,0.65); box-shadow: 0 0 0 1px rgba(56,189,248,0.25); }
      .slmp-slot.empty-joinable { cursor: pointer; }
      .slmp-slot.empty-joinable:hover { background: rgba(56,189,248,0.08); border-color: rgba(148,163,184,0.48); }
      .slmp-avatar { width: 30px; height: 30px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font: 900 13px/1 system-ui, sans-serif; flex-shrink: 0; }
      .slmp-avatar.blue { background: rgba(56,189,248,0.2); color: #38bdf8; border: 1px solid rgba(56,189,248,0.45); }
      .slmp-avatar.red { background: rgba(244,63,94,0.2); color: #fb7185; border: 1px solid rgba(244,63,94,0.45); }
      .slmp-avatar.ffa { background: rgba(251,146,60,0.2); color: #fb923c; border: 1px solid rgba(251,146,60,0.45); }
      .slmp-slot-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
      .slmp-slot-name { font-size: 13px; font-weight: 700; color: #f8fafc; display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
      .slmp-slot-state { font-size: 11px; color: #94a3b8; }
      .slmp-slot-state.ready { color: #4ade80; }
      .slmp-slot-state.playing { color: #fbbf24; font-weight: 700; }
      .slmp-slot-state.dead { color: #f87171; }
      .slmp-badge { font-size: 10px; font-weight: 800; padding: 1px 5px; border-radius: 4px; letter-spacing: 0.3px; }
      .slmp-badge.host { background: rgba(250,204,21,0.18); color: #facc15; border: 1px solid rgba(250,204,21,0.4); }
      .slmp-badge.you { background: rgba(56,189,248,0.2); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.4); }
      .slmp-status-pill { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 800; padding: 3px 9px; border-radius: 999px; letter-spacing: 0.4px; }
      .slmp-status-pill.lobby { background: rgba(34,197,94,0.16); color: #4ade80; border: 1px solid rgba(34,197,94,0.4); }
      .slmp-status-pill.playing { background: rgba(249,115,22,0.2); color: #fb923c; border: 1px solid rgba(249,115,22,0.5); }
      .slmp-room-card { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 10px; background: rgba(2,6,23,0.68); border: 1px solid rgba(148,163,184,0.18); }
      .slmp-room-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .slmp-room-teams { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; }
      .slmp-pill-a { color: #38bdf8; background: rgba(56,189,248,0.14); padding: 2px 7px; border-radius: 5px; }
      .slmp-pill-b { color: #fb7185; background: rgba(244,63,94,0.14); padding: 2px 7px; border-radius: 5px; }
      .slmp-room-roster { font-size: 11px; color: #cbd5e1; display: flex; flex-wrap: wrap; gap: 4px; }
      .slmp-roster-chip { padding: 1px 6px; border-radius: 4px; background: rgba(15,23,42,0.85); border: 1px solid rgba(148,163,184,0.2); }
      .slmp-roster-chip.blue { border-color: rgba(56,189,248,0.4); color: #bae6fd; }
      .slmp-roster-chip.red { border-color: rgba(244,63,94,0.4); color: #fecdd3; }

      .slmp-hud { position: fixed; inset: 0; pointer-events: none; z-index: 95; font-family: system-ui, sans-serif; }
      .slmp-topbar {
        position: absolute; top: 14px; left: 50%; transform: translateX(-50%);
        display: flex; align-items: center; gap: 12px;
        background: rgba(9, 14, 23, 0.82); border: 1px solid rgba(148,163,184,0.28);
        padding: 6px 16px; border-radius: 8px; color: #f8fafc;
        font: 700 13px/1 ui-monospace, monospace;
      }
      .slmp-timer { font-size: 16px; color: #fb923c; letter-spacing: 1px; }
      .slmp-sc-blue { color: #38bdf8; }
      .slmp-sc-red { color: #fb7185; }

      .slmp-kf { position: absolute; top: 56px; right: 16px; display: flex; flex-direction: column; gap: 6px; align-items: flex-end; }
      .slmp-kf-item { background: rgba(9,14,23,0.82); border-right: 3px solid #fb923c; padding: 5px 10px; border-radius: 5px; font-size: 12px; color: #f8fafc; }
      .slmp-hs { color: #facc15; font-weight: 800; margin-left: 4px; }

      .slmp-radar {
        position: absolute; left: 16px; top: 54px; width: 132px; height: 132px;
        border-radius: 50%; border: 2px solid rgba(56,189,248,0.55);
        background: rgba(6, 11, 20, 0.78); box-shadow: 0 8px 26px rgba(0,0,0,0.55);
        overflow: hidden;
      }
      .slmp-econ {
        position: absolute; left: 20px; bottom: 82px;
        display: flex; align-items: center; gap: 14px;
        background: rgba(9, 14, 23, 0.82); border: 1px solid rgba(251,146,60,0.35);
        padding: 8px 14px; border-radius: 8px;
        font: 800 15px/1 ui-monospace, monospace;
      }
      .slmp-hp { color: #f87171; }
      .slmp-hp.ok { color: #4ade80; }
      .slmp-hp.warn { color: #facc15; }
      .slmp-money { color: #4ade80; }
      .slmp-armor { color: #38bdf8; }
      .slmp-buy-hint { font-size: 11px; color: #fb923c; border-left: 1px solid rgba(148,163,184,0.25); padding-left: 10px; }

      .slmp-arsenal {
        position: absolute; right: 20px; bottom: 72px;
        display: flex; flex-direction: column; gap: 6px; align-items: flex-end;
      }
      .slmp-wslot {
        background: rgba(9, 14, 23, 0.72); border: 1px solid rgba(148,163,184,0.22);
        padding: 6px 12px; border-radius: 7px; color: #94a3b8;
        font: 700 12px/1 ui-monospace, monospace;
      }
      .slmp-wslot.active { border-color: #fb923c; color: #f8fafc; background: rgba(249,115,22,0.22); }

      .slmp-buy {
        position: fixed; left: 24px; top: 50%; transform: translateY(-50%); z-index: 125;
        width: 380px; max-height: 86vh; overflow-y: auto; background: rgba(8, 13, 20, 0.95);
        border: 1px solid rgba(251, 146, 60, 0.65); border-radius: 10px; padding: 14px 16px;
        font-family: ui-monospace, 'IBM Plex Mono', monospace; color: #f8fafc;
        box-shadow: 0 18px 50px rgba(0,0,0,0.72); pointer-events: auto;
      }
      .slmp-buy-quick { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 10px; }
      .slmp-buy-qbtn {
        display: flex; justify-content: space-between; align-items: center;
        background: rgba(56,189,248,0.12); border: 1px solid rgba(56,189,248,0.42);
        border-radius: 6px; padding: 7px 9px; color: #e0f2fe; cursor: pointer;
        font: 800 11px/1.1 ui-monospace, monospace; transition: background .1s, border-color .1s;
      }
      .slmp-buy-qbtn:hover { background: rgba(56,189,248,0.26); border-color: #38bdf8; }
      .slmp-buy-qbtn.gold { background: rgba(249,115,22,0.18); border-color: rgba(251,146,60,0.58); color: #fed7aa; }
      .slmp-buy-qbtn.gold:hover { background: rgba(249,115,22,0.34); }
      .slmp-buy-qbtn.done { opacity: 0.55; }
      .slmp-buy-favs { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 10px; }
      .slmp-buy-chip {
        background: rgba(255,255,255,0.05); border: 1px solid rgba(148,163,184,0.26);
        border-radius: 5px; padding: 5px 8px; color: #f1f5f9; cursor: pointer;
        font: 700 11px/1 ui-monospace, monospace;
      }
      .slmp-buy-chip:hover { background: rgba(249,115,22,0.24); border-color: #fb923c; }
      .slmp-buy-chip.cant { opacity: 0.4; }
      .slmp-buy-title { font-size: 13px; font-weight: 800; color: #fb923c; letter-spacing: 1.5px; margin-bottom: 4px; display: flex; justify-content: space-between; }
      .slmp-buy-sub { font-size: 11px; color: #94a3b8; margin-bottom: 10px; border-bottom: 1px solid rgba(148,163,184,0.2); padding-bottom: 8px; }
      .slmp-buy-item {
        display: flex; justify-content: space-between; align-items: center;
        width: 100%; text-align: left; background: rgba(255,255,255,0.03);
        border: 1px solid rgba(148,163,184,0.16); border-radius: 6px;
        padding: 8px 10px; margin-bottom: 6px; color: #e2e8f0; cursor: pointer;
        font: 700 12px/1.2 ui-monospace, monospace;
      }
      .slmp-buy-item:hover { background: rgba(249,115,22,0.2); border-color: #fb923c; }
      .slmp-buy-item.cant { opacity: 0.45; }
      .slmp-buy-price { color: #4ade80; }
      .slmp-buy-msg { margin-top: 6px; font-size: 11px; color: #facc15; min-height: 15px; }

      .slmp-ch { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 96; pointer-events: none; }
      .slmp-ch-dot { position: absolute; width: 3px; height: 3px; border-radius: 50%; background: #4ade80; left: -1.5px; top: -1.5px; box-shadow: 0 0 4px rgba(0,0,0,0.9); }
      .slmp-ch-bar { position: absolute; background: #4ade80; box-shadow: 0 0 3px rgba(0,0,0,0.95); }
      .slmp-ch-bar.t { width: 2px; height: 10px; left: -1px; bottom: var(--gap, 6px); }
      .slmp-ch-bar.b { width: 2px; height: 10px; left: -1px; top: var(--gap, 6px); }
      .slmp-ch-bar.l { width: 10px; height: 2px; right: var(--gap, 6px); top: -1px; }
      .slmp-ch-bar.r { width: 10px; height: 2px; left: var(--gap, 6px); top: -1px; }
      .slmp-ch.shotgun .slmp-ch-bar { display: none; }
      .slmp-ch-ring { display: none; position: absolute; width: 42px; height: 42px; left: -21px; top: -21px; border-radius: 50%; border: 2px solid rgba(74, 222, 128, 0.85); box-shadow: 0 0 4px rgba(0,0,0,0.85); }
      .slmp-ch.shotgun .slmp-ch-ring { display: block; }
      .slmp-ch.sniper .slmp-ch-bar { opacity: 0.35; }

      .slmp-hm { position: fixed; left: 50%; top: 50%; width: 24px; height: 24px; transform: translate(-50%, -50%) rotate(45deg); z-index: 98; pointer-events: none; }
      .slmp-hm span { position: absolute; background: #ffffff; box-shadow: 0 0 5px rgba(0,0,0,0.9); }
      .slmp-hm .h1 { width: 2px; height: 7px; left: 11px; top: 0; }
      .slmp-hm .h2 { width: 2px; height: 7px; left: 11px; bottom: 0; }
      .slmp-hm .h3 { height: 2px; width: 7px; top: 11px; left: 0; }
      .slmp-hm .h4 { height: 2px; width: 7px; top: 11px; right: 0; }
      .slmp-hm.hs span { background: #ef4444; box-shadow: 0 0 8px #facc15; }

      .slmp-reload { position: fixed; left: 50%; top: 56%; transform: translateX(-50%); width: 120px; height: 5px; background: rgba(9,14,23,0.85); border: 1px solid rgba(148,163,184,0.4); border-radius: 99px; overflow: hidden; z-index: 98; pointer-events: none; }
      .slmp-reload-fill { height: 100%; background: linear-gradient(90deg, #fb923c, #fde047); width: 0%; }

      .slmp-scope { position: fixed; inset: 0; z-index: 97; pointer-events: none; background: radial-gradient(circle at center, transparent 30%, rgba(0,0,0,0.98) 43%); display: flex; align-items: center; justify-content: center; }
      .slmp-scope-ring { position: relative; width: min(68vh, 68vw); height: min(68vh, 68vw); border: 2px solid rgba(15,23,42,0.9); border-radius: 50%; }
      .slmp-scope-h { position: absolute; left: 0; right: 0; top: 50%; height: 1.5px; background: rgba(0,0,0,0.92); }
      .slmp-scope-v { position: absolute; top: 0; bottom: 0; left: 50%; width: 1.5px; background: rgba(0,0,0,0.92); }
      .slmp-scope-ticks-h { position: absolute; left: 22%; right: 22%; top: 50%; height: 10px; margin-top: -5px; background: repeating-linear-gradient(90deg, transparent 0 18px, rgba(0,0,0,0.9) 18px 20px); }
      .slmp-scope-ticks-v { position: absolute; top: 22%; bottom: 22%; left: 50%; width: 10px; margin-left: -5px; background: repeating-linear-gradient(0deg, transparent 0 18px, rgba(0,0,0,0.9) 18px 20px); }
      .slmp-scope-dot { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px 0 0 -2.5px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 8px #ef4444; }
      .slmp-scope-tag { position: absolute; bottom: 14%; font: 800 12px/1 ui-monospace, monospace; color: #4ade80; letter-spacing: 2px; }

      /* Weapon-Matched ADS Optics / Sights Overlay */
      .slmp-optic {
        position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%);
        pointer-events: none; z-index: 97; transition: opacity 0.09s ease;
        display: flex; align-items: center; justify-content: center;
      }
      .slmp-optic-tag {
        position: fixed; left: 50%; top: calc(50% + 54px); transform: translateX(-50%);
        font: 800 10px/1 ui-monospace, monospace; letter-spacing: 1.6px;
        color: rgba(226,232,240,0.75); text-shadow: 0 1px 4px rgba(0,0,0,0.95);
        white-space: nowrap;
      }
      .optic-holo-ring {
        width: 58px; height: 58px; border-radius: 50%;
        border: 2px dashed #4ade80; box-shadow: 0 0 10px rgba(74,222,128,0.65), inset 0 0 8px rgba(74,222,128,0.25);
        position: relative; display: flex; align-items: center; justify-content: center;
      }
      .optic-holo-dot { width: 4px; height: 4px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 8px #4ade80; }
      .optic-reddot {
        width: 82px; height: 64px; border-radius: 14px;
        border: 2px solid rgba(15,23,42,0.55); box-shadow: inset 0 0 18px rgba(56,189,248,0.12);
        display: flex; align-items: center; justify-content: center;
      }
      .optic-reddot-dot { width: 5px; height: 5px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 10px #ef4444, 0 0 3px #fff; }
      .optic-ak { display: flex; align-items: center; gap: 10px; }
      .optic-ak-wing { width: 16px; height: 4px; background: rgba(15,23,42,0.85); border-top: 1px solid rgba(255,255,255,0.4); }
      .optic-ak-post { width: 3px; height: 14px; background: #4ade80; box-shadow: 0 0 8px #4ade80; border-radius: 2px; transform: translateY(3px); }
      .optic-ghost {
        width: 68px; height: 68px; border-radius: 50%;
        border: 3px solid rgba(74,222,128,0.82); box-shadow: 0 0 10px rgba(0,0,0,0.9), 0 0 8px rgba(74,222,128,0.45);
        display: flex; align-items: center; justify-content: center;
      }
      .optic-ghost-bead { width: 5px; height: 5px; border-radius: 50%; background: #fde047; box-shadow: 0 0 8px #fde047; }
      .optic-3dot { display: flex; align-items: center; gap: 14px; }
      .optic-3dot span { width: 5px; height: 5px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 7px #4ade80; }
      .optic-3dot .center.deagle { background: #ef4444; box-shadow: 0 0 9px #ef4444; width: 6px; height: 6px; }
      .optic-3dot .side.deagle { background: #f8fafc; box-shadow: 0 0 5px #f8fafc; }
      .slmp-optic.is-acog {
        inset: 0; left: 0; top: 0; transform: none;
        background: radial-gradient(circle at center, transparent 27%, rgba(0,0,0,0.92) 42%);
      }
      .slmp-optic.is-acog .slmp-optic-tag { top: auto; bottom: 15%; }
      .optic-acog {
        position: relative; width: min(54vh, 54vw); height: min(54vh, 54vw); border-radius: 50%;
        border: 4px solid rgba(15,23,42,0.94);
        box-shadow: 0 0 0 2px rgba(100,116,139,0.35), inset 0 0 22px rgba(0,0,0,0.38);
        display: flex; align-items: center; justify-content: center;
      }
      .optic-acog-h { position: absolute; left: 6%; right: 6%; top: 50%; height: 1.5px; background: rgba(15,23,42,0.88); }
      .optic-acog-v { position: absolute; top: 51.5%; bottom: 8%; left: 50%; width: 1.5px; background: rgba(15,23,42,0.88); }
      .optic-acog-ticks { position: absolute; top: 53%; bottom: 18%; left: 50%; width: 22px; margin-left: -11px; background: repeating-linear-gradient(0deg, rgba(15,23,42,0.9) 0 1.5px, transparent 1.5px 18px); }
      .optic-acog-chev {
        position: relative; width: 12px; height: 12px; transform: rotate(45deg) translate(2px, 2px);
        border-top: 2.5px solid #4ade80; border-left: 2.5px solid #4ade80;
        filter: drop-shadow(0 0 7px #4ade80);
      }
      .optic-acog.red .optic-acog-chev {
        border-top-color: #ef4444; border-left-color: #ef4444;
        filter: drop-shadow(0 0 7px #ef4444);
      }

      /* Blood vignette & Kill Confirm Banner */
      .slmp-death-fx {
        position: fixed; inset: 0; pointer-events: none; z-index: 94;
        background: radial-gradient(circle at center, rgba(127,29,29,0.08) 38%, rgba(153,27,27,0.76) 100%);
        box-shadow: inset 0 0 120px rgba(220,38,38,0.65);
        animation: slmpPulseRed 1.2s ease-in-out infinite alternate;
      }
      @keyframes slmpPulseRed {
        from { opacity: 0.72; }
        to { opacity: 0.96; }
      }
      .slmp-kill-banner {
        position: fixed; left: 50%; top: 18%; transform: translateX(-50%); z-index: 99;
        pointer-events: none; padding: 8px 20px; border-radius: 999px;
        background: rgba(9,14,23,0.86); border: 1.5px solid #facc15;
        color: #f8fafc; font: 800 13px/1 ui-monospace, monospace; letter-spacing: 1px;
        box-shadow: 0 0 24px rgba(250,204,21,0.45);
      }
      .slmp-kill-banner b { color: #facc15; }
      .slmp-kill-banner span { color: #4ade80; margin-left: 8px; }

      .slmp-respawn { position: absolute; left: 50%; top: 44%; transform: translate(-50%, -50%); background: rgba(9, 14, 23, 0.9); border: 1.5px solid rgba(239,68,68,0.72); padding: 18px 32px; border-radius: 12px; text-align: center; color: #f8fafc; box-shadow: 0 18px 50px rgba(0,0,0,0.75); }
      .slmp-respawn h3 { margin: 0 0 6px; color: #f87171; font: 800 18px/1.2 ui-monospace, monospace; }
      .slmp-respawn .slmp-cd { margin-top: 8px; font: 800 26px/1 ui-monospace, monospace; color: #fb923c; }

      .slmp-board { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(90vw, 520px); background: rgba(9,14,23,0.92); border: 1px solid rgba(56,189,248,0.45); border-radius: 12px; padding: 18px; color: #f8fafc; }
      .slmp-board table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
      .slmp-board th, .slmp-board td { text-align: left; padding: 6px 8px; border-bottom: 1px solid rgba(148,163,184,0.15); }
      .slmp-board th { color: #94a3b8; font-size: 11px; text-transform: uppercase; }
    `;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // 8. Two-Side Base Spawns & 6 Articulated CS Operator Models
  // ---------------------------------------------------------------------------
  function buildTeamSpawnsFromList(rawList) {
    const valid = rawList.filter((s) => s && s.pos);
    if (valid.length === 0) {
      const fallback = { pos: new THREE.Vector3(0, 0, 4), yaw: 0 };
      teamSpawns = { blue: [fallback], red: [{ pos: new THREE.Vector3(0, 0, -4), yaw: Math.PI }], all: [fallback] };
      spawnPoints = teamSpawns.all;
      return;
    }

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let midX = 0, midZ = 0;
    for (const s of valid) {
      if (s.pos.x < minX) minX = s.pos.x;
      if (s.pos.x > maxX) maxX = s.pos.x;
      if (s.pos.z < minZ) minZ = s.pos.z;
      if (s.pos.z > maxZ) maxZ = s.pos.z;
      midX += s.pos.x;
      midZ += s.pos.z;
    }
    midX /= valid.length;
    midZ /= valid.length;

    const useX = (maxX - minX) >= (maxZ - minZ);
    const sorted = valid
      .map((s) => ({
        pos: s.pos.clone(),
        yaw: Math.atan2(-(midX - s.pos.x), -(midZ - s.pos.z))
      }))
      .sort((a, b) => (useX ? a.pos.x - b.pos.x : a.pos.z - b.pos.z));

    const half = Math.max(1, Math.floor(sorted.length / 2));
    const blue = sorted.slice(0, half);
    const red = sorted.slice(half);
    if (red.length === 0) {
      red.push({ pos: sorted[sorted.length - 1].pos.clone(), yaw: sorted[0].yaw + Math.PI });
    }
    teamSpawns = { blue, red, all: [...blue, ...red] };
    spawnPoints = teamSpawns.all;
  }

  function collectSpawnPoints() {
    const pts = [];
    if (G.level && G.level.playerStart && G.level.playerStart.pos) {
      pts.push({ pos: G.level.playerStart.pos.clone(), yaw: G.level.playerStart.yaw || 0 });
    }
    const raw = (G.level && G.level.enemySpawns) || [];
    for (const sp of raw) {
      if (sp && sp.type === 'ground' && sp.pos) {
        if (!pts.some((p) => p.pos.distanceTo(sp.pos) < 8)) {
          pts.push({ pos: sp.pos.clone(), yaw: Math.atan2(-sp.pos.x, -sp.pos.z) });
        }
      }
    }
    buildTeamSpawnsFromList(pts);
  }

  function getSpawnForPlayer(side, idx) {
    if (teamSpawns.all.length === 0) collectSpawnPoints();
    const list = side === 'red'
      ? (teamSpawns.red.length ? teamSpawns.red : teamSpawns.all)
      : (teamSpawns.blue.length ? teamSpawns.blue : teamSpawns.all);
    const s = list[Math.abs(idx || 0) % list.length];
    return { pos: s.pos.clone(), yaw: s.yaw };
  }

  function getSpawn(idx) {
    if (spawnPoints.length === 0) collectSpawnPoints();
    const s = spawnPoints[Math.abs(idx || 0) % spawnPoints.length];
    return { pos: s.pos.clone(), yaw: s.yaw };
  }

  let sharedPuffMat = null;
  function spawnDeathPuffs(worldPos, count = 10) {
    if (!G || !G.scene || !THREE) return;
    if (!sharedPuffGeo) sharedPuffGeo = new THREE.SphereGeometry(0.11, 7, 6);
    if (!sharedPuffMat) {
      sharedPuffMat = new THREE.MeshBasicMaterial({ color: 0x6b2121, transparent: true, opacity: 0.65, depthWrite: false });
    }
    const maxC = Math.min(count, 14);
    for (let i = 0; i < maxC; i++) {
      const m = new THREE.Mesh(sharedPuffGeo, sharedPuffMat);
      m.position.set(
        worldPos.x + (Math.random() - 0.5) * 0.45,
        worldPos.y + 0.6 + Math.random() * 0.65,
        worldPos.z + (Math.random() - 0.5) * 0.45
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 1.9;
      G.scene.add(m);
      deathPuffs.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 0.6 + Math.random() * 1.6,
        vz: Math.sin(ang) * spd,
        age: 0,
        life: 0.50 + Math.random() * 0.28,
        sharedMat: true
      });
    }
  }

  function updateDeathPuffs(dt) {
    for (let i = deathPuffs.length - 1; i >= 0; i--) {
      const pf = deathPuffs[i];
      pf.age += dt;
      if (pf.age >= pf.life) {
        G.scene.remove(pf.mesh);
        if (!pf.sharedMat && pf.mesh.material) pf.mesh.material.dispose();
        deathPuffs.splice(i, 1);
        continue;
      }
      pf.vy -= 4.2 * dt;
      pf.mesh.position.x += pf.vx * dt;
      pf.mesh.position.y += pf.vy * dt;
      pf.mesh.position.z += pf.vz * dt;
      const frac = 1 - pf.age / pf.life;
      pf.mesh.scale.setScalar(0.8 + (1 - frac) * 1.6);
      if (!pf.sharedMat && pf.mesh.material) pf.mesh.material.opacity = frac * 0.72;
    }
  }

  function upgradeOperatorToModel(entry) {
    const skinId = entry.skinId || (entry.team === 'red' ? 't_phoenix' : 'ct_gign');
    if (!soldierTemplate) {
      ensureOperatorModelLoaded(skinId);
      return;
    }
    const visualKey = `${skinId}|${entry.team || 'ffa'}`;
    if (entry.loadedSkinId === visualKey && entry.modelRoot) {
      syncRemoteWeaponMesh(entry);
      return;
    }

    if (entry.fallbackGroup) {
      entry.group.remove(entry.fallbackGroup);
      entry.fallbackGroup = null;
    }
    if (entry.modelRoot) {
      if (entry.mixer) entry.mixer.stopAllAction();
      entry.group.remove(entry.modelRoot);
      entry.modelRoot = null;
    }

    const cloneFn = window.__SaltlineGLTF && window.__SaltlineGLTF.cloneSkeleton;
    const model = cloneFn ? cloneFn(soldierTemplate.scene) : soldierTemplate.scene.clone(true);
    model.scale.setScalar(1.0);

    const preset = OPERATOR_TINTS[skinId] || (entry.team === 'red'
      ? { body: 0xe28a8a, visor: 0xef4444, visorInt: 1.8 }
      : entry.team === 'blue'
        ? { body: 0x7eaee6, visor: 0x0ea5e9, visorInt: 1.8 }
        : { body: 0xdcb87e, visor: 0xf97316, visorInt: 1.7 });

    const bones = {};
    model.traverse((obj) => {
      if (obj.isBone) {
        const bn = (obj.name || '').replace('mixamorig:', 'mixamorig');
        if (bn === 'mixamorigRightArm') bones.rArm = obj;
        else if (bn === 'mixamorigRightForeArm') bones.rForeArm = obj;
        else if (bn === 'mixamorigRightHand') bones.rHand = obj;
        else if (bn === 'mixamorigLeftArm') bones.lArm = obj;
        else if (bn === 'mixamorigLeftForeArm') bones.lForeArm = obj;
        else if (bn === 'mixamorigLeftHand') bones.lHand = obj;
        else if (bn === 'mixamorigHead') bones.head = obj;
      }
      if (obj.isMesh) {
        obj.layers.set(0);
        obj.frustumCulled = false;
        obj.castShadow = false;
        obj.receiveShadow = true;
        if (obj.material) {
          const mat = obj.material.clone();
          const mn = (mat.name || obj.name || '').toLowerCase();
          if (mn.includes('visor')) {
            mat.color.setHex(preset.visor);
            mat.emissive = new THREE.Color(preset.visor);
            mat.emissiveIntensity = preset.visorInt;
            mat.roughness = 0.14;
            mat.metalness = 0.85;
          } else {
            mat.color.setHex(preset.body);
            mat.roughness = Math.min(0.65, Math.max(0.38, mat.roughness || 0.52));
            mat.metalness = Math.min(0.55, Math.max(0.22, mat.metalness || 0.35));
            mat.envMapIntensity = 1.25;
          }
          obj.material = mat;
        }
      }
    });

    const mixer = new THREE.AnimationMixer(model);
    const clips = soldierTemplate.animations || [];
    const findClip = (nm) => clips.find((c) => c.name === nm) || clips[0];
    const idleClip = findClip('Idle');
    const walkClip = findClip('Walk');
    const runClip = findClip('Run');
    const actions = {
      idle: idleClip ? mixer.clipAction(idleClip) : null,
      walk: walkClip ? mixer.clipAction(walkClip) : null,
      run: runClip ? mixer.clipAction(runClip) : null
    };
    if (actions.idle) actions.idle.play();

    const weaponMount = new THREE.Group();
    weaponMount.name = 'tp_weapon_mount';
    // Attach directly to modelRoot (scale 1.0) so Mixamo's 0.01 bone scale never shrinks weapons!
    weaponMount.position.set(0.17, 1.30, -0.34);
    model.add(weaponMount);

    entry.pivots = null;
    entry.mixer = mixer;
    entry.actions = actions;
    entry.currentAnim = 'idle';
    entry.bones = bones;
    entry.headBone = bones.head || null;
    entry.weaponMount = weaponMount;
    entry.mountedWeaponId = '';
    entry.recoilKick = 0;
    entry.modelRoot = model;
    entry.loadedSkinId = visualKey;
    entry.group.add(model);
    syncRemoteWeaponMesh(entry, true);

    if (!entry.teamRing) {
      const teamColor = entry.team === 'blue' ? 0x38bdf8 : entry.team === 'red' ? 0xf43f5e : 0xfb923c;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.52, 24),
        new THREE.MeshBasicMaterial({ color: teamColor, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      entry.teamRing = ring;
      entry.group.add(ring);
    }
  }

  function createRemoteOperator(player) {
    const group = new THREE.Group();
    const fallbackGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.30, 0.96, 6, 12),
      new THREE.MeshStandardMaterial({ color: player.team === 'red' ? 0x7f1d1d : 0x1e3a5f, roughness: 0.55, metalness: 0.25 })
    );
    body.position.y = 0.95;
    fallbackGroup.add(body);
    group.add(fallbackGroup);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 76;
    const ctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(1.55, 0.46, 1);
    sprite.position.y = 2.18;
    group.add(sprite);

    const side = player.spawnSide || (player.team === 'red' ? 'red' : 'blue');
    const skinId = player.skinId || (side === 'red' ? 't_phoenix' : 'ct_gign');
    const sp = getSpawnForPlayer(side, player.spawnIdx);
    group.position.copy(sp.pos);
    G.scene.add(group);

    const entry = {
      id: player.id,
      name: player.name,
      team: player.team,
      spawnSide: side,
      skinId,
      loadedSkinId: '',
      hp: player.hp ?? 100,
      activeWeapon: player.activeWeapon || 'pac9',
      alive: player.alive !== false,
      dying: false,
      deathT: 0,
      deathFallDir: 1,
      walkPhase: Math.random() * Math.PI * 2,
      group,
      fallbackGroup,
      labelSprite: sprite,
      modelRoot: null,
      pivots: null,
      teamRing: null,
      canvas, ctx, tex, lastLabel: '',
      targetPos: sp.pos.clone(),
      targetYaw: sp.yaw,
      targetPitch: 0,
      crouch: false,
      speed: 0
    };
    upgradeOperatorToModel(entry);
    updateOperatorLabel(entry);
    return entry;
  }

  function updateOperatorLabel(entry) {
    const badge = OPERATOR_LABELS[entry.skinId] || 'OP';
    const key = `${entry.name}|${entry.hp}|${entry.team}|${badge}`;
    if (entry.lastLabel === key) return;
    entry.lastLabel = key;
    const { ctx, canvas } = entry;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(9, 14, 23, 0.84)';
    ctx.fillRect(10, 4, 236, 40);
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = entry.team === 'blue' ? '#7dd3fc' : entry.team === 'red' ? '#fda4af' : '#fed7aa';
    ctx.fillText(`${entry.name.slice(0, 10)} [${badge}]`, 128, 30);

    const ratio = Math.max(0, Math.min(1, entry.hp / 100));
    ctx.fillStyle = 'rgba(9, 14, 23, 0.9)';
    ctx.fillRect(36, 50, 184, 14);
    ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(38, 52, 180 * ratio, 10);
    entry.tex.needsUpdate = true;
  }

  function clearRemoteOperators() {
    for (const entry of remotePlayers.values()) {
      G.scene.remove(entry.group);
      entry.tex.dispose();
    }
    remotePlayers.clear();
  }

  function syncRemoteOperatorsFromRoom() {
    if (!currentRoom) return;
    const keep = new Set();
    for (const p of currentRoom.players) {
      if (p.id === myPlayerId) continue;
      keep.add(p.id);
      let entry = remotePlayers.get(p.id);
      if (!entry) {
        entry = createRemoteOperator(p);
        remotePlayers.set(p.id, entry);
      }
      entry.team = p.team;
      entry.spawnSide = p.spawnSide || (p.team === 'red' ? 'red' : 'blue');
      const nextSkin = p.skinId || (entry.spawnSide === 'red' ? 't_phoenix' : 'ct_gign');
      if (entry.skinId !== nextSkin) {
        entry.skinId = nextSkin;
        upgradeOperatorToModel(entry);
      }
      entry.hp = p.hp;
      entry.activeWeapon = p.activeWeapon || 'usp';
      syncRemoteWeaponMesh(entry);
      entry.alive = p.alive;
      if (p.alive) {
        entry.dying = false;
        entry.deathT = 0;
        entry.group.visible = true;
        if (entry.labelSprite) entry.labelSprite.visible = true;
        if (entry.modelRoot) {
          entry.modelRoot.rotation.x = 0;
          entry.modelRoot.position.y = 0;
        }
      } else if (!entry.dying) {
        entry.group.visible = false;
      }
      if (entry.teamRing) {
        entry.teamRing.material.color.setHex(
          entry.team === 'blue' ? 0x38bdf8 : entry.team === 'red' ? 0xf43f5e : 0xfb923c
        );
        entry.teamRing.visible = p.alive;
      }
      updateOperatorLabel(entry);
    }
    for (const [id, entry] of remotePlayers.entries()) {
      if (!keep.has(id)) {
        G.scene.remove(entry.group);
        entry.tex.dispose();
        remotePlayers.delete(id);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Zero-GC Raycast Hitbox & Frame Loop Hooks
  // ---------------------------------------------------------------------------
  function raySphereHit(origin, dir, cx, cy, cz, radius, maxDist) {
    const ocX = origin.x - cx;
    const ocY = origin.y - cy;
    const ocZ = origin.z - cz;
    const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0.1 || t > maxDist) return null;
    const px = origin.x + dir.x * t;
    const py = origin.y + dir.y * t;
    const pz = origin.z + dir.z * t;
    return {
      dist: t,
      px,
      py,
      pz,
      nx: (px - cx) / radius,
      ny: (py - cy) / radius,
      nz: (pz - cz) / radius
    };
  }

  function pvpRaycast(origin, dir, maxDist) {
    if (!mpActive || !currentRoom || currentRoom.status !== 'PLAYING') return null;
    const me = getMyPlayer();
    let best = null;
    let bestDist = maxDist;

    for (const entry of remotePlayers.values()) {
      if (!entry.alive) continue;
      if (currentRoom.mode === 'tdm' && me && entry.team === me.team) continue;

      const base = entry.group.position;
      const crouchOff = entry.crouch ? -0.45 : 0;

      const hHit = raySphereHit(origin, dir, base.x, base.y + 1.62 + crouchOff, base.z, 0.28, bestDist);
      if (hHit) { bestDist = hHit.dist; best = { entry, hit: hHit, part: 'weak' }; }

      const cHit = raySphereHit(origin, dir, base.x, base.y + 1.15 + crouchOff * 0.65, base.z, 0.42, bestDist);
      if (cHit) { bestDist = cHit.dist; best = { entry, hit: cHit, part: 'body' }; }

      const lHit = raySphereHit(origin, dir, base.x, base.y + 0.55, base.z, 0.38, bestDist);
      if (lHit) { bestDist = lHit.dist; best = { entry, hit: lHit, part: 'body' }; }
    }

    if (!best) return null;
    const { entry, hit, part } = best;
    return {
      dist: hit.dist,
      point: new THREE.Vector3(hit.px, hit.py, hit.pz),
      normal: new THREE.Vector3(hit.nx, hit.ny, hit.nz),
      part,
      enemy: {
        id: entry.id,
        damage(dmg) {
          const killed = entry.hp - dmg <= 0;
          if (socket) {
            socket.emit('sl:hit', {
              targetId: entry.id,
              dmg: Math.round(dmg),
              headshot: part === 'weak',
              fromX: G.player.pos.x,
              fromY: G.player.pos.y,
              fromZ: G.player.pos.z
            });
          }
          return killed;
        }
      }
    };
  }

  function installGlobalHooks() {
    if (!originalPlayerShot) originalPlayerShot = G.combat.playerShot.bind(G.combat);

    if (!fireHookInstalled) {
      fireHookInstalled = true;
      G.events.on('weapon:fire', () => {
        // Relay native PAC-9 shots in PvP
        if (!mpActive || !socket || !currentRoom || currentRoom.status !== 'PLAYING') return;
        const origin = G.player.eye;
        const dir = G.player.forward;
        const wall = G.physics.raycast(origin, dir, 220);
        const dist = wall ? wall.dist : 180;
        _scTarget.copy(origin).addScaledVector(dir, dist);
        socket.emit('sl:shoot', {
          ox: origin.x, oy: origin.y - 0.12, oz: origin.z,
          tx: _scTarget.x, ty: _scTarget.y, tz: _scTarget.z,
          weapon: getActiveWeaponId()
        });
      });

      G.events.on('enemy:hit', (ev) => {
        if (!mpActive && ev) showHitmarker(ev.part === 'weak');
      });

      G.events.on('quality:auto', () => {
        if (applyingQuality) return;
        const next = qualityMode === 'high' ? 'med' : 'fast';
        applyQualityMode(next);
      });

      G.events.on('player:dead', () => {
        qAdsToggle = false;
        awpZoomStage = 0;
        if (!mpActive) return;
        closeBuyMenu();
        if (G.game && G.game.menus && origMenusShow) {
          origMenusShow('none');
        }
        startLocalDeathCam(localDeathState.killerPos);
      });
    }

    if (!origMenusShow && G.game && G.game.menus && typeof G.game.menus.show === 'function') {
      origMenusShow = G.game.menus.show.bind(G.game.menus);
      G.game.menus.show = (screen) => {
        if (mpActive && (screen === 'dead' || screen === 'win')) {
          return origMenusShow('none');
        }
        if (screen === 'paused') syncPauseMenuButtons();
        return origMenusShow(screen);
      };
      syncPauseMenuButtons();
    }

    if (!animHookInstalled) {
      animHookInstalled = true;
      // Disable automatic health regeneration completely (CS rules: fixed 100 HP, damage stays until 0 = dead)
      if (G.player && G.player.tuning) {
        G.player.tuning.regenRate = 0;
        G.player.tuning.regenDelay = 999999;
      }
      // Calibrate native PAC-9 (41) recoil to realistic 5.56 carbine level (between M4A1-S and AK-47)
      if (G.player && typeof G.player.addRecoil === 'function' && !G.player.__slmpRecoilHooked) {
        G.player.__slmpRecoilHooked = true;
        const origAddRecoil = G.player.addRecoil.bind(G.player);
        G.player.addRecoil = (pitch = 0, yaw = 0) => {
          if (getActiveWeaponId() === 'pac9') {
            return origAddRecoil(pitch * 1.28, yaw * 1.25);
          }
          return origAddRecoil(pitch, yaw);
        };
      }
      // Hook G.input.update for MacBook Trackpad smoothing, keyboard fire, auto-sprint, and smooth ADS!
      if (G.input && typeof G.input.update === 'function') {
        const origInputUpdate = G.input.update.bind(G.input);
        G.input.update = (dt) => {
          const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));
          const preDx = G.input.look ? G.input.look.dx : 0;
          const preDy = G.input.look ? G.input.look.dy : 0;
          origInputUpdate(dt);

          const w = getActiveWeaponDef();
          if (G.player) {
            G.player.moveSpeedMul = getWeaponMoveMul(w);
          }

          if (buyMenuOpen) {
            G.input.fire = false;
            G.input.ads = false;
            if (G.input.look) {
              G.input.look.dx = 0;
              G.input.look.dy = 0;
            }
            tpSmoothDx = 0;
            tpSmoothDy = 0;
            rawAdsHeld = false;
            return;
          }

          // Keyboard fire (F or Mac Option/AltLeft) for zero-click-jerk Trackpad shooting!
          if (kbFireHeld && G.player && G.player.alive) {
            G.input.fire = true;
          }

          // MacBook Mode Auto-Sprint: W runs fast by default, hold Shift for quiet tactical walk
          if (macTrackpadMode && G.player && G.player.alive) {
            if (G.input.move && G.input.move.y > 0.2 && !rawShiftHeld && !G.input.crouch && !G.input.fire && !qAdsToggle && !rawAdsHeld) {
              G.input.sprint = true;
            } else if (rawShiftHeld) {
              G.input.sprint = false;
            }
          }

          rawAdsHeld = Boolean(G.input.ads);
          if (w && (w.melee || w.grenadeType || (w.scope && awpZoomStage === 0))) {
            G.input.ads = false;
          } else if (qAdsToggle && G.player && G.player.alive && !buyMenuOpen && customReloadT < 0) {
            G.input.ads = true;
          }

          // Trackpad Dual-Zone Aim Curve + Micro-Smoothing + ADS turn precision scaling
          if (G.input.look) {
            let mouseDx = preDx;
            let mouseDy = preDy;
            const kbDx = G.input.look.dx - preDx;
            const kbDy = G.input.look.dy - preDy;

            if (macTrackpadMode) {
              // Filter sudden macOS pointer-lock delta spikes
              if (Math.abs(mouseDx) > 0.35 || Math.abs(mouseDy) > 0.35) {
                mouseDx = 0;
                mouseDy = 0;
              } else {
                const mag = Math.hypot(mouseDx, mouseDy);
                let curve = 1.0;
                if (mag > 0.00001) {
                  if (mag < 0.012) {
                    // Micro-precision zone: gentler movement for headshots
                    curve = 0.72 + (mag / 0.012) * 0.16;
                  } else if (mag < 0.045) {
                    curve = 0.88 + ((mag - 0.012) / 0.033) * 0.22;
                  } else {
                    // Fast swipe boost: easy 180-degree turns in one Trackpad swipe
                    curve = Math.min(1.62, 1.10 + (mag - 0.045) * 6.5);
                  }
                }
                const targetDx = mouseDx * curve;
                const targetDy = mouseDy * curve * 0.88; // Slight vertical stability on Trackpad
                // Instant response for flicks, light micro-smoothing for slow precision glides
                const blend = mag > 0.025 ? 1.0 : (1 - Math.exp(-38 * safeDt));
                tpSmoothDx += (targetDx - tpSmoothDx) * blend;
                tpSmoothDy += (targetDy - tpSmoothDy) * blend;
                if (mag === 0 && Math.abs(tpSmoothDx) + Math.abs(tpSmoothDy) < 0.00015) {
                  tpSmoothDx = 0;
                  tpSmoothDy = 0;
                }
                mouseDx = tpSmoothDx;
                mouseDy = tpSmoothDy;
              }
            }

            const adsVal = G.player ? (G.player.ads || 0) : 0;
            const aiming = Boolean(G.input.ads || adsVal > 0.25 || awpZoomStage > 0);
            if (aiming) {
              const engineScale = Math.max(0.2, 1 - 0.4 * adsVal);
              let kbTarget = 0.35;
              let mouseTarget = macTrackpadMode ? 0.52 : null;
              if (w && w.scope && awpZoomStage >= 2) {
                kbTarget = 0.09;
                mouseTarget = 0.14;
              } else if (w && w.scope && awpZoomStage === 1) {
                kbTarget = 0.15;
                mouseTarget = 0.24;
              } else if (w && w.opticType === 'acog') {
                kbTarget = 0.28;
                mouseTarget = 0.40;
              }
              const kbMul = Math.min(1, kbTarget / engineScale);
              const mouseMul = mouseTarget !== null ? Math.min(1, mouseTarget / engineScale) : 1;
              G.input.look.dx = mouseDx * mouseMul + kbDx * kbMul;
              G.input.look.dy = mouseDy * mouseMul + kbDy * kbMul;
            } else {
              G.input.look.dx = mouseDx + kbDx;
              G.input.look.dy = mouseDy + kbDy;
            }
          }
        };
      }
      const origFrame = G.render.frame.bind(G.render);
      G.render.frame = (dt) => {
        const safeDt = dt || 0.016;
        if (mpActive) {
          updateRemoteOperators(safeDt);
          updateRadar(safeDt);
        }
        updateDeathPuffs(safeDt);
        if (killBannerTimer > 0) {
          killBannerTimer = Math.max(0, killBannerTimer - safeDt);
          if (killBannerTimer <= 0 && killBannerEl) killBannerEl.classList.add('slmp-hidden');
        }
        updateAwpScope();
        syncActiveWeaponViewmodel();
        stepCustomWeapon(safeDt);
        updateGrenades(safeDt);
        updateWeaponOptic();
        updateCrosshair(safeDt);
        const out = origFrame(dt);
        if (localDeathState.active) {
          updateLocalDeathCam(safeDt);
        }
        return out;
      };
    }
  }

  function startLocalDeathCam(killerPos) {
    if (!localDeathState.active && G && G.camera) {
      localDeathState.active = true;
      localDeathState.t = 0;
      localDeathState.startY = G.camera.position.y;
      localDeathState.startYaw = G.camera.rotation.y;
      localDeathState.startPitch = G.camera.rotation.x;
      playDeathThump();
    }
    if (killerPos) localDeathState.killerPos = killerPos;
    if (deathFxEl) deathFxEl.classList.remove('slmp-hidden');
  }

  let spectateTargetId = null;
  let radarCanvas = null;
  let radarCtx = null;
  let radarAccum = 0;

  function pickSpectateTarget(cycleNext = false) {
    if (!currentRoom || !Array.isArray(currentRoom.players)) return null;
    const me = getMyPlayer();
    const candidates = [];
    for (const p of currentRoom.players) {
      if (p.id === myPlayerId || !p.alive) continue;
      if (!remotePlayers.has(p.id)) continue;
      if (currentRoom.mode === 'tdm' && me && p.team !== me.team) continue;
      candidates.push(p.id);
    }
    if (candidates.length === 0) {
      // Fallback: spectate any alive player if all teammates are dead
      for (const p of currentRoom.players) {
        if (p.id !== myPlayerId && p.alive && remotePlayers.has(p.id)) candidates.push(p.id);
      }
    }
    if (candidates.length === 0) { spectateTargetId = null; return null; }
    if (!cycleNext && spectateTargetId && candidates.includes(spectateTargetId)) return spectateTargetId;
    const curIdx = candidates.indexOf(spectateTargetId);
    spectateTargetId = candidates[(curIdx + 1) % candidates.length];
    return spectateTargetId;
  }

  function clearLocalDeathCam() {
    localDeathState.active = false;
    localDeathState.t = 0;
    localDeathState.killerPos = null;
    spectateTargetId = null;
    if (localDeathTimer) {
      clearInterval(localDeathTimer);
      localDeathTimer = null;
    }
    if (deathFxEl) deathFxEl.classList.add('slmp-hidden');
    if (G && G.camera) {
      G.camera.rotation.z = 0;
    }
  }

  function updateLocalDeathCam(dt) {
    if (!G || !G.camera) return;
    localDeathState.t += dt;
    // After 1.5s death collapse, switch smoothly to Teammate Spectate Camera!
    if (mpActive && localDeathState.t >= 1.5) {
      const tid = pickSpectateTarget(false);
      const entry = tid ? remotePlayers.get(tid) : null;
      if (entry && entry.alive) {
        const yaw = entry.group.rotation.y || 0;
        const backX = Math.sin(yaw) * 2.8;
        const backZ = Math.cos(yaw) * 2.8;
        const tx = entry.group.position.x + backX;
        const ty = entry.group.position.y + 2.15;
        const tz = entry.group.position.z + backZ;
        G.camera.position.lerp(_scOrigin.set(tx, ty, tz), Math.min(1, dt * 8));
        G.camera.rotation.z = 0;
        G.camera.lookAt(entry.group.position.x, entry.group.position.y + 1.45, entry.group.position.z);
        if (respawnEl && !respawnEl.classList.contains('slmp-hidden') && currentRoom && currentRoom.roundState === 'ACTIVE') {
          const sig = `spec|${entry.id}|${entry.hp}`;
          if (respawnEl.dataset.specSig !== sig) {
            respawnEl.dataset.specSig = sig;
            respawnEl.innerHTML = `
              <h3 style="color:#38bdf8">🎥 ĐANG THEO DÕI: ${entry.name} (❤️ ${entry.hp ?? 100} HP)</h3>
              <div class="slmp-muted">Chờ hết Round ${currentRoom.round || 1} để hồi sinh • Nhấn <b>[Space]</b> đổi góc nhìn</div>
            `;
          }
        }
        return;
      }
    }
    const prog = Math.min(1, localDeathState.t / 0.55);
    const ease = 1 - Math.pow(1 - prog, 3);
    G.camera.position.y = localDeathState.startY - ease * 0.85;
    G.camera.rotation.z = ease * 0.38; // ~22 deg dramatic collapse roll
    G.camera.rotation.x = Math.min(0.45, localDeathState.startPitch + ease * 0.24);
    if (localDeathState.killerPos && G.camera.position) {
      const dx = localDeathState.killerPos.x - G.camera.position.x;
      const dz = localDeathState.killerPos.z - G.camera.position.z;
      const targetYaw = Math.atan2(-dx, -dz);
      let diff = targetYaw - localDeathState.startYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      G.camera.rotation.y = localDeathState.startYaw + diff * Math.min(1, localDeathState.t * 1.4) * 0.55;
    }
  }

  let lastSentState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, at: 0 };
  function activatePvpHooks() {
    if (!originalEnemySpawn) originalEnemySpawn = G.enemies.spawn;
    if (!originalEnemyRaycast) originalEnemyRaycast = G.enemies.raycast;
    installGlobalHooks();

    G.enemies.clear();
    G.enemies.spawn = () => null;
    G.enemies.raycast = pvpRaycast;

    if (!stateSendTimer) {
      stateSendTimer = setInterval(() => {
        if (!mpActive || !socket || !currentRoom || currentRoom.status !== 'PLAYING' || !G.player || !G.player.alive) return;
        const px = G.player.pos.x, py = G.player.pos.y, pz = G.player.pos.z;
        const pyaw = G.player.yaw, ppitch = G.player.pitch;
        const curWeapon = getActiveWeaponId();
        const now = performance.now();
        const moved = Math.abs(px - lastSentState.x) + Math.abs(py - lastSentState.y) + Math.abs(pz - lastSentState.z) > 0.015
          || Math.abs(pyaw - lastSentState.yaw) + Math.abs(ppitch - lastSentState.pitch) > 0.012
          || curWeapon !== lastSentState.weapon;
        // Network optimization: 30Hz while moving/aiming/switching weapons, 4Hz heartbeat while standing still
        if (!moved && now - lastSentState.at < 250) return;
        lastSentState = { x: px, y: py, z: pz, yaw: pyaw, pitch: ppitch, weapon: curWeapon, at: now };
        socket.emit('sl:state', {
          x: px, y: py, z: pz,
          yaw: pyaw, pitch: ppitch,
          crouch: G.player.crouching, ads: G.player.ads > 0.3 || awpZoomStage > 0, speed: G.player.speed,
          weapon: curWeapon
        });
      }, 33);
    }
  }

  function deactivatePvpHooks() {
    mpActive = false;
    closeBuyMenu();
    clearLocalDeathCam();
    if (window.__SaltlineItaly && window.__SaltlineItaly.isActive()) {
      window.__SaltlineItaly.deactivate(G);
      collectSpawnPoints();
    }
    if (originalEnemySpawn) G.enemies.spawn = originalEnemySpawn;
    if (originalEnemyRaycast) G.enemies.raycast = originalEnemyRaycast;
    clearRemoteOperators();
    if (stateSendTimer) {
      clearInterval(stateSendTimer);
      stateSendTimer = null;
    }
    awpZoomStage = 0;
    awpScoped = false;
    qAdsToggle = false;
    if (scopeEl) scopeEl.classList.add('slmp-hidden');
    if (opticEl) opticEl.classList.add('slmp-hidden');
    syncActiveWeaponViewmodel(true);
  }

  function updateCrosshair(dt) {
    if (!chEl || !G || !G.player) return;
    const wId = getActiveWeaponId();
    const isAdsNow = (G.player.ads || 0) > 0.42 || qAdsToggle;
    const show = Boolean(
      (mpActive ? (currentRoom && currentRoom.status === 'PLAYING') : wId !== 'pac9') &&
      G.player.alive && !awpScoped && !buyMenuOpen && !isAdsNow
    );
    chEl.classList.toggle('slmp-hidden', !show);
    if (!show) return;

    chEl.classList.toggle('shotgun', wId === 'm3');
    chEl.classList.toggle('sniper', wId === 'awp');

    chBloom = Math.max(0, chBloom - dt * 28);
    const moveGap = Math.min(10, (G.player.speed || 0) * 1.4);
    const gap = Math.max(3, Math.round(5 + moveGap + chBloom));
    if (gap !== lastChGap) {
      lastChGap = gap;
      chEl.style.setProperty('--gap', gap + 'px');
    }
  }

  function updateWeaponOptic() {
    if (!opticEl || !G || !G.player) return;
    const w = getActiveWeaponDef();
    const adsVal = G.player.ads || 0;
    // Non-ACOG, non-sniper weapons now use PAC-9's native 3D parallax holographic reticle!
    // Only show the 2D ACOG scope overlay for AUG & SG553 (when pac9HoloReticle exists).
    const use2dOptic = pac9HoloReticle
      ? w.opticType === 'acog'
      : (w.opticType && w.opticType !== 'native' && w.opticType !== 'sniper');
    const show = Boolean(
      G.player.alive && !awpScoped && !buyMenuOpen && adsVal > 0.28 && use2dOptic
    );
    opticEl.classList.toggle('slmp-hidden', !show);
    if (!show) {
      opticEl.classList.remove('is-acog');
      if (opticEl.style.transform) opticEl.style.transform = '';
      return;
    }
    opticEl.classList.toggle('is-acog', w.opticType === 'acog');
    opticEl.style.opacity = String(Math.min(1, (adsVal - 0.24) * 2.4));
    const sig = `${w.id}|${w.opticType}`;
    if (sig !== currentOpticSig) {
      currentOpticSig = sig;
      if (w.opticType === 'holo') {
        opticEl.innerHTML = '<div class="optic-holo-ring"><span class="optic-holo-dot"></span></div><div class="slmp-optic-tag">EOTech HOLO • Q</div>';
      } else if (w.opticType === 'reddot') {
        opticEl.innerHTML = '<div class="optic-reddot"><span class="optic-reddot-dot"></span></div><div class="slmp-optic-tag">RED-DOT RMR • Q</div>';
      } else if (w.opticType === 'iron_ak') {
        opticEl.innerHTML = `<div class="optic-ak"><span class="optic-ak-wing"></span><span class="optic-ak-post"></span><span class="optic-ak-wing"></span></div><div class="slmp-optic-tag">${w.id.toUpperCase()} IRON SIGHT • Q</div>`;
      } else if (w.opticType === 'ghost_ring') {
        opticEl.innerHTML = '<div class="optic-ghost"><span class="optic-ghost-bead"></span></div><div class="slmp-optic-tag">GHOST RING • M3</div>';
      } else if (w.opticType === 'iron_pistol') {
        const cls = w.id === 'deagle' ? 'deagle' : 'usp';
        opticEl.innerHTML = `<div class="optic-3dot"><span class="side ${cls}"></span><span class="center ${cls}"></span><span class="side ${cls}"></span></div><div class="slmp-optic-tag">TRITIUM 3-DOT • ${w.id.toUpperCase()}</div>`;
      } else if (w.opticType === 'acog') {
        const redCls = w.opticColor === '#ef4444' ? 'red' : '';
        opticEl.innerHTML = `<div class="optic-acog ${redCls}"><span class="optic-acog-h"></span><span class="optic-acog-v"></span><span class="optic-acog-ticks"></span><span class="optic-acog-chev"></span></div><div class="slmp-optic-tag">${w.id.toUpperCase()} ACOG 2.0× • Q</div>`;
      }
    }
  }

  let lastScopeTagSig = '';
  function updateAwpScope() {
    if (!scopeEl || !G || !G.player) return;
    const w = getActiveWeaponDef();
    const shouldScope = Boolean(w.scope && awpZoomStage > 0 && G.player.alive && !buyMenuOpen);
    if (shouldScope !== awpScoped) {
      awpScoped = shouldScope;
      scopeEl.classList.toggle('slmp-hidden', !awpScoped);
      syncActiveWeaponViewmodel(true);
    }
    if (awpScoped) {
      const tagSig = `${w.id}|${awpZoomStage}`;
      if (tagSig !== lastScopeTagSig) {
        lastScopeTagSig = tagSig;
        const tag = scopeEl.querySelector('.slmp-scope-tag');
        if (tag) {
          if (w.id === 'ssg08') {
            tag.textContent = awpZoomStage === 2 ? 'SSG 08 SCOUT • 7.0× OPTIC [Q]' : 'SSG 08 SCOUT • 3.5× OPTIC [Q]';
          } else {
            tag.textContent = awpZoomStage === 2 ? 'AWP MAGNUM • 8.0× OPTIC [Q]' : 'AWP MAGNUM • 4.0× OPTIC [Q]';
          }
        }
      }
    }
    if (G.camera) {
      const adsNow = (G.player.ads || 0) > 0.35 || qAdsToggle;
      let targetFov = G.player.baseFov || 75;
      if (shouldScope) {
        targetFov = w.id === 'ssg08' ? (awpZoomStage === 2 ? 14 : 26) : (awpZoomStage === 2 ? 11 : 22);
      } else if (adsNow && !w.scope && w.adsFov) {
        targetFov = w.adsFov;
      }
      const diff = targetFov - G.camera.fov;
      if (Math.abs(diff) > 0.15) {
        G.camera.fov = shouldScope ? targetFov : (G.camera.fov + diff * 0.28);
        G.camera.updateProjectionMatrix();
      }
    }
  }

  function playRemoteFootstep3d(worldPos) {
    const ctx = ensureAudio();
    if (!ctx || !sharedNoiseBuf || !G || !G.camera) return;
    const camPos = G.camera.position;
    const dx = worldPos.x - camPos.x;
    const dy = worldPos.y - camPos.y;
    const dz = worldPos.z - camPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 20 || dist < 0.2) return;
    const att = Math.pow(1 - dist / 20, 1.5);
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = sharedNoiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(280 + Math.random() * 90, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    if (ctx.createStereoPanner) {
      const yaw = (G.player && G.player.yaw) || 0;
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const pan = Math.max(-0.95, Math.min(0.95, (dx * rightX + dz * rightZ) / Math.max(1, dist)));
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, now);
      src.connect(lp).connect(g).connect(panner).connect(ctx.destination);
    } else {
      src.connect(lp).connect(g).connect(ctx.destination);
    }
    src.start(now);
    src.stop(now + 0.095);
  }

  function updateRadar(dt) {
    if (!radarCtx || !mpActive || !currentRoom || !G || !G.player) return;
    radarAccum += dt;
    if (radarAccum < 0.065) return; // ~15 Hz for zero CPU overhead
    radarAccum = 0;

    const ctx = radarCtx;
    const W = 132, R = 66, range = 34; // 34m radar radius
    ctx.clearRect(0, 0, W, W);

    // Subtle tactical radar rings & crosshair
    ctx.strokeStyle = 'rgba(56,189,248,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(R, R, R * 0.45, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(R, R, R * 0.85, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(R, 4); ctx.lineTo(R, W - 4); ctx.moveTo(4, R); ctx.lineTo(W - 4, R); ctx.stroke();

    // Forward FOV cone
    ctx.fillStyle = 'rgba(56,189,248,0.10)';
    ctx.beginPath(); ctx.moveTo(R, R); ctx.arc(R, R, R - 2, -Math.PI * 0.72, -Math.PI * 0.28); ctx.closePath(); ctx.fill();

    const myPos = G.player.pos;
    const yaw = G.player.yaw || 0;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const me = getMyPlayer();
    const now = performance.now();

    const project = (wx, wz) => {
      const dx = wx - myPos.x;
      const dz = wz - myPos.z;
      // Rotate into player-facing coordinates (+up = -Z forward)
      const rx = dx * cosY - dz * sinY;
      const ry = dx * sinY + dz * cosY;
      let px = (rx / range) * (R - 8);
      let py = (ry / range) * (R - 8);
      const d = Math.hypot(px, py);
      if (d > R - 7) { px = (px / d) * (R - 7); py = (py / d) * (R - 7); }
      return [R + px, R + py];
    };

    // Plot remote players (teammates always visible; enemies ping red for 2.5s when firing!)
    for (const e of remotePlayers.values()) {
      if (!e.alive) continue;
      const isMate = currentRoom.mode === 'tdm' && me && e.team === me.team;
      const recentShot = e.lastShotAt && (now - e.lastShotAt) < 2500;
      if (!isMate && !recentShot) continue;
      const [x, y] = project(e.group.position.x, e.group.position.z);
      ctx.fillStyle = isMate ? '#38bdf8' : '#ef4444';
      ctx.beginPath();
      ctx.arc(x, y, isMate ? 4.2 : 4.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Plot active thrown grenades (yellow)
    for (const gr of activeGrenades) {
      const [x, y] = project(gr.pos.x, gr.pos.z);
      ctx.fillStyle = gr.type === 'flash' ? '#e2e8f0' : '#facc15';
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
    }

    // Self arrow at center
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.moveTo(R, R - 6); ctx.lineTo(R - 4.5, R + 5); ctx.lineTo(R, R + 2.5); ctx.lineTo(R + 4.5, R + 5);
    ctx.closePath();
    ctx.fill();
  }

  function updateRemoteOperators(dt) {
    const k = 1 - Math.exp(-18 * dt);
    const kRot = 1 - Math.exp(-22 * dt);
    const tNow = performance.now() * 0.001;
    for (const e of remotePlayers.values()) {
      // Tactical collapse death animation (no robot explosion!)
      if (e.dying) {
        e.deathT += dt;
        const fall = Math.min(1, e.deathT / 0.42);
        const ease = 1 - Math.pow(1 - fall, 3);
        if (e.modelRoot) {
          e.modelRoot.rotation.x = ease * (Math.PI / 2) * e.deathFallDir;
          e.modelRoot.position.y = ease * 0.14;
        }
        if (e.labelSprite) e.labelSprite.visible = false;
        if (e.teamRing) e.teamRing.visible = false;
        if (e.deathT >= 2.6) {
          e.group.visible = false;
        }
        continue;
      }
      if (!e.alive) continue;

      // Subtle dead-reckoning extrapolation (clamped to 45ms) for silky 60/120Hz motion
      if (e.velEst && e.lastStateAt) {
        const age = Math.min(0.045, (tNow - e.lastStateAt));
        _scTarget.set(
          e.targetPos.x + e.velEst.x * age,
          e.targetPos.y + e.velEst.y * age,
          e.targetPos.z + e.velEst.z * age
        );
        e.group.position.lerp(_scTarget, k);
      } else {
        e.group.position.lerp(e.targetPos, k);
      }

      let diff = e.targetYaw - e.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      e.group.rotation.y += diff * kRot;

      const spd = e.speed || 0;
      // 3D positional footsteps when opponent/teammate runs uncrouched
      if (!e.crouch && spd > 1.6) {
        e.stepAccum = (e.stepAccum || 0) + dt * spd;
        if (e.stepAccum >= 2.2) {
          e.stepAccum = 0;
          playRemoteFootstep3d(e.group.position);
        }
      }

      if (e.mixer && e.actions) {
        const nextAnim = spd < 0.35 ? 'idle' : (spd < 4.2 ? 'walk' : 'run');
        if (nextAnim !== e.currentAnim && e.actions[nextAnim]) {
          const prevAct = e.actions[e.currentAnim];
          const nextAct = e.actions[nextAnim];
          nextAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          if (prevAct) prevAct.crossFadeTo(nextAct, 0.16, false);
          e.currentAnim = nextAnim;
        }
        if (e.currentAnim === 'walk' && e.actions.walk) {
          e.actions.walk.timeScale = Math.max(0.7, Math.min(1.5, spd / 2.6));
        } else if (e.currentAnim === 'run' && e.actions.run) {
          e.actions.run.timeScale = Math.max(0.85, Math.min(1.45, spd / 5.4));
        }
        e.mixer.update(dt);
        if (e.recoilKick > 0) e.recoilKick = Math.max(0, e.recoilKick - dt * 8);
        if (e.headBone) {
          e.headBone.rotation.x += Math.max(-0.45, Math.min(0.45, -(e.targetPitch || 0) * 0.55));
        }
        if (e.modelRoot) {
          const targetScaleY = e.crouch ? 0.74 : 1.0;
          e.modelRoot.scale.y += (targetScaleY - e.modelRoot.scale.y) * k;
        }
        applyRemoteWeaponPose(e);
      } else if (e.modelRoot) {
        const targetScaleY = e.crouch ? 0.72 : 1.0;
        e.modelRoot.scale.y += (targetScaleY - e.modelRoot.scale.y) * k;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 10. Socket.IO Connection & Match Lifecycle
  // ---------------------------------------------------------------------------
  function ensureSocket() {
    if (socket) return socket;
    socket = window.io();

    socket.on('sl:room_update', (room) => {
      currentRoom = room;
      if (mpActive) {
        syncRemoteOperatorsFromRoom();
        updateHudBar();
        updateEconAndArsenal();
        renderScoreboard();
        if (buyMenuOpen) renderBuyMenu();
      }
      renderLobby();
    });

    socket.on('sl:match_start', async (room) => {
      currentRoom = room;
      mpActive = true;
      localHeldGrenade = null;
      grenadeCharging = false;
      grenadeChargeT = 0;
      resetAllWeaponAmmo();
      activatePvpHooks();
      closeLobby();
      closeBuyMenu();
      hideEndOverlay();
      hideRespawnBanner();

      const isGlbMap = room.mapId === 'cs_italy' || room.mapId === 'cs_minecraft';
      if (isGlbMap && window.__SaltlineMaps) {
        if (G.hud && G.hud.message) G.hud.message(`Đang tải bản đồ ${room.mapId}.glb...`, 4);
        try {
          const mapSpawns = await window.__SaltlineMaps.activate(G, room.mapId);
          if (mapSpawns && mapSpawns.blue && mapSpawns.red) {
            teamSpawns = { blue: mapSpawns.blue, red: mapSpawns.red, all: mapSpawns };
            spawnPoints = mapSpawns;
          } else {
            buildTeamSpawnsFromList(mapSpawns || []);
          }
          applyQualityMode(qualityMode);
        } catch (err) {
          console.error('[Saltline MP] Failed to load GLB map:', room.mapId, err);
          collectSpawnPoints();
        }
      } else {
        if (window.__SaltlineMaps && window.__SaltlineMaps.isActive()) {
          window.__SaltlineMaps.deactivate(G);
          applyQualityMode(qualityMode);
        }
        collectSpawnPoints();
      }

      clearLocalDeathCam();
      G.game.start({ skipIntro: true, quick: true });
      G.enemies.clear();

      const me = getMyPlayer();
      const mySide = (me && me.spawnSide) || (me && me.team === 'red' ? 'red' : 'blue');
      const sp = getSpawnForPlayer(mySide, me ? me.spawnIdx : 0);
      G.player.reset(sp);
      if (G.weapon && G.weapon.reset) G.weapon.reset();
      if (G.hud) {
        G.hud.setMarkers && G.hud.setMarkers([]);
        const mLabel = room.mapId === 'cs_italy' ? 'cs_italy (CS 1.6)' : (room.mapId === 'cs_minecraft' ? 'Minecraft DM' : 'Berth 4');
        const sLabel = mySide === 'red' ? 'Căn cứ ĐỘI B (ĐỎ)' : 'Căn cứ ĐỘI A (XANH)';
        G.hud.setObjective && G.hud.setObjective(`${mLabel} • ${sLabel} • [B] 16 Súng • [Giữ Q] Ngắm • [R] Nạp • [G] Đồ họa`);
      }

      syncRemoteOperatorsFromRoom();
      syncActiveWeaponViewmodel(true);
      showHud(true);
      updateHudBar(true);
      updateEconAndArsenal(true);
      if (G.input && G.input.requestLock) G.input.requestLock();
    });

    socket.on('sl:tick', ({ timeLeft, round, scores }) => {
      if (!currentRoom) return;
      currentRoom.timeLeft = timeLeft;
      if (round !== undefined) currentRoom.round = round;
      currentRoom.scores = scores;
      updateHudBar();
    });

    socket.on('sl:p_state', (st) => {
      const entry = remotePlayers.get(st.id);
      if (!entry) return;
      const nowSec = performance.now() * 0.001;
      const dtState = entry.lastStateAt ? (nowSec - entry.lastStateAt) : 0;
      if (dtState > 0.008 && dtState < 0.25) {
        if (!entry.velEst) entry.velEst = { x: 0, y: 0, z: 0 };
        const vx = (st.x - entry.targetPos.x) / dtState;
        const vy = (st.y - entry.targetPos.y) / dtState;
        const vz = (st.z - entry.targetPos.z) / dtState;
        const spd2 = vx * vx + vz * vz;
        if (spd2 < 120) {
          entry.velEst.x = vx;
          entry.velEst.y = Math.max(-12, Math.min(12, vy));
          entry.velEst.z = vz;
        } else {
          entry.velEst.x = entry.velEst.y = entry.velEst.z = 0;
        }
      } else if (entry.velEst) {
        entry.velEst.x = entry.velEst.y = entry.velEst.z = 0;
      }
      entry.lastStateAt = nowSec;
      entry.targetPos.set(st.x, st.y, st.z);
      entry.targetYaw = st.yaw;
      entry.targetPitch = st.pitch || 0;
      entry.crouch = st.crouch;
      entry.speed = st.speed || 0;
      if (st.weapon && entry.activeWeapon !== st.weapon) {
        entry.activeWeapon = st.weapon;
        syncRemoteWeaponMesh(entry);
      }
    });

    socket.on('sl:p_shoot', (sh) => {
      if (!mpActive || !G.fx) return;
      const shooterEntry = remotePlayers.get(sh.id);
      if (shooterEntry) {
        shooterEntry.lastShotAt = performance.now();
        shooterEntry.recoilKick = 1.0;
        if (sh.weapon && shooterEntry.activeWeapon !== sh.weapon) {
          shooterEntry.activeWeapon = sh.weapon;
          syncRemoteWeaponMesh(shooterEntry);
        }
      }
      const from = _scOrigin.set(sh.ox, sh.oy, sh.oz);
      const to = _scTarget.set(sh.tx, sh.ty, sh.tz);
      _scDir.copy(to).sub(from).normalize();
      try {
        G.fx.tracer && G.fx.tracer(from, to);
        G.fx.muzzleFlash && G.fx.muzzleFlash(from, _scDir);
        const wDef = WEAPONS[sh.weapon] || WEAPONS.pac9;
        playWeaponShotSound(wDef.soundClass, from);
      } catch { /* ignore */ }
    });

    socket.on('sl:p_damaged', (ev) => {
      if (!mpActive) return;
      if (ev.targetId === myPlayerId) {
        const fromVec = ev.fromX !== undefined ? new THREE.Vector3(ev.fromX, ev.fromY || 1.5, ev.fromZ) : null;
        G.player.damage(ev.dmg, fromVec);
        // Keep local HP strictly synced to authoritative server HP (no drift, no regen, 0 = dead)
        if (ev.hp !== undefined && G.player) {
          G.player.health = Math.max(0, Math.min(100, ev.hp));
          if (ev.hp <= 0) G.player.alive = false;
        }
        const me = getMyPlayer();
        if (me) {
          if (ev.hp !== undefined) me.hp = ev.hp;
          if (ev.armor !== undefined) me.armor = ev.armor;
          updateEconAndArsenal(true);
        }
      } else {
        const entry = remotePlayers.get(ev.targetId);
        if (entry) {
          entry.hp = ev.hp;
          updateOperatorLabel(entry);
        }
      }
    });

    socket.on('sl:p_killed', (ev) => {
      if (!mpActive) return;
      const wName = ev.weapon === 'he' ? '💣 HE Grenade' : ((WEAPONS[ev.weapon] && WEAPONS[ev.weapon].name) || 'PAC-9');
      const victimEntry = remotePlayers.get(ev.victimId);
      if (victimEntry) {
        victimEntry.alive = false;
        victimEntry.dying = true;
        victimEntry.deathT = 0;
        victimEntry.deathFallDir = Math.random() < 0.5 ? 1 : -1;
        spawnDeathPuffs(victimEntry.group.position, 12);
      }
      pushKillFeed(ev.killerName, ev.victimName, wName, ev.headshot);
      if (ev.killerId === myPlayerId) {
        showKillConfirm(ev.victimName, ev.headshot, ev.reward || 800);
      }
      if (ev.victimId === myPlayerId) {
        startLocalDeathCam(ev.killerPos || null);
        showRespawnBanner(ev.killerName, wName);
      }
    });

    socket.on('sl:p_respawn', ({ playerId, spawnSide, spawnIdx }) => {
      if (!mpActive) return;
      const side = spawnSide === 'red' ? 'red' : 'blue';
      const sp = getSpawnForPlayer(side, spawnIdx);
      if (playerId === myPlayerId) {
        clearLocalDeathCam();
        hideRespawnBanner();
        resetAllWeaponAmmo();
        customReloadT = -1;
        awpZoomStage = 0;
        qAdsToggle = false;
        if (origMenusShow) origMenusShow('none');
        G.game.start({ skipIntro: true, quick: true });
        G.enemies.clear();
        G.player.reset(sp);
        if (G.weapon && G.weapon.reset) G.weapon.reset();
        syncActiveWeaponViewmodel(true);
        if (G.hud && G.hud.message) {
          G.hud.message(`Hồi sinh tại căn cứ ${side === 'red' ? 'ĐỘI ĐỎ (T)' : 'ĐỘI XANH (CT)'}`, 2.0);
        }
        if (G.input && G.input.requestLock) G.input.requestLock();
      } else {
        const entry = remotePlayers.get(playerId);
        if (entry) {
          entry.alive = true;
          entry.dying = false;
          entry.deathT = 0;
          entry.hp = 100;
          entry.spawnSide = side;
          entry.group.position.copy(sp.pos);
          entry.targetPos.copy(sp.pos);
          entry.group.visible = true;
          if (entry.modelRoot) {
            entry.modelRoot.rotation.x = 0;
            entry.modelRoot.position.y = 0;
          }
          if (entry.labelSprite) entry.labelSprite.visible = true;
          if (entry.teamRing) entry.teamRing.visible = true;
          updateOperatorLabel(entry);
        }
      }
    });

    socket.on('sl:round_end', ({ round, winnerLabel, scores, nextRoundIn, room }) => {
      if (!mpActive) return;
      if (room) currentRoom = room;
      if (scores && currentRoom) currentRoom.scores = scores;
      closeBuyMenu();
      updateHudBar(true);
      showRoundEndBanner(round, winnerLabel, nextRoundIn || 4);
    });

    socket.on('sl:round_start', ({ round, timeLeft, scores, room }) => {
      if (!mpActive) return;
      if (room) currentRoom = room;
      if (currentRoom) {
        currentRoom.round = round;
        currentRoom.timeLeft = timeLeft;
        if (scores) currentRoom.scores = scores;
      }

      clearLocalDeathCam();
      hideRespawnBanner();
      closeBuyMenu();
      localHeldGrenade = null;
      grenadeCharging = false;
      grenadeChargeT = 0;
      resetAllWeaponAmmo();
      customReloadT = -1;
      awpZoomStage = 0;
      qAdsToggle = false;
      if (origMenusShow) origMenusShow('none');

      const me = getMyPlayer();
      const mySide = (me && me.spawnSide) || (me && me.team === 'red' ? 'red' : 'blue');
      const mySp = getSpawnForPlayer(mySide, me ? me.spawnIdx : 0);

      G.game.start({ skipIntro: true, quick: true });
      G.enemies.clear();
      G.player.reset(mySp);
      if (G.weapon && G.weapon.reset) G.weapon.reset();
      syncActiveWeaponViewmodel(true);

      // Respawn all remote players at their round spawns
      if (currentRoom && Array.isArray(currentRoom.players)) {
        for (const p of currentRoom.players) {
          if (p.id === myPlayerId) continue;
          const entry = remotePlayers.get(p.id);
          if (!entry) continue;
          const side = p.spawnSide === 'red' ? 'red' : 'blue';
          const sp = getSpawnForPlayer(side, p.spawnIdx);
          entry.alive = true;
          entry.dying = false;
          entry.deathT = 0;
          entry.hp = 100;
          entry.spawnSide = side;
          entry.group.position.copy(sp.pos);
          entry.targetPos.copy(sp.pos);
          entry.group.visible = true;
          if (entry.modelRoot) {
            entry.modelRoot.rotation.x = 0;
            entry.modelRoot.position.y = 0;
          }
          if (entry.labelSprite) entry.labelSprite.visible = true;
          if (entry.teamRing) entry.teamRing.visible = true;
          updateOperatorLabel(entry);
        }
      }

      updateHudBar(true);
      updateEconAndArsenal(true);
      if (G.hud && G.hud.message) {
        G.hud.message(`ROUND ${round} — BẮT ĐẦU! (${mySide === 'red' ? 'ĐỘI ĐỎ - T' : 'ĐỘI XANH - CT'})`, 2.5);
      }
      if (G.input && G.input.requestLock) G.input.requestLock();
    });

    socket.on('sl:p_grenade', (gr) => {
      if (!mpActive || !gr) return;
      spawnGrenadeProjectile(gr.type, gr.ox, gr.oy, gr.oz, gr.vx, gr.vy, gr.vz, false);
    });

    socket.on('sl:p_left', ({ playerId, name }) => {
      const entry = remotePlayers.get(playerId);
      if (entry) {
        G.scene.remove(entry.group);
        entry.tex.dispose();
        remotePlayers.delete(playerId);
      }
      if (mpActive && name) pushKillFeed(name, 'đã rời trận', '', false);
    });

    socket.on('sl:match_end', ({ winner, room }) => {
      currentRoom = room;
      closeBuyMenu();
      if (G.input && G.input.exitLock) G.input.exitLock();
      if (G.player) G.player.enabled = false;
      hideRespawnBanner();
      showEndOverlay(winner);
    });

    return socket;
  }

  // ---------------------------------------------------------------------------
  // 11. Fast Buy Menu & Quick-Buy (Works in BOTH Solo & Online PvP!)
  // ---------------------------------------------------------------------------
  let entryBtn, perfEl, macModeEl, lobbyEl, hudEl, topbarEl, kfEl, econEl, arsenalEl, respawnEl, boardEl, buyEl, chEl, opticEl, hmEl, reloadBarEl, reloadFillEl, scopeEl, endEl, deathFxEl, killBannerEl, flashBlindEl;
  let chBloom = 0;
  let lobbyError = '';
  let buyFeedback = '';
  let selectedMode = 'tdm';
  let selectedMap = 'cs_italy';

  function openBuyMenu(initialCat = null) {
    if (mpActive && (!currentRoom || currentRoom.status !== 'PLAYING')) return;
    if (!G || !G.player || !G.player.alive) return;
    qAdsToggle = false;
    awpZoomStage = 0;
    kbFireHeld = false;
    buyMenuOpen = true;
    buyCategory = initialCat;
    buyFeedback = '';
    // Suppress Pause menu while releasing pointer lock so MacBook trackpad can click Buy items immediately!
    if (suppressPauseTimer) { clearTimeout(suppressPauseTimer); suppressPauseTimer = null; }
    window.__slmpSuppressPause = true;
    if (G.input && G.input.exitLock) G.input.exitLock();
    buyEl.classList.remove('slmp-hidden');
    renderBuyMenu();
  }

  function closeBuyMenu() {
    buyMenuOpen = false;
    buyCategory = null;
    if (buyEl) buyEl.classList.add('slmp-hidden');
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (G && G.input && G.input.requestLock) G.input.requestLock();
    if (suppressPauseTimer) clearTimeout(suppressPauseTimer);
    suppressPauseTimer = setTimeout(() => {
      window.__slmpSuppressPause = false;
      suppressPauseTimer = null;
    }, 150);
  }

  function equipLocalWeapon(weaponId) {
    const wDef = WEAPONS[weaponId];
    if (!wDef) return false;
    const target = getMyPlayer();
    if (!target) return false;
    if (weaponId === 'he_hand' && (target.heCount || 0) <= 0) return false;
    if (weaponId === 'flash_hand' && (target.flashCount || 0) <= 0) return false;
    const prevActive = getActiveWeaponId();
    if (prevActive && prevActive !== weaponId && WEAPONS[prevActive] && !WEAPONS[prevActive].grenadeType) {
      prevWeaponId = prevActive;
    }
    grenadeCharging = false;
    grenadeChargeT = 0;
    if (wDef.grenadeType) {
      localHeldGrenade = weaponId;
    } else {
      localHeldGrenade = null;
      if (wDef.slot === 'primary') target.primaryWeapon = weaponId;
      if (wDef.slot === 'secondary') target.secondaryWeapon = weaponId;
      if (wDef.slot === 'melee') target.meleeWeapon = weaponId;
      target.activeWeapon = weaponId;
    }

    customReloadT = -1;
    customBoltT = 0;
    customEquipT = 0.20;
    customBurst = 0;
    dryClickLocked = false;
    awpZoomStage = 0;
    qAdsToggle = false;
    currentOpticSig = '';
    if (reloadBarEl) reloadBarEl.classList.add('slmp-hidden');
    if (weaponAmmo[weaponId] && !wDef.melee && !wDef.grenadeType) {
      weaponAmmo[weaponId].ammo = wDef.magSize;
      weaponAmmo[weaponId].reserve = wDef.reserveMax;
    }
    playMechanicalClick(720, 0.045, 0.15);
    syncActiveWeaponViewmodel(true);
    updateEconAndArsenal(true);
    return true;
  }

  function rememberPurchase(itemId) {
    const w = WEAPONS[itemId];
    if (w) {
      if (w.slot === 'primary') lastBuyMemory.primary = itemId;
      else if (w.slot === 'secondary' && itemId !== 'usp') lastBuyMemory.secondary = itemId;
      else if (w.slot === 'melee' && itemId !== 'knife') lastBuyMemory.melee = itemId;
    } else if (itemId === 'kevlar') {
      lastBuyMemory.wantArmor = true;
    } else if (itemId === 'he') {
      lastBuyMemory.wantHe = Math.min(3, Math.max(1, lastBuyMemory.wantHe || 1));
    } else if (itemId === 'flash') {
      lastBuyMemory.wantFlash = Math.min(4, Math.max(1, lastBuyMemory.wantFlash || 1));
    }
  }

  function buyItem(itemId, opts = {}) {
    const isEquip = itemId === 'kevlar' || itemId === 'he' || itemId === 'flash';
    const keepOpen = opts.keepOpen !== undefined ? opts.keepOpen : isEquip;

    if (!mpActive) {
      rememberPurchase(itemId);
      if (itemId === 'kevlar') {
        playMechanicalClick(920, 0.04, 0.16);
        if (G && G.hud && G.hud.message) G.hud.message('🛡️ Đã trang bị Kevlar + Helmet (Solo)', 1.5);
        buyFeedback = '✓ Đã nạp Giáp 100!';
        if (buyMenuOpen && keepOpen) renderBuyMenu();
        else if (buyMenuOpen) closeBuyMenu();
        return;
      }
      if (itemId === 'he' || itemId === 'flash') {
        if (itemId === 'he') soloLoadout.heCount = Math.min(3, (soloLoadout.heCount || 0) + 1);
        else soloLoadout.flashCount = Math.min(4, (soloLoadout.flashCount || 0) + 1);
        playMechanicalClick(itemId === 'he' ? 680 : 1080, 0.035, 0.14);
        if (G && G.hud && G.hud.message) {
          G.hud.message(itemId === 'he' ? `💣 Bom Nổ (${soloLoadout.heCount}/3)` : `⚡ Bom Choáng (${soloLoadout.flashCount}/4)`, 1.4);
        }
        buyFeedback = itemId === 'he' ? `✓ HE: ${soloLoadout.heCount}/3` : `✓ Flash: ${soloLoadout.flashCount}/4`;
        updateEconAndArsenal(true);
        if (buyMenuOpen && keepOpen) renderBuyMenu();
        else if (buyMenuOpen) closeBuyMenu();
        return;
      }
      equipLocalWeapon(itemId);
      if (G && G.hud && G.hud.message) {
        G.hud.message(`EQUIPPED: ${WEAPONS[itemId]?.name || itemId}`, 1.8);
      }
      if (buyMenuOpen && !keepOpen) closeBuyMenu();
      else if (buyMenuOpen) renderBuyMenu();
      return;
    }

    if (!socket || !currentRoom || currentRoom.status !== 'PLAYING') return;
    if (!G || !G.player || !G.player.alive) return;

    socket.emit('sl:buy', { itemId }, (res) => {
      if (res && res.ok) {
        rememberPurchase(itemId);
        const me = getMyPlayer();
        if (me) {
          if (res.money !== undefined) me.money = res.money;
          if (res.armor !== undefined) me.armor = res.armor;
          if (res.heCount !== undefined) me.heCount = res.heCount;
          if (res.flashCount !== undefined) me.flashCount = res.flashCount;
        }
        if (res.activeWeapon) equipLocalWeapon(res.activeWeapon);
        else playMechanicalClick(itemId === 'kevlar' ? 920 : (itemId === 'he' ? 680 : 1080), 0.04, 0.16);
        updateEconAndArsenal(true);
        const wName = itemId === 'he'
          ? `💣 Bom Nổ (${me ? me.heCount : 1}/3)`
          : itemId === 'flash'
            ? `⚡ Bom Choáng (${me ? me.flashCount : 1}/4)`
            : itemId === 'kevlar'
              ? '🛡️ Kevlar + Helmet (100)'
              : ((WEAPONS[itemId] && WEAPONS[itemId].name) || itemId);
        if (G.hud && G.hud.message) G.hud.message(`✓ ${wName}`, 1.6);
        buyFeedback = `✓ Đã mua ${wName}`;
        if (buyMenuOpen) {
          if (keepOpen) renderBuyMenu();
          else closeBuyMenu();
        }
      } else {
        const errMsg = (res && res.error) || 'Không thể mua!';
        buyFeedback = errMsg;
        playMechanicalClick(300, 0.04, 0.1);
        if (buyMenuOpen) renderBuyMenu();
        else if (G && G.hud && G.hud.message) G.hud.message(errMsg, 1.4);
      }
    });
  }

  function buildFullComboList() {
    const me = getMyPlayer();
    const money = mpActive && me ? (me.money || 0) : 99999;
    const list = [];

    // 1. Always top up armor first if not full
    if (!me || (me.armor || 0) < 100) list.push('kevlar');

    // 2. Pick primary weapon (remembered favorite first, otherwise best affordable)
    const alreadyHasPrimary = me && me.primaryWeapon && WEAPONS[me.primaryWeapon];
    if (!alreadyHasPrimary) {
      let pick = lastBuyMemory.primary;
      const budgetAfterArmor = money - ((!me || (me.armor || 0) < 100) ? 800 : 0);
      if (!pick || !WEAPONS[pick] || (mpActive && WEAPONS[pick].price > budgetAfterArmor)) {
        if (budgetAfterArmor >= 2700) pick = 'm4a1';
        else if (budgetAfterArmor >= 2500) pick = 'ak47';
        else if (budgetAfterArmor >= 2050) pick = 'famas';
        else if (budgetAfterArmor >= 1200) pick = 'mp5';
        else if (money >= 1200) pick = 'mp5';
        else if (money >= 650 && (!me || me.secondaryWeapon === 'usp')) pick = 'deagle';
        else pick = null;
      }
      if (pick) list.push(pick);
    }

    // 3. Rebuy remembered sidearm / melee if affordable & missing
    if (lastBuyMemory.secondary && (!me || me.secondaryWeapon !== lastBuyMemory.secondary)) {
      list.push(lastBuyMemory.secondary);
    }

    // 4. Add grenades (at least 1 HE + 1 Flash, up to cap)
    const curHe = me ? (me.heCount || 0) : 0;
    const curFl = me ? (me.flashCount || 0) : 0;
    if (curHe < 2) list.push('he');
    if (curFl < 2) list.push('flash');
    if (curHe < 1) list.push('he');
    if (curFl < 1) list.push('flash');

    return list;
  }

  function quickFullBuy() {
    if (!G || !G.player || !G.player.alive) return;
    if (mpActive && (!currentRoom || currentRoom.status !== 'PLAYING')) return;
    const items = buildFullComboList();

    if (!mpActive) {
      soloLoadout.heCount = Math.min(3, Math.max(soloLoadout.heCount || 0, 2));
      soloLoadout.flashCount = Math.min(4, Math.max(soloLoadout.flashCount || 0, 2));
      const gun = lastBuyMemory.primary || 'm4a1';
      equipLocalWeapon(gun);
      updateEconAndArsenal(true);
      playMechanicalClick(960, 0.05, 0.18);
      if (G.hud && G.hud.message) G.hud.message(`⚡ FULL COMBO: ${WEAPONS[gun]?.name || gun} + Giáp + Bom!`, 1.8);
      if (buyMenuOpen) closeBuyMenu();
      return;
    }

    if (!socket) return;
    socket.emit('sl:buy_batch', { items }, (res) => {
      if (res && res.ok) {
        const me = getMyPlayer();
        if (me) {
          if (res.money !== undefined) me.money = res.money;
          if (res.armor !== undefined) me.armor = res.armor;
          if (res.heCount !== undefined) me.heCount = res.heCount;
          if (res.flashCount !== undefined) me.flashCount = res.flashCount;
          if (res.primaryWeapon !== undefined) me.primaryWeapon = res.primaryWeapon;
          if (res.secondaryWeapon !== undefined) me.secondaryWeapon = res.secondaryWeapon;
          if (res.meleeWeapon !== undefined) me.meleeWeapon = res.meleeWeapon;
        }
        if (res.activeWeapon) equipLocalWeapon(res.activeWeapon);
        else playMechanicalClick(960, 0.05, 0.18);
        updateEconAndArsenal(true);
        const labels = (res.bought || []).map((id) => (
          id === 'kevlar' ? 'Giáp' : id === 'he' ? 'HE' : id === 'flash' ? 'Flash' : (WEAPONS[id]?.name || id)
        ));
        if (G.hud && G.hud.message) G.hud.message(`⚡ MUA NHANH: ${labels.join(' + ')}`, 2.0);
        if (buyMenuOpen) closeBuyMenu();
      } else {
        const err = (res && res.error) || 'Đã đủ đồ hoặc không đủ tiền!';
        buyFeedback = err;
        playMechanicalClick(300, 0.04, 0.1);
        if (buyMenuOpen) renderBuyMenu();
        else if (G.hud && G.hud.message) G.hud.message(err, 1.5);
      }
    });
  }

  function renderBuyMenu() {
    if (!buyEl || !buyMenuOpen) return;
    const me = getMyPlayer();
    const moneyVal = mpActive && me && me.money !== undefined ? me.money : 99999;
    const money = mpActive && me && me.money !== undefined ? `$${me.money}` : 'SOLO FREE';
    const armorVal = me ? (me.armor || 0) : 0;
    const heVal = me ? (me.heCount || 0) : 0;
    const flVal = me ? (me.flashCount || 0) : 0;

    const quickStrip = `
      <div class="slmp-buy-quick">
        <button class="slmp-buy-qbtn gold" data-quick="full"><span>⚡ [Z] FULL COMBO</span><span>AUTO</span></button>
        <button class="slmp-buy-qbtn ${armorVal >= 100 ? 'done' : ''}" data-quick="kevlar"><span>🛡️ [X] GIÁP (${armorVal})</span><span>${!mpActive ? 'FREE' : '$800'}</span></button>
        <button class="slmp-buy-qbtn ${heVal >= 3 ? 'done' : ''}" data-quick="he"><span>💣 [T] +HE (${heVal}/3)</span><span>${!mpActive ? 'FREE' : '$300'}</span></button>
        <button class="slmp-buy-qbtn ${flVal >= 4 ? 'done' : ''}" data-quick="flash"><span>⚡ [Y] +FLASH (${flVal}/4)</span><span>${!mpActive ? 'FREE' : '$200'}</span></button>
      </div>
    `;

    const bindQuickButtons = () => {
      buyEl.querySelectorAll('[data-quick]').forEach((b) => {
        b.onclick = () => {
          const act = b.getAttribute('data-quick');
          if (act === 'full') quickFullBuy();
          else buyItem(act, { keepOpen: true });
        };
      });
    };

    if (!buyCategory) {
      const favGuns = [
        { id: 'ak47', label: 'AK-47', price: 2500 },
        { id: 'm4a1', label: 'M4A1-S', price: 2700 },
        { id: 'awp', label: 'AWP', price: 4200 },
        { id: 'mp5', label: 'MP5', price: 1200 },
        { id: 'deagle', label: 'Deagle', price: 650 }
      ];
      buyEl.innerHTML = `
        <div class="slmp-buy-title"><span>KHO SÚNG & ĐỒ (MUA SIÊU NHANH)</span><span style="color:#4ade80">${money}</span></div>
        <div class="slmp-buy-sub">Mua nhanh ngoài trận: <b>[Z]</b> Full • <b>[X]</b> Giáp • <b>[T]</b> HE • <b>[Y]</b> Flash • <b>[O]</b> Bom/Giáp</div>
        ${quickStrip}
        <div class="slmp-buy-favs">
          ${favGuns.map((g) => `<button class="slmp-buy-chip ${mpActive && moneyVal < g.price ? 'cant' : ''}" data-fav="${g.id}">${g.label} <span style="color:#4ade80">${!mpActive ? 'FREE' : '$' + g.price}</span></button>`).join('')}
        </div>
        ${BUY_CATEGORIES.map((cat) => `<button class="slmp-buy-item" data-cat="${cat.key}"><span>${cat.label}</span><span>›</span></button>`).join('')}
        <button class="slmp-buy-item" data-close="1" style="margin-top:6px;opacity:0.75"><span>0. ĐÓNG MENU [B / ESC]</span><span></span></button>
        <div class="slmp-buy-msg">${buyFeedback}</div>
      `;
      bindQuickButtons();
      buyEl.querySelectorAll('[data-fav]').forEach((b) => {
        b.onclick = (ev) => buyItem(b.getAttribute('data-fav'), { keepOpen: Boolean(ev.shiftKey) });
      });
      buyEl.querySelectorAll('[data-cat]').forEach((b) => {
        b.onclick = () => { buyCategory = b.getAttribute('data-cat'); renderBuyMenu(); };
      });
      buyEl.querySelector('[data-close]').onclick = () => closeBuyMenu();
      return;
    }

    const cat = BUY_CATEGORIES.find((c) => c.key === buyCategory);
    if (!cat) { buyCategory = null; return renderBuyMenu(); }
    buyEl.innerHTML = `
      <div class="slmp-buy-title"><span>${cat.label}</span><span style="color:#4ade80">${money}</span></div>
      <div class="slmp-buy-sub">Phím số để mua ngay • Mua Giáp/Bom KHÔNG tự đóng menu • [0] Quay lại</div>
      ${quickStrip}
      ${cat.items.map((it) => {
        const cant = mpActive && me && me.money < it.price;
        let extraBadge = '';
        if (it.id === 'kevlar') extraBadge = ` [${armorVal}/100]`;
        else if (it.id === 'he') extraBadge = ` [${heVal}/3]`;
        else if (it.id === 'flash') extraBadge = ` [${flVal}/4]`;
        return `<button class="slmp-buy-item ${cant ? 'cant' : ''}" data-buy="${it.id}">
          <span><b>${it.key}.</b> ${it.label}${extraBadge}</span>
          <span class="slmp-buy-price">${!mpActive || it.price === 0 ? 'FREE' : '$' + it.price}</span>
        </button>`;
      }).join('')}
      <button class="slmp-buy-item" data-back="1" style="margin-top:6px;opacity:0.75"><span>0. QUAY LẠI</span><span>‹</span></button>
      <div class="slmp-buy-msg">${buyFeedback}</div>
    `;
    bindQuickButtons();
    buyEl.querySelectorAll('[data-buy]').forEach((b) => {
      b.onclick = (ev) => {
        const id = b.getAttribute('data-buy');
        const isEq = id === 'kevlar' || id === 'he' || id === 'flash';
        buyItem(id, { keepOpen: isEq || Boolean(ev.shiftKey) });
      };
    });
    buyEl.querySelector('[data-back]').onclick = () => { buyCategory = null; renderBuyMenu(); };
  }

  function handleKey(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      rawShiftHeld = true;
    }
    if (e.code === 'KeyG' || e.code === 'F8') {
      e.preventDefault();
      cycleQualityMode();
      return;
    }
    if (e.code === 'KeyM' && !e.repeat) {
      e.preventDefault();
      setMacTrackpadMode(!macTrackpadMode);
      return;
    }
    if (e.code === 'Space' && mpActive && localDeathState.active) {
      e.preventDefault();
      pickSpectateTarget(true);
      return;
    }

    const canBuyNow = Boolean(G && G.player && G.player.alive && (!mpActive || (currentRoom && currentRoom.status === 'PLAYING')));

    // 1-press Fast Buy hotkeys (work BOTH inside Buy Menu and directly during gameplay!)
    if (canBuyNow && !e.repeat) {
      if (e.code === 'KeyZ' || e.code === 'F1') {
        e.preventDefault();
        e.stopPropagation();
        quickFullBuy();
        return;
      }
      if (e.code === 'KeyX' || e.code === 'F3') {
        e.preventDefault();
        e.stopPropagation();
        buyItem('kevlar', { keepOpen: buyMenuOpen });
        return;
      }
      if (e.code === 'KeyT') {
        e.preventDefault();
        e.stopPropagation();
        buyItem('he', { keepOpen: buyMenuOpen });
        return;
      }
      if (e.code === 'KeyY' || e.code === 'F4') {
        e.preventDefault();
        e.stopPropagation();
        buyItem('flash', { keepOpen: buyMenuOpen });
        return;
      }
      if (e.code === 'KeyO') {
        e.preventDefault();
        e.stopPropagation();
        if (buyMenuOpen && buyCategory === '8') closeBuyMenu();
        else openBuyMenu('8');
        return;
      }
    }

    if (e.code === 'KeyB' && canBuyNow) {
      e.preventDefault();
      e.stopPropagation();
      if (buyMenuOpen) closeBuyMenu();
      else openBuyMenu();
      return;
    }

    // MacBook Keyboard Fire (F or Left Option/AltLeft) — shoot smoothly while right finger glides on Trackpad!
    if (!buyMenuOpen && G && G.player && G.player.alive && (e.code === 'KeyF' || e.code === 'AltLeft')) {
      e.preventDefault();
      e.stopPropagation();
      kbFireHeld = true;
      return;
    }

    // Hybrid Tap/Hold ADS on [Q] (and Toggle ADS on [E] in PvP so WASD left-hand stays completely free!)
    if ((e.code === 'KeyQ' || (e.code === 'KeyE' && mpActive)) && !buyMenuOpen && G && G.player && G.player.alive) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const w = getActiveWeaponDef();
      if (w.grenadeType) {
        grenadeCharging = false;
        grenadeChargeT = 0;
        if (reloadBarEl) reloadBarEl.classList.add('slmp-hidden');
        throwGrenade(w.grenadeType, 5.5); // Q/E = instant short underhand lob!
      } else if (w.melee) {
        performMeleeAttack(true);
      } else if (w.scope) {
        if (customReloadT < 0 && customBoltT <= 0.15) {
          if (macTrackpadMode || e.code === 'KeyE') {
            // Tap cycles Hip -> 4x -> 8x -> Hip cleanly on MacBook!
            awpZoomStage = (awpZoomStage + 1) % 3;
            qAdsToggle = awpZoomStage > 0;
          } else {
            awpZoomStage = awpZoomStage === 0 ? 1 : awpZoomStage;
            qAdsToggle = true;
          }
          qKeyDownAt = e.code === 'KeyQ' ? performance.now() : 0;
          playMechanicalClick(980, 0.03, 0.12);
        }
      } else {
        if (e.code === 'KeyE') {
          qAdsToggle = !qAdsToggle;
          qKeyDownAt = 0;
        } else {
          qAdsToggle = !qAdsToggle;
          qKeyDownAt = performance.now();
        }
        playMechanicalClick(qAdsToggle ? 760 : 540, 0.03, 0.08);
      }
      return;
    }

    // Quick-switch previous weapon ([V]) — CS-style fast AWP/Knife or Rifle/Pistol swap!
    if (e.code === 'KeyV' && !buyMenuOpen && !e.repeat && G && G.player && G.player.alive) {
      e.preventDefault();
      e.stopPropagation();
      const me = getMyPlayer();
      const curActive = getActiveWeaponId();
      const candidate = (prevWeaponId && prevWeaponId !== curActive)
        ? prevWeaponId
        : (curActive === me?.primaryWeapon ? (me?.meleeWeapon || me?.secondaryWeapon) : (me?.primaryWeapon || me?.secondaryWeapon));
      if (candidate && equipLocalWeapon(candidate)) {
        if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: candidate });
      }
      return;
    }

    if (e.code === 'KeyR' && !buyMenuOpen && getActiveWeaponId() !== 'pac9') {
      triggerReload();
      return;
    }
    if (!buyMenuOpen) {
      const me = getMyPlayer();
      if (!me || !G || !G.player || !G.player.alive) return;
      const curActive = getActiveWeaponId();
      if (e.code === 'Digit1') {
        e.preventDefault();
        e.stopPropagation();
        if (!me.primaryWeapon) {
          if (G.hud && G.hud.message) G.hud.message('Chưa có súng chính! Nhấn [Z] mua Full hoặc [B] chọn súng', 1.6);
          playMechanicalClick(360, 0.04, 0.1);
        } else if (curActive !== me.primaryWeapon) {
          equipLocalWeapon(me.primaryWeapon);
          if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: me.primaryWeapon });
        }
      } else if (e.code === 'Digit2') {
        e.preventDefault();
        e.stopPropagation();
        if (!me.secondaryWeapon) {
          if (G.hud && G.hud.message) G.hud.message('Chưa có súng lục! Nhấn [B][1] để mua', 1.6);
          playMechanicalClick(360, 0.04, 0.1);
        } else if (curActive !== me.secondaryWeapon) {
          equipLocalWeapon(me.secondaryWeapon);
          if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: me.secondaryWeapon });
        }
      } else if (e.code === 'Digit3') {
        e.preventDefault();
        e.stopPropagation();
        const mw = me.meleeWeapon;
        if (!mw || !WEAPONS[mw]) {
          if (G.hud && G.hud.message) G.hud.message('Chưa có vũ khí cận chiến! Nhấn [B][6] để mua', 1.6);
          playMechanicalClick(360, 0.04, 0.1);
        } else if (curActive !== mw) {
          equipLocalWeapon(mw);
          if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: mw });
        }
      } else if (e.code === 'Digit4') {
        e.preventDefault();
        e.stopPropagation();
        if ((me.heCount || 0) <= 0) {
          if (G.hud && G.hud.message) G.hud.message('Hết Bom Nổ! Nhấn [T] để mua nhanh 1 quả ($300)', 1.6);
          playMechanicalClick(360, 0.04, 0.1);
        } else if (curActive !== 'he_hand') {
          equipLocalWeapon('he_hand');
          if (G.hud && G.hud.message) G.hud.message('💣 Bom Nổ • Nhấn nhẹ [F/LMB]: ném gần | Giữ: gồng ném xa | [Q]: tung nhẹ', 2.2);
        }
      } else if (e.code === 'Digit5') {
        e.preventDefault();
        e.stopPropagation();
        if ((me.flashCount || 0) <= 0) {
          if (G.hud && G.hud.message) G.hud.message('Hết Bom Choáng! Nhấn [Y] để mua nhanh 1 quả ($200)', 1.6);
          playMechanicalClick(360, 0.04, 0.1);
        } else if (curActive !== 'flash_hand') {
          equipLocalWeapon('flash_hand');
          if (G.hud && G.hud.message) G.hud.message('⚡ Bom Choáng • Nhấn nhẹ [F/LMB]: ném gần | Giữ: gồng ném xa | [Q]: tung nhẹ', 2.2);
        }
      }
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeBuyMenu();
      return;
    }
    const digit = e.code.startsWith('Digit') ? e.code.slice(5) : null;
    if (!digit) return;
    e.preventDefault();
    e.stopPropagation();
    if (digit === '0') {
      if (buyCategory) { buyCategory = null; renderBuyMenu(); }
      else closeBuyMenu();
      return;
    }
    if (!buyCategory) {
      if (BUY_CATEGORIES.some((c) => c.key === digit)) { buyCategory = digit; renderBuyMenu(); }
    } else {
      const cat = BUY_CATEGORIES.find((c) => c.key === buyCategory);
      const item = cat && cat.items.find((it) => it.key === digit);
      if (item) {
        const isEq = item.id === 'kevlar' || item.id === 'he' || item.id === 'flash';
        buyItem(item.id, { keepOpen: isEq || Boolean(e.shiftKey) });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 12. DOM UI
  // ---------------------------------------------------------------------------
  function buildUI() {
    injectStyles();

    perfEl = document.createElement('button');
    perfEl.className = 'slmp-perf';
    perfEl.textContent = `-- FPS • ${qualityMode.toUpperCase()} [G]`;
    perfEl.onclick = () => { cycleQualityMode(); perfEl.blur(); };
    document.body.appendChild(perfEl);

    macModeEl = document.createElement('button');
    macModeEl.className = `slmp-mac-btn ${macTrackpadMode ? 'active' : ''}`;
    macModeEl.textContent = macTrackpadMode ? '💻 MAC TRACKPAD: BẬT [M]' : '🖱️ CHUỘT RỜI [M]';
    macModeEl.title = 'MacBook Trackpad Mode: Lướt ngắm mượt • [F / ⌥Option] Bắn • [Q/E] Bật/Tắt Ngắm • Tự chạy nhanh (giữ Shift đi êm)';
    macModeEl.onclick = () => { setMacTrackpadMode(!macTrackpadMode); macModeEl.blur(); };
    document.body.appendChild(macModeEl);

    entryBtn = document.createElement('button');
    entryBtn.className = 'slmp-entry-btn';
    entryBtn.textContent = '⚡ ONLINE PvP (4v4 ĐỘI A-B)';
    entryBtn.onclick = () => openLobby();
    document.body.appendChild(entryBtn);

    lobbyEl = document.createElement('div');
    lobbyEl.className = 'slmp-overlay slmp-hidden';
    document.body.appendChild(lobbyEl);

    hudEl = document.createElement('div');
    hudEl.className = 'slmp-hud slmp-hidden';
    hudEl.innerHTML = `
      <div class="slmp-topbar" id="slmp-topbar"></div>
      <canvas class="slmp-radar" id="slmp-radar" width="132" height="132"></canvas>
      <div class="slmp-kf" id="slmp-kf"></div>
      <div class="slmp-econ" id="slmp-econ"></div>
      <div class="slmp-arsenal" id="slmp-arsenal"></div>
      <div class="slmp-respawn slmp-hidden" id="slmp-respawn"></div>
      <div class="slmp-board slmp-hidden" id="slmp-board"></div>
    `;
    document.body.appendChild(hudEl);

    topbarEl = hudEl.querySelector('#slmp-topbar');
    radarCanvas = hudEl.querySelector('#slmp-radar');
    radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
    kfEl = hudEl.querySelector('#slmp-kf');
    econEl = hudEl.querySelector('#slmp-econ');
    arsenalEl = hudEl.querySelector('#slmp-arsenal');
    respawnEl = hudEl.querySelector('#slmp-respawn');
    boardEl = hudEl.querySelector('#slmp-board');

    buyEl = document.createElement('div');
    buyEl.className = 'slmp-buy slmp-hidden';
    document.body.appendChild(buyEl);

    chEl = document.createElement('div');
    chEl.className = 'slmp-ch slmp-hidden';
    chEl.innerHTML = '<span class="slmp-ch-bar t"></span><span class="slmp-ch-bar b"></span><span class="slmp-ch-bar l"></span><span class="slmp-ch-bar r"></span><span class="slmp-ch-ring"></span><span class="slmp-ch-dot"></span>';
    document.body.appendChild(chEl);

    opticEl = document.createElement('div');
    opticEl.className = 'slmp-optic slmp-hidden';
    document.body.appendChild(opticEl);

    hmEl = document.createElement('div');
    hmEl.className = 'slmp-hm slmp-hidden';
    hmEl.innerHTML = '<span class="h1"></span><span class="h2"></span><span class="h3"></span><span class="h4"></span>';
    document.body.appendChild(hmEl);

    reloadBarEl = document.createElement('div');
    reloadBarEl.className = 'slmp-reload slmp-hidden';
    reloadBarEl.innerHTML = '<div class="slmp-reload-fill" id="slmp-reload-fill"></div>';
    document.body.appendChild(reloadBarEl);
    reloadFillEl = reloadBarEl.querySelector('#slmp-reload-fill');

    scopeEl = document.createElement('div');
    scopeEl.className = 'slmp-scope slmp-hidden';
    scopeEl.innerHTML = '<div class="slmp-scope-ring"><div class="slmp-scope-h"></div><div class="slmp-scope-v"></div><div class="slmp-scope-ticks-h"></div><div class="slmp-scope-ticks-v"></div><div class="slmp-scope-dot"></div></div><div class="slmp-scope-tag">AWP MAGNUM • 4.0× OPTIC</div>';
    document.body.appendChild(scopeEl);

    endEl = document.createElement('div');
    endEl.className = 'slmp-overlay slmp-hidden';
    document.body.appendChild(endEl);

    deathFxEl = document.createElement('div');
    deathFxEl.className = 'slmp-death-fx slmp-hidden';
    deathFxEl.id = 'slmp-death-fx';
    document.body.appendChild(deathFxEl);

    killBannerEl = document.createElement('div');
    killBannerEl.className = 'slmp-kill-banner slmp-hidden';
    killBannerEl.id = 'slmp-kill-banner';
    document.body.appendChild(killBannerEl);

    flashBlindEl = document.createElement('div');
    flashBlindEl.id = 'slmp-flash-blind';
    flashBlindEl.style.cssText = 'position:fixed;inset:0;z-index:9998;pointer-events:none;background:#ffffff;opacity:0;transition:none;';
    document.body.appendChild(flashBlindEl);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' && mpActive) {
        e.preventDefault();
        renderScoreboard();
        boardEl.classList.remove('slmp-hidden');
        return;
      }
      handleKey(e);
    }, true);

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        rawShiftHeld = false;
      }
      if (e.code === 'KeyF' || e.code === 'AltLeft') {
        kbFireHeld = false;
      }
      if (e.code === 'Tab' && mpActive) boardEl.classList.add('slmp-hidden');
      if (e.code === 'KeyQ') {
        e.preventDefault();
        e.stopPropagation();
        const heldMs = qKeyDownAt ? (performance.now() - qKeyDownAt) : 0;
        qKeyDownAt = 0;
        // Hybrid Tap/Hold: quick tap (<220ms) stays toggled ON; long hold releases on keyup!
        if (qAdsToggle && (!macTrackpadMode || heldMs >= 220)) {
          qAdsToggle = false;
          if (getActiveWeaponDef().scope) awpZoomStage = 0;
          playMechanicalClick(540, 0.025, 0.06);
        }
      }
    }, true);

    window.addEventListener('blur', () => {
      qAdsToggle = false;
      awpZoomStage = 0;
      kbFireHeld = false;
      rawShiftHeld = false;
      qKeyDownAt = 0;
    });
  }

  function showHud(show) {
    hudEl.classList.toggle('slmp-hidden', !show);
    entryBtn.classList.toggle('slmp-hidden', show);
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function updateHudBar(force = false) {
    if (!currentRoom || !topbarEl) return;
    const aliveBlue = currentRoom.players.filter((p) => (p.spawnSide || (p.team === 'red' ? 'red' : 'blue')) === 'blue' && p.alive).length;
    const aliveRed = currentRoom.players.filter((p) => (p.spawnSide || (p.team === 'red' ? 'red' : 'blue')) === 'red' && p.alive).length;
    const roundNum = currentRoom.round || 1;
    const winLim = currentRoom.roundWinLimit || 5;
    const sig = `${currentRoom.roomCode}|${roundNum}|${currentRoom.scores.blue}|${currentRoom.scores.red}|${aliveBlue}|${aliveRed}|${currentRoom.players.length}|${macTrackpadMode ? 1 : 0}`;
    if (!force && sig === lastHudSig) return;
    lastHudSig = sig;
    const scoreHtml = currentRoom.mode === 'tdm'
      ? `<span class="slmp-sc-blue">🔵 ĐỘI A ${currentRoom.scores.blue} (${aliveBlue} sống)</span> <span>vs</span> <span class="slmp-sc-red">(${aliveRed} sống) ${currentRoom.scores.red} ĐỘI B 🔴</span>`
      : `<span>FFA (${currentRoom.players.filter((p) => p.alive).length}/${currentRoom.players.length} sống) • Chạm ${winLim}R</span>`;
    const ctrlHint = macTrackpadMode
      ? '[F/⌥] Bắn • [Q/E] Ngắm • [Z] Full • [X] Giáp • [T/Y] Bom • [V] Đổi nhanh'
      : '[Giữ Q] Ngắm • [Z] Full • [X] Giáp • [T/Y] Bom • [B] Kho • [TAB] Điểm';
    topbarEl.innerHTML = `
      <span>PHÒNG ${currentRoom.roomCode}</span><span>•</span>
      <span style="color:#facc15">ROUND ${roundNum} (Chạm ${winLim})</span><span>•</span>
      ${scoreHtml}
      <span style="color:#94a3b8;font-size:11px">${ctrlHint}</span>
    `;
  }

  function updateEconAndArsenal(force = false) {
    const me = getMyPlayer();
    if (!me || !econEl || !arsenalEl) return;
    const hpVal = Math.max(0, Math.min(100, Math.round(G && G.player ? G.player.health : (me.hp ?? 100))));
    const heN = me.heCount ?? 0;
    const flN = me.flashCount ?? 0;
    const curWId = getActiveWeaponId();
    const sig = `${hpVal}|${me.money}|${me.armor}|${me.primaryWeapon}|${me.secondaryWeapon}|${me.meleeWeapon || ''}|${curWId}|${heN}|${flN}|${macTrackpadMode ? 1 : 0}`;
    if (!force && sig === lastEconSig) return;
    lastEconSig = sig;
    const hpCls = hpVal > 60 ? 'ok' : (hpVal > 30 ? 'warn' : '');
    econEl.innerHTML = `
      <span class="slmp-hp ${hpCls}">❤️ ${hpVal}</span>
      <span class="slmp-armor">🛡️ ${me.armor ?? 0}</span>
      <span class="slmp-money">$${me.money ?? 0}</span>
      <span class="slmp-buy-hint">[Z] Full • [X] Giáp • [T] HE(${heN}) • [Y] Flash(${flN}) • [B] Kho</span>
    `;
    const pW = me.primaryWeapon ? WEAPONS[me.primaryWeapon] : null;
    const sW = WEAPONS[me.secondaryWeapon] || WEAPONS.usp;
    const mW = me.meleeWeapon ? WEAPONS[me.meleeWeapon] : null;
    arsenalEl.innerHTML = `
      <div class="slmp-wslot ${pW && curWId === pW.id ? 'active' : ''}" style="opacity:${pW ? 0.98 : 0.42}">[1] ${pW ? `${pW.name} (${pW.dmg}${pW.pellets > 1 ? '×' + pW.pellets : ''} DMG)` : 'Chưa có súng chính [Z / B]'}</div>
      <div class="slmp-wslot ${curWId === sW.id ? 'active' : ''}">[2] ${sW.name} (${sW.dmg} DMG)</div>
      <div class="slmp-wslot ${mW && curWId === mW.id ? 'active' : ''}" style="opacity:${mW ? 0.98 : 0.42}">[3] ${mW ? `${mW.name} (${mW.dmg}/${mW.heavyDmg})` : 'Chưa có cận chiến [B][6]'}</div>
      <div class="slmp-wslot ${curWId === 'he_hand' ? 'active' : ''}" style="opacity:${heN > 0 ? 0.98 : 0.42}">[4] 💣 Bom Nổ (×${heN})</div>
      <div class="slmp-wslot ${curWId === 'flash_hand' ? 'active' : ''}" style="opacity:${flN > 0 ? 0.98 : 0.42}">[5] ⚡ Bom Choáng (×${flN})</div>
    `;
  }

  // ---------------------------------------------------------------------------
  // 13. 3D HE Grenade & Flashbang System (Physics, Bounce, Explosion, Blind)
  // ---------------------------------------------------------------------------
  let flashBlindT = 0;
  let flashBlindHold = 0;
  let lastGrenadeThrowAt = 0;
  const activeGrenades = [];
  const activeBlastFx = [];

  function playGrenadeBounceSound() {
    playMechanicalClick(920 + Math.random() * 260, 0.035, 0.14);
  }

  function playHeExplosionSound(dist) {
    const ctx = ensureAudio();
    if (!ctx || !sharedNoiseBuf) return;
    const att = Math.max(0.12, Math.min(1, 1 - dist / 42));
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = sharedNoiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(680, now);
    lp.frequency.exponentialRampToValueAtTime(75, now + 0.85);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.75 * att, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    noise.connect(lp).connect(ng).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 1.0);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.68 * att, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(og).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  function playFlashbangSound(intensity) {
    const ctx = ensureAudio();
    if (!ctx || !sharedNoiseBuf) return;
    const now = ctx.currentTime;
    const pop = ctx.createBufferSource();
    pop.buffer = sharedNoiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.55 * Math.max(0.25, intensity), now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    pop.connect(hp).connect(pg).connect(ctx.destination);
    pop.start(now);
    pop.stop(now + 0.2);

    if (intensity > 0.25) {
      const ring = ctx.createOscillator();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(2850, now);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.16 * intensity, now);
      rg.gain.exponentialRampToValueAtTime(0.0008, now + 2.2 * intensity + 0.4);
      ring.connect(rg).connect(ctx.destination);
      ring.start(now);
      ring.stop(now + 2.2 * intensity + 0.45);
    }
  }

  const grenadeTemplates = {};
  function preloadGrenadeGlb(type) {
    if (grenadeTemplates[type] !== undefined) return;
    grenadeTemplates[type] = null;
    const url = type === 'flash'
      ? '/saltline/models/weapons/flashbang.glb?v=1'
      : '/saltline/models/weapons/he_grenade.glb?v=1';
    getGltfLoader().then((loader) => {
      loader.load(url, (gltf) => {
        const sc = gltf.scene;
        sc.scale.setScalar(1.35);
        sc.traverse((o) => { if (o.isMesh) enhanceWeaponMeshMaterials(o); });
        grenadeTemplates[type] = sc;
      }, undefined, () => {});
    }).catch(() => {});
  }

  function createGrenadeMesh(type) {
    preloadGrenadeGlb(type);
    if (grenadeTemplates[type]) {
      return grenadeTemplates[type].clone(true);
    }
    const grp = new THREE.Group();
    if (type === 'flash') {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.13, 10),
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.75, roughness: 0.3 })
      );
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.034, 0.028, 10),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.8, roughness: 0.3 })
      );
      grp.add(body, band);
    } else {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.052, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x3f4f2f, metalness: 0.45, roughness: 0.55 })
      );
      body.scale.set(0.92, 1.18, 0.92);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.024, 0.035, 8),
        new THREE.MeshStandardMaterial({ color: 0xd4a348, metalness: 0.85, roughness: 0.28 })
      );
      cap.position.y = 0.062;
      grp.add(body, cap);
    }
    return grp;
  }

  function spawnGrenadeProjectile(type, ox, oy, oz, vx, vy, vz, isLocal) {
    if (!G || !G.scene || !THREE) return;
    const mesh = createGrenadeMesh(type);
    mesh.position.set(ox, oy, oz);
    G.scene.add(mesh);
    activeGrenades.push({
      type,
      mesh,
      pos: new THREE.Vector3(ox, oy, oz),
      vel: new THREE.Vector3(vx, vy, vz),
      fuse: type === 'flash' ? 1.25 : 1.45,
      isLocal: Boolean(isLocal),
      bounces: 0
    });
  }

  let sharedBlastCoreGeo = null;
  let sharedBlastFireGeo = null;
  let sharedBlastRingGeo = null;
  let sharedFlashCoreGeo = null;
  let _grFwd = null;
  let _grToFlash = null;
  let lastFlashOpacity = '0';

  function throwGrenade(type, speedOverride) {
    if (!G || !G.player || !G.player.alive || !G.camera) return;
    const now = performance.now();
    if (now - lastGrenadeThrowAt < 420) return;
    const me = getMyPlayer();
    if (!me) return;
    const cnt = type === 'flash' ? (me.flashCount || 0) : (me.heCount || 0);
    if (cnt <= 0) {
      if (G.hud && G.hud.message) {
        G.hud.message(type === 'flash' ? 'Hết Bom Choáng! Nhấn [B][8][3] để mua' : 'Hết Bom Nổ! Nhấn [B][8][4] để mua', 1.6);
      }
      playMechanicalClick(360, 0.04, 0.1);
      return;
    }

    lastGrenadeThrowAt = now;
    grenadeThrowDipT = 0.34;
    const nextCnt = Math.max(0, cnt - 1);
    if (type === 'flash') me.flashCount = nextCnt;
    else me.heCount = nextCnt;
    updateEconAndArsenal(true);

    if (!_grFwd) _grFwd = new THREE.Vector3();
    const eye = G.player.eye || G.camera.position;
    if (G.player.forward) _grFwd.copy(G.player.forward).normalize();
    else _grFwd.set(0, 0, -1).applyQuaternion(G.camera.quaternion).normalize();

    // Safe spawn raycast: NEVER spawn inside a ceiling, archway, or wall even when looking straight up (89 deg)!
    let spawnDist = 0.42;
    if (G.physics && typeof G.physics.raycast === 'function') {
      const clearHit = G.physics.raycast(eye, _grFwd, 0.56);
      if (clearHit && clearHit.dist < 0.52) {
        spawnDist = Math.max(0.06, clearHit.dist - 0.14);
      }
    }
    const ox = eye.x + _grFwd.x * spawnDist;
    const oy = eye.y - 0.04 + _grFwd.y * spawnDist;
    const oz = eye.z + _grFwd.z * spawnDist;

    const speed = typeof speedOverride === 'number' ? speedOverride : (speedOverride === true ? 5.8 : 13.0);
    // Reduce extra vertical arc boost when looking high up so high-angle throws fly cleanly instead of hitting the skybox roof
    const baseUp = speed < 8 ? 2.0 : (speed > 15 ? 4.0 : 3.2);
    const upScale = Math.max(0.05, 1.0 - Math.max(0, _grFwd.y) * 1.15);
    const upBoost = baseUp * upScale;
    const vx = _grFwd.x * speed + (G.player.vel ? G.player.vel.x * 0.35 : 0);
    const vy = Math.min(14.5, _grFwd.y * speed + upBoost + (G.player.vel ? G.player.vel.y * 0.25 : 0));
    const vz = _grFwd.z * speed + (G.player.vel ? G.player.vel.z * 0.35 : 0);

    playMechanicalClick(1350, 0.045, 0.18);
    spawnGrenadeProjectile(type, ox, oy, oz, vx, vy, vz, true);
    if (mpActive && socket) {
      socket.emit('sl:throw_grenade', { type, ox, oy, oz, vx, vy, vz });
    }
    const powerLabel = speed < 8.5 ? 'Ném gần' : (speed > 15 ? 'Ném cực xa' : 'Ném trung');
    if (G.hud && G.hud.message) {
      G.hud.message(`${type === 'flash' ? '⚡ Bom Choáng' : '💣 Bom Nổ'} (${powerLabel})!`, 1.2);
    }

    // Auto-switch back to primary (or pistol if no primary in CS Pistol Round!) when out of grenades
    if (nextCnt <= 0) {
      const backW = me.primaryWeapon || me.secondaryWeapon || 'usp';
      setTimeout(() => {
        if (localHeldGrenade === 'he_hand' || localHeldGrenade === 'flash_hand') {
          equipLocalWeapon(backW);
          if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: backW });
        }
      }, 240);
    }
  }

  function detonateGrenade(gr) {
    const pos = gr.pos;
    const eye = (G.player && G.player.eye) || (G.camera && G.camera.position) || pos;
    const dist = eye.distanceTo(pos);

    if (gr.type === 'he') {
      playHeExplosionSound(dist);
      if (G.render && G.render.lightPool && G.render.lightPool.flash) {
        G.render.lightPool.flash(pos, 0xff8c2b, 220, 24, 0.28);
      }
      if (G.player && G.player.addShake && dist < 28) {
        G.player.addShake(Math.min(1.0, (1 - dist / 28) * 0.95));
      }
      // Reuse shared blast geometries (zero geometry allocation stutter!)
      if (!sharedBlastCoreGeo) sharedBlastCoreGeo = new THREE.SphereGeometry(0.45, 12, 8);
      if (!sharedBlastFireGeo) sharedBlastFireGeo = new THREE.SphereGeometry(0.55, 12, 8);
      if (!sharedBlastRingGeo) sharedBlastRingGeo = new THREE.RingGeometry(0.35, 0.65, 20);

      const coreMesh = new THREE.Mesh(
        sharedBlastCoreGeo,
        new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.98, depthWrite: false })
      );
      coreMesh.position.copy(pos);
      G.scene.add(coreMesh);
      activeBlastFx.push({ mesh: coreMesh, t: 0, dur: 0.32, maxScale: 7.2, sharedGeo: true });

      const fireMesh = new THREE.Mesh(
        sharedBlastFireGeo,
        new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.88, depthWrite: false })
      );
      fireMesh.position.copy(pos);
      G.scene.add(fireMesh);
      activeBlastFx.push({ mesh: fireMesh, t: 0, dur: 0.55, maxScale: 12.5, sharedGeo: true });

      const ringMesh = new THREE.Mesh(
        sharedBlastRingGeo,
        new THREE.MeshBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(pos.x, pos.y + 0.12, pos.z);
      G.scene.add(ringMesh);
      activeBlastFx.push({ mesh: ringMesh, t: 0, dur: 0.45, maxScale: 16.0, sharedGeo: true });

      spawnDeathPuffs(pos, 14);

      if (gr.isLocal) {
        if (mpActive && socket) {
          socket.emit('sl:he_explode', { x: pos.x, y: pos.y, z: pos.z });
        } else if (G.enemies && Array.isArray(G.enemies.list)) {
          for (const en of G.enemies.list) {
            if (!en || !en.alive || !en.pos) continue;
            const d = en.pos.distanceTo(pos);
            if (d < 8.5 && typeof en.damage === 'function') {
              en.damage(Math.round(95 * (1 - d / 8.5)));
            }
          }
        }
      }
    } else {
      if (G.render && G.render.lightPool && G.render.lightPool.flash) {
        G.render.lightPool.flash(pos, 0xffffff, 260, 30, 0.22);
      }
      if (!sharedFlashCoreGeo) sharedFlashCoreGeo = new THREE.SphereGeometry(0.45, 10, 8);
      const flashMesh = new THREE.Mesh(
        sharedFlashCoreGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98, depthWrite: false })
      );
      flashMesh.position.copy(pos);
      G.scene.add(flashMesh);
      activeBlastFx.push({ mesh: flashMesh, t: 0, dur: 0.34, maxScale: 9.0, sharedGeo: true });

      let blindStrength = 0;
      if (G.player && G.player.alive && dist < 26) {
        if (!_grToFlash) _grToFlash = new THREE.Vector3();
        if (!_grFwd) _grFwd = new THREE.Vector3();
        _grToFlash.copy(pos).sub(eye).normalize();
        let blocked = false;
        if (G.physics && typeof G.physics.raycast === 'function' && dist > 0.6) {
          const hit = G.physics.raycast(eye, _grToFlash, dist - 0.35);
          if (hit && hit.dist < dist - 0.45) blocked = true;
        }
        if (!blocked) {
          if (G.player.forward) _grFwd.copy(G.player.forward).normalize();
          else _grFwd.set(0, 0, -1).applyQuaternion(G.camera.quaternion).normalize();
          const facing = _grFwd.dot(_grToFlash);
          const distFactor = Math.max(0.28, 1 - dist / 26);
          if (facing > 0.30) blindStrength = Math.min(1, distFactor * 1.15);
          else if (facing > -0.2) blindStrength = distFactor * 0.58;
          else blindStrength = distFactor * 0.30;
        }
      }
      playFlashbangSound(blindStrength);
      if (blindStrength > 0.12) {
        flashBlindHold = Math.max(flashBlindHold, blindStrength * 2.2);
        flashBlindT = Math.max(flashBlindT, blindStrength * 1.8 + 0.5);
        if (G.player && G.player.addShake) G.player.addShake(0.25 * blindStrength);
      }
    }
  }

  function updateGrenades(dt) {
    // Update thrown grenade physics & bounces (forward-only raycast with near=0.01 prevents ceiling trapping!)
    const stepDir = _scDir;
    for (let i = activeGrenades.length - 1; i >= 0; i--) {
      const gr = activeGrenades[i];
      gr.fuse -= dt;
      gr.vel.y -= 16.5 * dt;

      const stepDist = gr.vel.length() * dt;
      if (stepDist > 0.0005 && G.physics && typeof G.physics.raycast === 'function') {
        stepDir.copy(gr.vel).normalize();
        const hit = G.physics.raycast(gr.pos, stepDir, stepDist + 0.08);
        if (hit && hit.dist <= stepDist + 0.08 && hit.normal) {
          const vn = gr.vel.dot(hit.normal);
          if (vn < -0.05) {
            gr.pos.copy(hit.point).addScaledVector(hit.normal, 0.06);
            gr.vel.addScaledVector(hit.normal, -1.46 * vn);
            gr.vel.multiplyScalar(0.74);
            if (gr.vel.length() > 1.2 && gr.bounces < 4) {
              gr.bounces++;
              playGrenadeBounceSound();
            }
          } else {
            gr.pos.addScaledVector(gr.vel, dt);
          }
        } else {
          gr.pos.addScaledVector(gr.vel, dt);
        }
      } else {
        gr.pos.addScaledVector(gr.vel, dt);
      }

      gr.mesh.position.copy(gr.pos);
      gr.mesh.rotation.x += dt * 9;
      gr.mesh.rotation.z += dt * 7;

      if (gr.fuse <= 0) {
        G.scene.remove(gr.mesh);
        activeGrenades.splice(i, 1);
        detonateGrenade(gr);
      }
    }

    // Update blast VFX spheres (never dispose shared geometries!)
    for (let i = activeBlastFx.length - 1; i >= 0; i--) {
      const fx = activeBlastFx[i];
      fx.t += dt;
      const p = Math.min(1, fx.t / fx.dur);
      const s = 1 + (fx.maxScale - 1) * (1 - Math.pow(1 - p, 2));
      fx.mesh.scale.setScalar(s);
      fx.mesh.material.opacity = (1 - p) * 0.85;
      if (fx.t >= fx.dur) {
        G.scene.remove(fx.mesh);
        if (!fx.sharedGeo && fx.mesh.geometry) fx.mesh.geometry.dispose();
        if (fx.mesh.material) fx.mesh.material.dispose();
        activeBlastFx.splice(i, 1);
      }
    }

    // Update Flashbang whiteout blind overlay (skip redundant DOM writes!)
    if (flashBlindEl) {
      let nextOp = '0';
      if (flashBlindHold > 0) {
        flashBlindHold = Math.max(0, flashBlindHold - dt);
        nextOp = '0.98';
      } else if (flashBlindT > 0) {
        flashBlindT = Math.max(0, flashBlindT - dt);
        nextOp = Math.min(0.98, flashBlindT / 1.8).toFixed(3);
      }
      if (nextOp !== lastFlashOpacity) {
        lastFlashOpacity = nextOp;
        flashBlindEl.style.opacity = nextOp;
      }
    }
  }

  function pushKillFeed(killer, victim, weaponName, headshot) {
    const div = document.createElement('div');
    div.className = 'slmp-kf-item';
    div.innerHTML = `<b>${killer}</b> <span style="color:#94a3b8">[${weaponName || 'PAC-9'}]</span> <b>${victim}</b>${headshot ? '<span class="slmp-hs">HEADSHOT</span>' : ''}`;
    kfEl.appendChild(div);
    while (kfEl.children.length > 4) kfEl.removeChild(kfEl.firstChild);
    setTimeout(() => div.remove(), 4500);
  }

  function showKillConfirm(victimName, headshot, reward) {
    if (!killBannerEl) return;
    killBannerTimer = 2.1;
    killBannerEl.innerHTML = `${headshot ? '🎯 <b>HEADSHOT!</b> ' : '☠️ <b>HẠ GỤC!</b> '}${victimName} <span>+$${reward}</span>`;
    killBannerEl.classList.remove('slmp-hidden');
    playKillConfirmChime(headshot);
  }

  function showRespawnBanner(killerName, wName) {
    const roundNum = (currentRoom && currentRoom.round) || 1;
    localDeathState.killerName = killerName;
    localDeathState.weaponName = wName;

    if (localDeathTimer) {
      clearInterval(localDeathTimer);
      localDeathTimer = null;
    }
    respawnEl.innerHTML = `
      <h3>BẠN ĐÃ BỊ HẠ BỞI ${killerName} [${wName}]</h3>
      <div class="slmp-muted">Đang chờ kết thúc <b>Round ${roundNum}</b>... Hết round mới hồi sinh toàn bộ!</div>
    `;
    respawnEl.classList.remove('slmp-hidden');
  }

  function showRoundEndBanner(roundNum, winnerLabel, nextRoundIn) {
    let rem = Number(nextRoundIn) || 4;
    const sc = (currentRoom && currentRoom.scores) || { blue: 0, red: 0 };
    respawnEl.innerHTML = `
      <h3 style="color:#facc15">🏆 ROUND ${roundNum}: ${winnerLabel}</h3>
      <div class="slmp-muted">Tỉ số: <b style="color:#38bdf8">CT ${sc.blue}</b> - <b style="color:#fb7185">${sc.red} T</b> • Bắt đầu round mới sau:</div>
      <div class="slmp-cd" id="slmp-cd-val">${rem.toFixed(1)}s</div>
    `;
    const cdEl = respawnEl.querySelector('#slmp-cd-val');
    respawnEl.classList.remove('slmp-hidden');

    if (localDeathTimer) clearInterval(localDeathTimer);
    localDeathTimer = setInterval(() => {
      rem = Math.max(0, rem - 0.1);
      if (cdEl) cdEl.textContent = `${rem.toFixed(1)}s`;
      if (rem <= 0) {
        clearInterval(localDeathTimer);
        localDeathTimer = null;
      }
    }, 100);
  }

  function hideRespawnBanner() {
    if (localDeathTimer) {
      clearInterval(localDeathTimer);
      localDeathTimer = null;
    }
    respawnEl.classList.add('slmp-hidden');
  }

  function renderScoreboard() {
    if (!currentRoom) return;
    const isTdm = currentRoom.mode === 'tdm';
    const renderRows = (list) => list.map((p) => `<tr style="opacity:${p.alive ? 1 : 0.55}">
      <td><b>${p.name}</b>${p.id === myPlayerId ? ' <span style="color:#38bdf8">(Bạn)</span>' : ''}</td>
      <td>${p.alive ? '<span style="color:#4ade80">● Sống</span>' : '<span style="color:#f87171">💀 Hạ</span>'}</td>
      <td>${(WEAPONS[p.activeWeapon] && WEAPONS[p.activeWeapon].name) || 'USP-S'}</td>
      <td style="color:#4ade80">$${p.money ?? 0}</td>
      <td><b>${p.kills}</b> / ${p.deaths}</td>
    </tr>`).join('');
    if (isTdm) {
      const teamA = currentRoom.players.filter((p) => p.team === 'blue').sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      const teamB = currentRoom.players.filter((p) => p.team === 'red').sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      boardEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span class="slmp-kicker">SALTLINE PvP • PHÒNG ${currentRoom.roomCode} • ROUND ${currentRoom.round || 1}</span>
          <span style="font-weight:800;font-size:13px"><span style="color:#38bdf8">🔵 ĐỘI A ${currentRoom.scores.blue}</span> : <span style="color:#fb7185">${currentRoom.scores.red} ĐỘI B 🔴</span></span>
        </div>
        <div style="font-size:12px;font-weight:800;color:#38bdf8;margin:6px 0 2px">🛡️ ĐỘI A — CT (XANH) (${teamA.length}/4)</div>
        <table>
          <thead><tr><th>Người chơi</th><th>Trạng thái</th><th>Vũ khí</th><th>$</th><th>K / D</th></tr></thead>
          <tbody>${teamA.length ? renderRows(teamA) : '<tr><td colspan="5" style="color:#64748b;text-align:center">Trống</td></tr>'}</tbody>
        </table>
        <div style="font-size:12px;font-weight:800;color:#fb7185;margin:10px 0 2px">🛡️ ĐỘI B — T (ĐỎ) (${teamB.length}/4)</div>
        <table>
          <thead><tr><th>Người chơi</th><th>Trạng thái</th><th>Vũ khí</th><th>$</th><th>K / D</th></tr></thead>
          <tbody>${teamB.length ? renderRows(teamB) : '<tr><td colspan="5" style="color:#64748b;text-align:center">Trống</td></tr>'}</tbody>
        </table>
      `;
      return;
    }
    const sorted = [...currentRoom.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    boardEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span class="slmp-kicker">SALTLINE PvP • PHÒNG ${currentRoom.roomCode} • ROUND ${currentRoom.round || 1}</span>
        <span class="slmp-muted">ĐẤU ĐƠN (FFA) • ${currentRoom.players.length}/${currentRoom.maxPlayers || 8}</span>
      </div>
      <table>
        <thead><tr><th>Người chơi</th><th>Trạng thái</th><th>Vũ khí</th><th>$</th><th>K / D</th></tr></thead>
        <tbody>${renderRows(sorted)}</tbody>
      </table>
    `;
  }

  function showEndOverlay(winner) {
    const isHost = currentRoom && currentRoom.hostPlayerId === myPlayerId;
    const sorted = currentRoom ? [...currentRoom.players].sort((a, b) => b.kills - a.kills) : [];
    endEl.innerHTML = `
      <div class="slmp-modal" style="max-width:480px;text-align:center">
        <div class="slmp-kicker">KẾT THÚC TRẬN ĐẤU</div>
        <h2 class="slmp-title" style="color:#fb923c;margin-bottom:14px">🏆 ${winner} CHIẾN THẮNG!</h2>
        <div class="slmp-players">
          ${sorted.map((p) => `<div class="slmp-p-row ${p.team}"><span><b>${p.name}</b></span><span>${p.kills} Kills / ${p.deaths} Deaths</span></div>`).join('')}
        </div>
        <div style="display:flex;gap:10px;justify-content:center;margin-top:16px">
          ${isHost ? '<button class="slmp-btn primary" id="slmp-rematch">ĐẤU LẠI NGAY</button>' : '<span class="slmp-muted">Đang chờ chủ phòng bấm Đấu lại...</span>'}
          <button class="slmp-btn danger" id="slmp-leave-end">RỜI PHÒNG</button>
        </div>
      </div>
    `;
    endEl.classList.remove('slmp-hidden');
    const rmBtn = endEl.querySelector('#slmp-rematch');
    if (rmBtn) rmBtn.onclick = () => socket.emit('sl:rematch');
    endEl.querySelector('#slmp-leave-end').onclick = () => leaveOnlineRoom();
  }

  function hideEndOverlay() { endEl.classList.add('slmp-hidden'); }

  function openLobby() {
    ensureSocket();
    lobbyError = '';
    lobbyEl.classList.remove('slmp-hidden');
    refreshOpenRooms();
    renderLobby();
  }

  function closeLobby() { lobbyEl.classList.add('slmp-hidden'); }

  function refreshOpenRooms() {
    if (!socket) return;
    socket.emit('sl:list_rooms', {}, (res) => {
      if (res && res.ok) { openRooms = res.rooms || []; renderLobby(); }
    });
  }

  function syncPauseMenuButtons() {
    const actions = document.querySelector('.m-screen[data-s="paused"] .m-actions');
    if (!actions) return;

    const restartBtn = actions.querySelector('button[data-act="restart"]');
    if (restartBtn) {
      if (!restartBtn.dataset.slmpGuarded) {
        restartBtn.dataset.slmpGuarded = '1';
        restartBtn.addEventListener('click', (ev) => {
          if (mpActive) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
          }
        }, true);
      }
      restartBtn.style.display = mpActive ? 'none' : '';
    }

    let leaveBtn = actions.querySelector('#slmp-pause-leave');
    if (!leaveBtn) {
      leaveBtn = document.createElement('button');
      leaveBtn.id = 'slmp-pause-leave';
      leaveBtn.className = 'btn';
      leaveBtn.type = 'button';
      leaveBtn.style.cssText = 'border-color:rgba(239,68,68,0.65);color:#fca5a5;';
      leaveBtn.textContent = 'Thoát trận (Về sảnh)';
      leaveBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        leaveOnlineRoom();
      });
      actions.appendChild(leaveBtn);
    }
    leaveBtn.style.display = mpActive ? '' : 'none';

    let homeBtn = actions.querySelector('#slmp-pause-home');
    if (!homeBtn) {
      homeBtn = document.createElement('button');
      homeBtn.id = 'slmp-pause-home';
      homeBtn.className = 'btn';
      homeBtn.type = 'button';
      homeBtn.textContent = 'Thoát game (Về trang chủ)';
      homeBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (socket && currentRoom) socket.emit('sl:leave_room');
        window.location.href = '/';
      });
      actions.appendChild(homeBtn);
    }
  }

  function leaveOnlineRoom() {
    if (socket) socket.emit('sl:leave_room');
    currentRoom = null;
    deactivatePvpHooks();
    if (origMenusShow) origMenusShow('none');
    if (G && G.input && G.input.exitLock) G.input.exitLock();
    syncPauseMenuButtons();
    showHud(false);
    hideEndOverlay();
    hideRespawnBanner();
    openLobby();
  }

  function renderLobby() {
    if (lobbyEl.classList.contains('slmp-hidden')) return;
    const savedName = localStorage.getItem(NAME_KEY) || `Breacher-${Math.floor(100 + Math.random() * 900)}`;

    if (currentRoom) {
      const isHost = currentRoom.hostPlayerId === myPlayerId;
      const me = getMyPlayer();
      const isPlaying = currentRoom.status === 'PLAYING';
      const maxPerTeam = Math.ceil((currentRoom.maxPlayers || 8) / 2);
      const teamA = currentRoom.players.filter((p) => p.team === 'blue');
      const teamB = currentRoom.players.filter((p) => p.team === 'red');
      const renderSlot = (p, teamKey, teamTag) => {
        if (!p) {
          const canClickJoin = !isPlaying && currentRoom.mode === 'tdm' && me && me.team !== teamKey;
          return `<div class="slmp-slot ${canClickJoin ? 'empty-joinable' : ''}" ${canClickJoin ? `data-switch-team="${teamKey}"` : ''}>
            <span class="slmp-muted" style="font-size:12px">${canClickJoin ? `＋ Vị trí trống — bấm để vào Đội ${teamTag}` : 'Vị trí trống'}</span>
          </div>`;
        }
        const stateCls = isPlaying ? (p.alive ? 'playing' : 'dead') : 'ready';
        const stateTxt = isPlaying
          ? (p.alive ? `🎮 Đang trong trận • ${p.kills}/${p.deaths} K/D` : `💀 Đã hạ • ${p.kills}/${p.deaths} K/D`)
          : `🟢 Sẵn sàng • ${OPERATOR_LABELS[p.skinId] || 'OP'}`;
        return `<div class="slmp-slot occupied ${p.id === myPlayerId ? 'me' : ''}">
          <div class="slmp-avatar ${teamKey}">${teamTag}</div>
          <div class="slmp-slot-info">
            <span class="slmp-slot-name">
              ${p.name}
              ${p.id === currentRoom.hostPlayerId ? '<span class="slmp-badge host">👑 HOST</span>' : ''}
              ${p.id === myPlayerId ? '<span class="slmp-badge you">BẠN</span>' : ''}
            </span>
            <span class="slmp-slot-state ${stateCls}">${stateTxt}</span>
          </div>
        </div>`;
      };

      const rosterHtml = currentRoom.mode === 'tdm'
        ? `<div class="slmp-teams">
            <div class="slmp-team-box blue">
              <div class="slmp-team-head">
                <div>
                  <h3 class="slmp-team-title">🛡️ ĐỘI A — CT (XANH) (${teamA.length}/${maxPerTeam})</h3>
                  <span class="slmp-team-sub">Căn cứ CT • Chống khủng bố</span>
                </div>
                ${!isPlaying && me && me.team !== 'blue'
                  ? `<button class="slmp-switch-btn blue" id="slmp-sw-blue" ${teamA.length >= maxPerTeam ? 'disabled' : ''}>${teamA.length >= maxPerTeam ? 'ĐÃ ĐẦY' : 'CHUYỂN QUA A'}</button>`
                  : ''}
              </div>
              <div class="slmp-slots">
                ${Array.from({ length: maxPerTeam }, (_, idx) => renderSlot(teamA[idx], 'blue', 'A')).join('')}
              </div>
            </div>
            <div class="slmp-team-box red">
              <div class="slmp-team-head">
                <div>
                  <h3 class="slmp-team-title">🛡️ ĐỘI B — T (ĐỎ) (${teamB.length}/${maxPerTeam})</h3>
                  <span class="slmp-team-sub">Căn cứ T • Cổng vòm</span>
                </div>
                ${!isPlaying && me && me.team !== 'red'
                  ? `<button class="slmp-switch-btn red" id="slmp-sw-red" ${teamB.length >= maxPerTeam ? 'disabled' : ''}>${teamB.length >= maxPerTeam ? 'ĐÃ ĐẦY' : 'CHUYỂN QUA B'}</button>`
                  : ''}
              </div>
              <div class="slmp-slots">
                ${Array.from({ length: maxPerTeam }, (_, idx) => renderSlot(teamB[idx], 'red', 'B')).join('')}
              </div>
            </div>
          </div>`
        : `<div class="slmp-teams">
            <div class="slmp-slots">${Array.from({ length: 4 }, (_, idx) => renderSlot(currentRoom.players[idx], 'ffa', String(idx + 1))).join('')}</div>
            <div class="slmp-slots">${Array.from({ length: 4 }, (_, idx) => renderSlot(currentRoom.players[idx + 4], 'ffa', String(idx + 5))).join('')}</div>
          </div>`;

      lobbyEl.innerHTML = `
        <div class="slmp-modal">
          <div class="slmp-head">
            <div>
              <div class="slmp-kicker" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span>SALTLINE ONLINE • PHÒNG PvP</span>
                <span class="slmp-status-pill ${isPlaying ? 'playing' : 'lobby'}">${isPlaying ? `🔥 ĐANG TRONG TRẬN • ROUND ${currentRoom.round || 1} (${currentRoom.scores.blue}:${currentRoom.scores.red})` : '⏳ ĐANG CHỜ TRONG SẢNH'}</span>
              </div>
              <h2 class="slmp-title" style="display:flex;align-items:center;gap:8px;margin-top:4px">
                MÃ PHÒNG: <span style="color:#fb923c">${currentRoom.roomCode}</span>
                <button class="slmp-close" id="slmp-copy-code" style="font-size:11px;padding:4px 8px">📋 Copy</button>
                <span style="font-size:13px;color:#94a3b8">(${currentRoom.players.length}/${currentRoom.maxPlayers || 8})</span>
              </h2>
            </div>
            <button class="slmp-btn danger" id="slmp-leave">Rời phòng</button>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:10px">
            <div class="slmp-seg" style="width:250px">
              <button class="${currentRoom.mode === 'tdm' ? 'active' : ''}" id="slmp-m-tdm" ${isHost && !isPlaying ? '' : 'disabled'}>🔵🔴 Đội A-B (4v4)</button>
              <button class="${currentRoom.mode === 'ffa' ? 'active' : ''}" id="slmp-m-ffa" ${isHost && !isPlaying ? '' : 'disabled'}>⚔️ Đấu Đơn (FFA)</button>
            </div>
            <div class="slmp-seg" style="width:330px">
              <button class="${(currentRoom.mapId || 'cs_italy') === 'cs_italy' ? 'active' : ''}" id="slmp-map-italy" ${isHost && !isPlaying ? '' : 'disabled'}>🏛️ cs_italy</button>
              <button class="${currentRoom.mapId === 'cs_minecraft' ? 'active' : ''}" id="slmp-map-mc" ${isHost && !isPlaying ? '' : 'disabled'}>🧱 Minecraft DM</button>
              <button class="${currentRoom.mapId === 'berth4' ? 'active' : ''}" id="slmp-map-berth" ${isHost && !isPlaying ? '' : 'disabled'}>🚢 Berth 4</button>
            </div>
            <div class="slmp-seg" style="width:260px">
              <button class="${(currentRoom.economyMode || 'cs') === 'cs' ? 'active' : ''}" id="slmp-ec-cs" ${isHost && !isPlaying ? '' : 'disabled'}>💰 Kinh tế CS ($1500)</button>
              <button class="${currentRoom.economyMode === 'free' ? 'active' : ''}" id="slmp-ec-free" ${isHost && !isPlaying ? '' : 'disabled'}>💎 Tự do ($99k)</button>
            </div>
          </div>
          ${rosterHtml}
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:10px">
            <span class="slmp-muted">19 súng Blender • <b>[B]</b> Mua • <b>[Giữ Q]</b> Ngắm • <b>[4][5]</b> Bom • <b>[TAB]</b> Bảng điểm</span>
            ${isPlaying
              ? '<button class="slmp-btn primary" id="slmp-resume">🎮 QUAY LẠI TRẬN ĐẤU</button>'
              : (isHost ? '<button class="slmp-btn primary" id="slmp-start">🎯 BẮT ĐẦU TRẬN ĐẤU PvP</button>' : '<span class="slmp-muted">Đang chờ chủ phòng bắt đầu...</span>')}
          </div>
        </div>
      `;
      lobbyEl.querySelector('#slmp-leave').onclick = () => leaveOnlineRoom();
      const copyBtn = lobbyEl.querySelector('#slmp-copy-code');
      if (copyBtn) {
        copyBtn.onclick = () => {
          if (navigator.clipboard) navigator.clipboard.writeText(currentRoom.roomCode).catch(() => {});
          copyBtn.textContent = '✅ Đã copy';
          setTimeout(() => { copyBtn.textContent = '📋 Copy'; }, 1400);
        };
      }
      const startBtn = lobbyEl.querySelector('#slmp-start');
      if (startBtn) startBtn.onclick = () => socket.emit('sl:start_match');
      const resumeBtn = lobbyEl.querySelector('#slmp-resume');
      if (resumeBtn) resumeBtn.onclick = () => closeLobby();
      if (isHost && !isPlaying) {
        lobbyEl.querySelector('#slmp-m-ffa').onclick = () => socket.emit('sl:set_mode', { mode: 'ffa' });
        lobbyEl.querySelector('#slmp-m-tdm').onclick = () => socket.emit('sl:set_mode', { mode: 'tdm' });
        lobbyEl.querySelector('#slmp-map-italy').onclick = () => socket.emit('sl:set_map', { mapId: 'cs_italy' });
        lobbyEl.querySelector('#slmp-map-mc').onclick = () => socket.emit('sl:set_map', { mapId: 'cs_minecraft' });
        lobbyEl.querySelector('#slmp-map-berth').onclick = () => socket.emit('sl:set_map', { mapId: 'berth4' });
        lobbyEl.querySelector('#slmp-ec-cs').onclick = () => socket.emit('sl:set_economy', { economyMode: 'cs' });
        lobbyEl.querySelector('#slmp-ec-free').onclick = () => socket.emit('sl:set_economy', { economyMode: 'free' });
      }
      const swB = lobbyEl.querySelector('#slmp-sw-blue');
      const swR = lobbyEl.querySelector('#slmp-sw-red');
      if (swB && me && me.team !== 'blue') swB.onclick = () => socket.emit('sl:switch_team', { team: 'blue' });
      if (swR && me && me.team !== 'red') swR.onclick = () => socket.emit('sl:switch_team', { team: 'red' });
      lobbyEl.querySelectorAll('[data-switch-team]').forEach((el) => {
        el.onclick = () => socket.emit('sl:switch_team', { team: el.getAttribute('data-switch-team') });
      });
      return;
    }

    lobbyEl.innerHTML = `
      <div class="slmp-modal">
        <div class="slmp-head">
          <div>
            <div class="slmp-kicker">SALTLINE • 19 BLENDER WEAPONS • 6 CS OPERATORS</div>
            <h2 class="slmp-title">SALTLINE ONLINE PvP (ĐỘI A-B 4v4 + KHO SÚNG CS)</h2>
          </div>
          <button class="slmp-close" id="slmp-close">✕ Đóng (Chơi Solo • B đổi súng)</button>
        </div>
        ${lobbyError ? `<div class="slmp-err">${lobbyError}</div>` : ''}
        <div class="slmp-grid">
          <div class="slmp-box">
            <div><label class="slmp-label">Tên chiến binh</label><input class="slmp-input" id="slmp-name" maxlength="18" value="${savedName}" /></div>
            <div><label class="slmp-label">Chế độ chơi</label><div class="slmp-seg"><button id="slmp-mode-tdm" class="${selectedMode === 'tdm' ? 'active' : ''}">🔵🔴 Đội A-B (4v4)</button><button id="slmp-mode-ffa" class="${selectedMode === 'ffa' ? 'active' : ''}">⚔️ Đấu Đơn (FFA)</button></div></div>
            <div><label class="slmp-label">Bản đồ thi đấu</label><div class="slmp-seg"><button id="slmp-pick-italy" class="${selectedMap === 'cs_italy' ? 'active' : ''}">🏛️ cs_italy</button><button id="slmp-pick-mc" class="${selectedMap === 'cs_minecraft' ? 'active' : ''}">🧱 Minecraft</button><button id="slmp-pick-berth" class="${selectedMap === 'berth4' ? 'active' : ''}">🚢 Berth 4</button></div></div>
            <button class="slmp-btn primary" id="slmp-create">+ TẠO PHÒNG PvP MỚI</button>
            <div style="border-top:1px solid rgba(148,163,184,0.16);padding-top:10px">
              <label class="slmp-label">Vào nhanh bằng mã phòng</label>
              <div class="slmp-join-row"><input class="slmp-input" id="slmp-code" placeholder="VD: SLABCD" style="text-transform:uppercase" /><button class="slmp-btn cyan" id="slmp-join">VÀO</button></div>
            </div>
          </div>
          <div class="slmp-box">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="slmp-label" style="margin:0">Phòng đang mở (${openRooms.length})</span>
              <button class="slmp-close" id="slmp-refresh" style="font-size:11px;padding:4px 8px">Làm mới</button>
            </div>
            <div class="slmp-room-list">
              ${openRooms.length === 0
                ? '<div class="slmp-muted" style="text-align:center;padding:28px 8px">Chưa có phòng nào. Đóng popup rồi nhấn <b>[B]</b> để thử ngay 19 vũ khí Blender!</div>'
                : openRooms.map((r) => {
                  const playing = r.status === 'PLAYING';
                  const roster = Array.isArray(r.players) ? r.players : [];
                  return `<div class="slmp-room-card">
                    <div class="slmp-room-top">
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                        <span class="slmp-code">${r.roomCode}</span>
                        <span class="slmp-status-pill ${playing ? 'playing' : 'lobby'}">${playing ? `🔥 Đang trong trận • R${r.round || 1}` : '⏳ Đang chờ'}</span>
                      </div>
                      ${r.joinable ? `<button class="slmp-btn cyan slmp-join-item" data-code="${r.roomCode}" style="padding:6px 12px;font-size:11px">${playing ? 'Vào chiến' : 'Tham gia'}</button>` : '<span class="slmp-muted">Đầy</span>'}
                    </div>
                    <div class="slmp-room-teams">
                      ${r.mode === 'tdm'
                        ? `<span class="slmp-pill-a">🔵 Đội A ${r.blueCount ?? 0}/4</span><span class="slmp-muted">VS</span><span class="slmp-pill-b">🔴 Đội B ${r.redCount ?? 0}/4</span>`
                        : `<span class="slmp-muted">⚔️ FFA • ${r.playerCount}/${r.maxPlayers || 8}</span>`}
                      <span class="slmp-muted">• ${r.mapId === 'berth4' ? 'Berth 4' : (r.mapId === 'cs_minecraft' ? '🧱 Minecraft DM' : '🏛️ cs_italy')}</span>
                    </div>
                    ${roster.length ? `<div class="slmp-room-roster">${roster.map((p) => `<span class="slmp-roster-chip ${p.team}">${p.team === 'blue' ? 'A' : p.team === 'red' ? 'B' : '•'} ${p.name}${playing ? (p.alive ? ' 🟢' : ' 💀') : ''}</span>`).join('')}</div>` : ''}
                  </div>`;
                }).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
    lobbyEl.querySelector('#slmp-close').onclick = () => closeLobby();
    lobbyEl.querySelector('#slmp-refresh').onclick = () => refreshOpenRooms();
    lobbyEl.querySelector('#slmp-mode-ffa').onclick = () => { selectedMode = 'ffa'; renderLobby(); };
    lobbyEl.querySelector('#slmp-mode-tdm').onclick = () => { selectedMode = 'tdm'; renderLobby(); };
    lobbyEl.querySelector('#slmp-pick-italy').onclick = () => { selectedMap = 'cs_italy'; renderLobby(); };
    lobbyEl.querySelector('#slmp-pick-mc').onclick = () => { selectedMap = 'cs_minecraft'; renderLobby(); };
    lobbyEl.querySelector('#slmp-pick-berth').onclick = () => { selectedMap = 'berth4'; renderLobby(); };
    const getName = () => {
      const val = (lobbyEl.querySelector('#slmp-name')?.value || '').trim() || 'Breacher';
      try { localStorage.setItem(NAME_KEY, val); } catch { /* ignore */ }
      return val;
    };
    lobbyEl.querySelector('#slmp-create').onclick = () => {
      lobbyError = '';
      socket.emit('sl:create_room', { playerName: getName(), mode: selectedMode, mapId: selectedMap }, (res) => {
        if (res && res.ok) { myPlayerId = res.playerId; currentRoom = res.room; renderLobby(); }
        else { lobbyError = (res && res.error) || 'Không thể tạo phòng.'; renderLobby(); }
      });
    };
    const doJoin = (code) => {
      if (!code) return;
      lobbyError = '';
      socket.emit('sl:join_room', { roomCode: code, playerName: getName() }, (res) => {
        if (res && res.ok) { myPlayerId = res.playerId; currentRoom = res.room; renderLobby(); }
        else { lobbyError = (res && res.error) || 'Không thể vào phòng.'; renderLobby(); }
      });
    };
    lobbyEl.querySelector('#slmp-join').onclick = () => doJoin((lobbyEl.querySelector('#slmp-code')?.value || '').trim().toUpperCase());
    lobbyEl.querySelectorAll('.slmp-join-item').forEach((btn) => { btn.onclick = () => doJoin(btn.getAttribute('data-code')); });
  }

  // ---------------------------------------------------------------------------
  // 13. Boot watcher
  // ---------------------------------------------------------------------------
  const waitBoot = setInterval(() => {
    if (window.__ready && window.__G && window.__G.scene && window.__G.player && window.__G.THREE) {
      clearInterval(waitBoot);
      G = window.__G;
      THREE = G.THREE;
      _scOrigin = new THREE.Vector3();
      _scDir = new THREE.Vector3();
      _scTarget = new THREE.Vector3();
      _scCenter = new THREE.Vector3();
      _scMuzzle = new THREE.Vector3();
      _scSpread = new THREE.Vector3();

      collectSpawnPoints();
      buildUI();
      buildWeaponRigContainer();
      installGlobalHooks();
      applyQualityMode(qualityMode);

      if (new URLSearchParams(location.search).get('mp') === '1') {
        openLobby();
      }
    }
  }, 120);
})();
