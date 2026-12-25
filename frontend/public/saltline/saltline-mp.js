(() => {
  'use strict';

  const NAME_KEY = 'saltline_mp_name';
  const QUALITY_KEY = 'saltline_quality';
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

  // Solo loadout state (so [B] Buy Menu & all 16 Blender weapons work in Solo too!)
  const soloLoadout = {
    primaryWeapon: 'pac9',
    secondaryWeapon: 'usp',
    activeWeapon: 'pac9'
  };

  // Pre-allocated scratch vectors (zero GC per shot / frame!)
  let _scOrigin, _scDir, _scTarget, _scCenter, _scMuzzle, _scSpread;

  // ---------------------------------------------------------------------------
  // 1. Complete Tactical Weapon Arsenal (All 10 Blender .glb Models + PAC-9)
  // ---------------------------------------------------------------------------
  const WEAPONS = {
    usp: {
      id: 'usp', name: 'USP-S Tactical', slot: 'secondary', price: 0,
      dmg: 24, pellets: 1, magSize: 12, reserveMax: 60, reloadSec: 1.55,
      fireDelayMs: 165, auto: false,
      baseSpread: 0.011, adsSpread: 0.0025, moveInacc: 0.012, jumpInacc: 0.055,
      recoilPitch: 0.013, recoilYaw: 0.006, bloomAdd: 0.006, maxBloom: 0.032,
      adsFov: 60, muzzleZ: -0.34, soundClass: 'silenced', opticType: 'iron_pistol', opticColor: '#4ade80', scope: false
    },
    g34: {
      id: 'g34', name: 'Glock 34 Match', slot: 'secondary', price: 500,
      dmg: 29, pellets: 1, magSize: 17, reserveMax: 85, reloadSec: 1.5,
      fireDelayMs: 135, auto: false,
      baseSpread: 0.012, adsSpread: 0.0028, moveInacc: 0.01, jumpInacc: 0.05,
      recoilPitch: 0.015, recoilYaw: 0.008, bloomAdd: 0.007, maxBloom: 0.036,
      adsFov: 60, muzzleZ: -0.30, soundClass: 'pistol', opticType: 'reddot', opticColor: '#ef4444', scope: false
    },
    deagle: {
      id: 'deagle', name: 'Desert Eagle .50', slot: 'secondary', price: 650,
      dmg: 56, pellets: 1, magSize: 7, reserveMax: 35, reloadSec: 1.85,
      fireDelayMs: 360, auto: false,
      baseSpread: 0.010, adsSpread: 0.0018, moveInacc: 0.024, jumpInacc: 0.08,
      recoilPitch: 0.048, recoilYaw: 0.016, bloomAdd: 0.018, maxBloom: 0.06,
      adsFov: 56, muzzleZ: -0.32, soundClass: 'deagle', opticType: 'iron_pistol', opticColor: '#ef4444', scope: false
    },
    m3: {
      id: 'm3', name: 'M3 Super 90', slot: 'primary', price: 1500,
      dmg: 19, pellets: 7, magSize: 8, reserveMax: 32, reloadSec: 2.35,
      fireDelayMs: 740, auto: false, pumpAction: true,
      baseSpread: 0.058, adsSpread: 0.042, moveInacc: 0.016, jumpInacc: 0.04,
      recoilPitch: 0.056, recoilYaw: 0.022, bloomAdd: 0.01, maxBloom: 0.03,
      adsFov: 62, muzzleZ: -0.58, soundClass: 'shotgun', opticType: 'ghost_ring', opticColor: '#4ade80', scope: false
    },
    mp5: {
      id: 'mp5', name: 'MP5 Navy', slot: 'primary', price: 1200,
      dmg: 22, pellets: 1, magSize: 30, reserveMax: 120, reloadSec: 1.9,
      fireDelayMs: 82, auto: true,
      baseSpread: 0.018, adsSpread: 0.0055, moveInacc: 0.011, jumpInacc: 0.045,
      recoilPitch: 0.009, recoilYaw: 0.007, bloomAdd: 0.0045, maxBloom: 0.042,
      adsFov: 56, muzzleZ: -0.46, soundClass: 'smg', opticType: 'reddot', opticColor: '#ef4444', scope: false
    },
    p90: {
      id: 'p90', name: 'FN P90', slot: 'primary', price: 1800,
      dmg: 20, pellets: 1, magSize: 50, reserveMax: 150, reloadSec: 2.3,
      fireDelayMs: 68, auto: true,
      baseSpread: 0.022, adsSpread: 0.007, moveInacc: 0.008, jumpInacc: 0.04,
      recoilPitch: 0.008, recoilYaw: 0.006, bloomAdd: 0.0038, maxBloom: 0.046,
      adsFov: 56, muzzleZ: -0.42, soundClass: 'smg', opticType: 'reddot', opticColor: '#ef4444', scope: false
    },
    pac9: {
      id: 'pac9', name: 'PAC-9 Carbine', slot: 'primary', price: 0,
      dmg: 28, pellets: 1, magSize: 30, reserveMax: 150, reloadSec: 2.1,
      fireDelayMs: 85, auto: true,
      baseSpread: 0.012, adsSpread: 0.0015, moveInacc: 0.013, jumpInacc: 0.04,
      recoilPitch: 0.012, recoilYaw: 0.008, bloomAdd: 0.005, maxBloom: 0.04,
      adsFov: 52, muzzleZ: -0.52, soundClass: 'rifle', opticType: 'native', opticColor: '#4ade80', scope: false
    },
    ak47: {
      id: 'ak47', name: 'AK-47 (Blender)', slot: 'primary', price: 2500,
      dmg: 38, pellets: 1, magSize: 30, reserveMax: 90, reloadSec: 2.15,
      fireDelayMs: 102, auto: true,
      baseSpread: 0.014, adsSpread: 0.003, moveInacc: 0.032, jumpInacc: 0.095,
      recoilPitch: 0.026, recoilYaw: 0.018, bloomAdd: 0.011, maxBloom: 0.068,
      sprayCurve: [0, 0.004, 0.012, 0.024, 0.032, 0.022, -0.008, -0.026, -0.036, -0.024, 0.015, 0.034],
      adsFov: 52, muzzleZ: -0.58, soundClass: 'ak', opticType: 'iron_ak', opticColor: '#4ade80', scope: false
    },
    m4a1: {
      id: 'm4a1', name: 'M4A1-S (Blender)', slot: 'primary', price: 2700,
      dmg: 33, pellets: 1, magSize: 25, reserveMax: 100, reloadSec: 2.0,
      fireDelayMs: 92, auto: true,
      baseSpread: 0.010, adsSpread: 0.0018, moveInacc: 0.022, jumpInacc: 0.075,
      recoilPitch: 0.016, recoilYaw: 0.010, bloomAdd: 0.0065, maxBloom: 0.046,
      sprayCurve: [0, 0.002, 0.006, 0.010, 0.014, -0.005, -0.016, -0.020, -0.012, 0.008, 0.018],
      adsFov: 50, muzzleZ: -0.58, soundClass: 'silenced', opticType: 'holo', opticColor: '#4ade80', scope: false
    },
    honey_badger: {
      id: 'honey_badger', name: 'Q Honey Badger', slot: 'primary', price: 2400,
      dmg: 31, pellets: 1, magSize: 30, reserveMax: 120, reloadSec: 1.9,
      fireDelayMs: 82, auto: true,
      baseSpread: 0.012, adsSpread: 0.0025, moveInacc: 0.017, jumpInacc: 0.06,
      recoilPitch: 0.014, recoilYaw: 0.009, bloomAdd: 0.0055, maxBloom: 0.042,
      adsFov: 52, muzzleZ: -0.52, soundClass: 'silenced', opticType: 'reddot', opticColor: '#ef4444', scope: false
    },
    awp: {
      id: 'awp', name: 'AWP Magnum (Blender)', slot: 'primary', price: 4200,
      dmg: 118, pellets: 1, magSize: 5, reserveMax: 20, reloadSec: 2.7,
      fireDelayMs: 1280, auto: false, boltAction: true,
      baseSpread: 0.048, adsSpread: 0.0005, moveInacc: 0.045, jumpInacc: 0.14,
      recoilPitch: 0.088, recoilYaw: 0.015, bloomAdd: 0.01, maxBloom: 0.04,
      adsFov: 22, muzzleZ: -0.68, soundClass: 'sniper', opticType: 'sniper', opticColor: '#ef4444', scope: true
    },
    mac10: {
      id: 'mac10', name: 'MAC-10 SMG', slot: 'primary', price: 1050,
      dmg: 21, pellets: 1, magSize: 30, reserveMax: 120, reloadSec: 1.85,
      fireDelayMs: 60, auto: true,
      baseSpread: 0.025, adsSpread: 0.0085, moveInacc: 0.009, jumpInacc: 0.042,
      recoilPitch: 0.011, recoilYaw: 0.012, bloomAdd: 0.005, maxBloom: 0.055,
      adsFov: 58, muzzleZ: -0.34, soundClass: 'smg', opticType: 'iron_pistol', opticColor: '#4ade80', scope: false
    },
    famas: {
      id: 'famas', name: 'FAMAS F1', slot: 'primary', price: 2050,
      dmg: 29, pellets: 1, magSize: 25, reserveMax: 90, reloadSec: 2.1,
      fireDelayMs: 84, auto: true,
      baseSpread: 0.013, adsSpread: 0.0028, moveInacc: 0.020, jumpInacc: 0.068,
      recoilPitch: 0.015, recoilYaw: 0.010, bloomAdd: 0.006, maxBloom: 0.046,
      adsFov: 52, muzzleZ: -0.52, soundClass: 'rifle', opticType: 'iron_ak', opticColor: '#4ade80', scope: false
    },
    aug: {
      id: 'aug', name: 'Steyr AUG A3', slot: 'primary', price: 3300,
      dmg: 32, pellets: 1, magSize: 30, reserveMax: 90, reloadSec: 2.25,
      fireDelayMs: 88, auto: true, hideModelInAds: true,
      baseSpread: 0.012, adsSpread: 0.0014, moveInacc: 0.022, jumpInacc: 0.072,
      recoilPitch: 0.014, recoilYaw: 0.009, bloomAdd: 0.0055, maxBloom: 0.044,
      adsFov: 36, muzzleZ: -0.54, soundClass: 'rifle', opticType: 'acog', opticColor: '#4ade80', scope: false
    },
    sg553: {
      id: 'sg553', name: 'SG 553 Scoped', slot: 'primary', price: 3000,
      dmg: 36, pellets: 1, magSize: 30, reserveMax: 90, reloadSec: 2.25,
      fireDelayMs: 92, auto: true, hideModelInAds: true,
      baseSpread: 0.012, adsSpread: 0.0012, moveInacc: 0.024, jumpInacc: 0.078,
      recoilPitch: 0.017, recoilYaw: 0.011, bloomAdd: 0.0065, maxBloom: 0.050,
      adsFov: 34, muzzleZ: -0.56, soundClass: 'ak', opticType: 'acog', opticColor: '#ef4444', scope: false
    },
    ssg08: {
      id: 'ssg08', name: 'SSG 08 Scout', slot: 'primary', price: 1700,
      dmg: 82, pellets: 1, magSize: 10, reserveMax: 50, reloadSec: 2.15,
      fireDelayMs: 920, auto: false, boltAction: true,
      baseSpread: 0.032, adsSpread: 0.0007, moveInacc: 0.025, jumpInacc: 0.012,
      recoilPitch: 0.048, recoilYaw: 0.010, bloomAdd: 0.008, maxBloom: 0.030,
      adsFov: 26, muzzleZ: -0.64, soundClass: 'sniper', opticType: 'sniper', opticColor: '#4ade80', scope: true
    },
    m249: {
      id: 'm249', name: 'M249 SAW (51)', slot: 'primary', price: 5200,
      dmg: 32, pellets: 1, magSize: 100, reserveMax: 200, reloadSec: 3.1,
      fireDelayMs: 78, auto: true,
      baseSpread: 0.020, adsSpread: 0.0045, moveInacc: 0.030, jumpInacc: 0.095,
      recoilPitch: 0.018, recoilYaw: 0.014, bloomAdd: 0.0055, maxBloom: 0.068,
      adsFov: 52, muzzleZ: -0.66, soundClass: 'lmg', opticType: 'iron_ak', opticColor: '#4ade80', scope: false
    }
  };

  // All 16 unified Blender GLB weapons (Blender +Y muzzle => glTF -Z FORWARD, Blender Z=0 => exact sight axis!)
  // adsY / adsZ calibrate sight-picture clearance & prevent rifle stocks clipping viewCamera near plane.
  const WEAPON_GLB_FILES = {
    ak47:         { url: '/saltline/models/weapons/ak47.glb?v=11',         targetLen: 0.86, offsetZ: -0.10, adsY: -0.013, adsZ: -0.11 },
    m4a1:         { url: '/saltline/models/weapons/m4a1.glb?v=11',         targetLen: 0.84, offsetZ: -0.10, adsY:  0,      adsZ: -0.08 },
    awp:          { url: '/saltline/models/weapons/awp.glb?v=11',          targetLen: 1.00, offsetZ: -0.12, adsY:  0,      adsZ: -0.14 },
    m3:           { url: '/saltline/models/weapons/m3.glb?v=11',           targetLen: 0.90, offsetZ: -0.10, adsY: -0.015, adsZ: -0.12 },
    deagle:       { url: '/saltline/models/weapons/deagle.glb?v=11',       targetLen: 0.28, offsetZ: -0.18, adsY: -0.014, adsZ:  0    },
    p90:          { url: '/saltline/models/weapons/p90.glb?v=11',          targetLen: 0.50, offsetZ: -0.06, adsY:  0,      adsZ: -0.06 },
    mp5:          { url: '/saltline/models/weapons/mp5.glb?v=11',          targetLen: 0.64, offsetZ: -0.09, adsY:  0,      adsZ: -0.08 },
    usp:          { url: '/saltline/models/weapons/usp.glb?v=11',          targetLen: 0.34, offsetZ: -0.18, adsY: -0.010, adsZ:  0    },
    honey_badger: { url: '/saltline/models/weapons/honey_badger.glb?v=11', targetLen: 0.70, offsetZ: -0.09, adsY:  0,      adsZ: -0.08 },
    g34:          { url: '/saltline/models/weapons/g34.glb?v=11',          targetLen: 0.25, offsetZ: -0.18, adsY:  0,      adsZ:  0    },
    m249:         { url: '/saltline/models/weapons/m249.glb?v=11',         targetLen: 0.94, offsetZ: -0.11, adsY: -0.020, adsZ: -0.13 },
    aug:          { url: '/saltline/models/weapons/aug.glb?v=11',          targetLen: 0.78, offsetZ: -0.09, adsY:  0,      adsZ: -0.08 },
    sg553:        { url: '/saltline/models/weapons/sg553.glb?v=11',        targetLen: 0.82, offsetZ: -0.10, adsY:  0,      adsZ: -0.11 },
    ssg08:        { url: '/saltline/models/weapons/ssg08.glb?v=11',        targetLen: 0.96, offsetZ: -0.12, adsY:  0,      adsZ: -0.13 },
    famas:        { url: '/saltline/models/weapons/famas.glb?v=11',        targetLen: 0.76, offsetZ: -0.09, adsY: -0.020, adsZ: -0.09 },
    mac10:        { url: '/saltline/models/weapons/mac10.glb?v=11',        targetLen: 0.34, offsetZ: -0.15, adsY: -0.022, adsZ: -0.02 }
  };

  const BUY_CATEGORIES = [
    {
      key: '1',
      label: '1. PISTOLS',
      items: [
        { key: '1', id: 'usp', price: 0, label: 'USP-S Tactical (Giảm thanh)' },
        { key: '2', id: 'g34', price: 500, label: 'Glock 34 Match (RMR)' },
        { key: '4', id: 'deagle', price: 650, label: 'Desert Eagle .50 (Chrome)' }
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
        { key: '1', id: 'pac9', price: 0, label: 'PAC-9 Carbine (Mặc định)' },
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
    { key: '8', label: '8. EQUIPMENT', items: [{ key: '2', id: 'kevlar', price: 800, label: 'Kevlar + Helmet (+100 Giáp)' }] }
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
  const fpWeaponModels = {};
  const fpWeaponLoading = new Set();
  let fpRecoilZ = 0;
  let fpRecoilPitch = 0;
  let fpMuzzleFlash = null;
  let fpMuzzleTimer = 0;
  let gltfLoaderPromise = null;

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

  function getActiveWeaponId() {
    const me = getMyPlayer();
    return (me && me.activeWeapon) || 'pac9';
  }

  function getActiveWeaponDef() {
    return WEAPONS[getActiveWeaponId()] || WEAPONS.pac9;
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

  function ensureWeaponModelLoaded(id) {
    const cfg = WEAPON_GLB_FILES[id];
    if (!cfg || !fpWeaponRig) return;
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
            // Shift to mi.sightY (0.069) so every weapon aligns dead-center with Saltline ADS.
            model.position.set(0, 0.069, cfg.offsetZ || -0.10);
            model.updateMatrixWorld(true);

            model.traverse((obj) => {
              if (obj.isMesh) {
                obj.frustumCulled = false;
                obj.castShadow = false;
                obj.receiveShadow = false;
                const mName = obj.name || '';
                const matObj = obj.material;
                const matName = Array.isArray(matObj)
                  ? matObj.map((m) => (m && m.name) || '').join(' ')
                  : ((matObj && matObj.name) || '');
                if (/lens|glass|dot_g|rmr_g/i.test(mName) || /lens|glass/i.test(matName)) {
                  if (!sharedLensGlassMat) {
                    sharedLensGlassMat = new THREE.MeshStandardMaterial({
                      color: 0x93c5fd,
                      transparent: true,
                      opacity: 0.07,
                      depthWrite: false,
                      roughness: 0.05,
                      metalness: 0.0,
                      side: THREE.DoubleSide
                    });
                  }
                  obj.material = sharedLensGlassMat;
                }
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
  }

  function mirrorAmmoToNativeHud(wId) {
    if (!G || !G.weapon || wId === 'pac9') return;
    const st = weaponAmmo[wId];
    const w = WEAPONS[wId];
    if (!st || !w) return;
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
    const hideForAds = Boolean(wDef.hideModelInAds && G.player && (G.player.ads || 0) > 0.52 && !buyMenuOpen);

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

    if (!useNativePac9) {
      ensureWeaponModelLoaded(wId);
      mirrorAmmoToNativeHud(wId);
      if (fpMuzzleFlash) fpMuzzleFlash.position.set(0.02, 0.005, wDef.muzzleZ || -0.52);
    }

    if (origPac9Children) {
      for (const ch of origPac9Children) {
        ch.visible = useNativePac9 && !awpScoped;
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
      ? { name: 'low', scale: 0.72, msaa: 0, shadow: 1024, tex: 512, volSteps: 0, ao: false, planar: 0, bloom: false, motionBlur: false, rain: 0 }
      : qualityMode === 'high'
        ? { name: 'medium', scale: 0.95, msaa: 2, shadow: 2048, tex: 1024, volSteps: 12, ao: true, planar: isCustomMap ? 0 : 0.5, bloom: true, motionBlur: false, rain: isCustomMap ? 0 : 0.75 }
        : { name: 'low', scale: 0.86, msaa: 0, shadow: 1024, tex: 1024, volSteps: 0, ao: false, planar: 0, bloom: true, motionBlur: false, rain: isCustomMap ? 0 : 0.25 };

    const shadowsOn = qualityMode !== 'fast';
    G.renderer.shadowMap.enabled = shadowsOn;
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

  function fireCustomWeapon() {
    const wId = getActiveWeaponId();
    const w = WEAPONS[wId];
    const st = weaponAmmo[wId];
    if (!w || !st || !G || !G.player || !G.camera) return;

    const now = performance.now();
    if (now - lastCustomShotAt < w.fireDelayMs) return;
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
    const sprayIdx = Math.min(customBurst, (w.sprayCurve ? w.sprayCurve.length - 1 : 0));
    const sprayYaw = w.sprayCurve ? w.sprayCurve[sprayIdx] : (Math.random() - 0.5) * w.recoilYaw * 2;
    customBurst++;
    customBloom = Math.min(w.maxBloom, customBloom + w.bloomAdd);

    if (G.player.addRecoil) {
      const adsMul = ads ? 0.62 : 1.0;
      G.player.addRecoil(w.recoilPitch * adsMul, sprayYaw * 0.45 * adsMul);
    }

    // Visual recoil & muzzle flash
    fpRecoilZ = Math.min(0.15, fpRecoilZ + 0.055 + w.recoilPitch * 0.9);
    fpRecoilPitch = Math.min(0.24, fpRecoilPitch + 0.04 + w.recoilPitch * 1.45);
    fpMuzzleTimer = w.soundClass === 'sniper' ? 0.08 : 0.05;
    chBloom = Math.min(20, chBloom + 5 + w.recoilPitch * 110);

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

    // 2-stage AWP / SSG08 zoom (right-click cycles 4x -> 8x -> hip; hold Q keeps scoped)
    const adsHeld = rawAdsHeld;
    if (w.scope && adsHeld && !prevAdsHeld && customReloadT < 0 && customBoltT <= 0.15) {
      awpZoomStage = (awpZoomStage + 1) % 3;
      qAdsToggle = awpZoomStage > 0;
      playMechanicalClick(980, 0.03, 0.1);
    }
    prevAdsHeld = adsHeld;

    // Fire trigger (semi vs auto)
    const fireHeld = Boolean(G.input.fire);
    const justPressed = fireHeld && !prevFireHeld;
    prevFireHeld = fireHeld;
    if (!fireHeld) dryClickLocked = false;
    if ((w.auto ? fireHeld : justPressed) && !G.player.sprinting) {
      fireCustomWeapon();
    }

    // Animate rig (recoil + equip raise + reload tilt + bolt/pump dip + muzzle flash)
    if (fpWeaponRig && fpWeaponRig.visible) {
      fpRecoilZ = Math.max(0, fpRecoilZ - dt * 0.95);
      fpRecoilPitch = Math.max(0, fpRecoilPitch - dt * 1.55);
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

      fpWeaponRig.position.set(
        relFrac * -0.04,
        -eqDrop * 0.16 - relFrac * 0.11 - boltDip * 0.035 + adsOffY * adsF,
        fpRecoilZ + adsOffZ * adsF
      );
      fpWeaponRig.rotation.set(
        fpRecoilPitch - eqDrop * 0.42 - relFrac * 0.45 + boltDip * 0.18,
        relFrac * 0.28,
        relFrac * -0.35 + boltDip * 0.14
      );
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

  async function ensureOperatorModelLoaded(skinId) {
    if (!skinId || operatorTemplates.has(skinId) || operatorLoading.has(skinId)) return;
    operatorLoading.add(skinId);
    try {
      const loader = await ensureGltfLoader();
      const gltf = await new Promise((resolve, reject) => {
        loader.load(`/saltline/models/operators/${skinId}.glb?v=3`, resolve, undefined, reject);
      });
      operatorTemplates.set(skinId, gltf.scene);
      for (const entry of remotePlayers.values()) {
        if (entry.skinId === skinId) {
          upgradeOperatorToModel(entry);
        }
      }
    } catch (err) {
      console.warn('[Saltline MP] Could not load operator GLB:', skinId, err);
    } finally {
      operatorLoading.delete(skinId);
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

      .slmp-econ {
        position: absolute; left: 20px; bottom: 20px;
        display: flex; align-items: center; gap: 14px;
        background: rgba(9, 14, 23, 0.82); border: 1px solid rgba(251,146,60,0.35);
        padding: 8px 14px; border-radius: 8px;
        font: 800 15px/1 ui-monospace, monospace;
      }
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
        width: 340px; background: rgba(8, 13, 20, 0.94);
        border: 1px solid rgba(251, 146, 60, 0.65); border-radius: 10px; padding: 16px;
        font-family: ui-monospace, 'IBM Plex Mono', monospace; color: #f8fafc;
        box-shadow: 0 18px 50px rgba(0,0,0,0.7); pointer-events: auto;
      }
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

  function spawnDeathPuffs(worldPos, count = 10) {
    if (!G || !G.scene || !THREE) return;
    if (!sharedPuffGeo) sharedPuffGeo = new THREE.SphereGeometry(0.11, 7, 6);
    const matBase = new THREE.MeshBasicMaterial({ color: 0x991b1b, transparent: true, opacity: 0.72, depthWrite: false });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(sharedPuffGeo, i === 0 ? matBase : matBase.clone());
      m.position.set(
        worldPos.x + (Math.random() - 0.5) * 0.35,
        worldPos.y + 0.85 + Math.random() * 0.65,
        worldPos.z + (Math.random() - 0.5) * 0.35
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
        life: 0.55 + Math.random() * 0.35
      });
    }
  }

  function updateDeathPuffs(dt) {
    for (let i = deathPuffs.length - 1; i >= 0; i--) {
      const pf = deathPuffs[i];
      pf.age += dt;
      if (pf.age >= pf.life) {
        G.scene.remove(pf.mesh);
        pf.mesh.material.dispose();
        deathPuffs.splice(i, 1);
        continue;
      }
      pf.vy -= 4.2 * dt;
      pf.mesh.position.x += pf.vx * dt;
      pf.mesh.position.y += pf.vy * dt;
      pf.mesh.position.z += pf.vz * dt;
      const frac = 1 - pf.age / pf.life;
      pf.mesh.scale.setScalar(0.8 + (1 - frac) * 1.6);
      pf.mesh.material.opacity = frac * 0.72;
    }
  }

  function upgradeOperatorToModel(entry) {
    const skinId = entry.skinId || (entry.team === 'red' ? 't_phoenix' : 'ct_gign');
    const tpl = operatorTemplates.get(skinId);
    if (!tpl) {
      ensureOperatorModelLoaded(skinId);
      return;
    }
    if (entry.loadedSkinId === skinId && entry.modelRoot) return;

    if (entry.fallbackGroup) {
      entry.group.remove(entry.fallbackGroup);
      entry.fallbackGroup = null;
    }
    if (entry.modelRoot) {
      entry.group.remove(entry.modelRoot);
      entry.modelRoot = null;
    }

    const model = tpl.clone(true);
    model.scale.setScalar(1.0);
    model.traverse((obj) => {
      if (obj.isMesh) {
        const nm = obj.name || '';
        obj.castShadow = /pelvis|plate_f|hip_|thigh_|chest|waist|head_base/.test(nm);
        obj.receiveShadow = true;
      }
    });

    const findPivot = (prefix) => {
      let found = null;
      model.traverse((o) => {
        if (!found && o.name && (o.name === prefix || o.name.startsWith(prefix + '.'))) {
          found = o;
        }
      });
      return found;
    };

    entry.pivots = {
      torso: findPivot('Torso'),
      head: findPivot('Head'),
      armL: findPivot('ArmL'),
      armR: findPivot('ArmR'),
      legL: findPivot('LegL'),
      legR: findPivot('LegR')
    };
    entry.modelRoot = model;
    entry.loadedSkinId = skinId;
    entry.group.add(model);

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
      entry.activeWeapon = p.activeWeapon || 'pac9';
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
        return origMenusShow(screen);
      };
    }

    if (!animHookInstalled) {
      animHookInstalled = true;
      // Hook G.input.update so Q-toggle ADS drives Saltline's native ADS animation smoothly!
      if (G.input && typeof G.input.update === 'function') {
        const origInputUpdate = G.input.update.bind(G.input);
        G.input.update = (dt) => {
          const preDx = G.input.look ? G.input.look.dx : 0;
          const preDy = G.input.look ? G.input.look.dy : 0;
          origInputUpdate(dt);
          rawAdsHeld = Boolean(G.input.ads);
          const w = getActiveWeaponDef();
          if (w && w.scope && awpZoomStage === 0) {
            G.input.ads = false;
          } else if (qAdsToggle && G.player && G.player.alive && !buyMenuOpen && customReloadT < 0) {
            G.input.ads = true;
          }

          // Auto-reduce turn speed when holding Q / ADS (~35%) and sniper scope (~15% / 9%)
          if (G.input.look) {
            const adsVal = G.player ? (G.player.ads || 0) : 0;
            const aiming = Boolean(G.input.ads || adsVal > 0.25 || awpZoomStage > 0);
            if (aiming) {
              const engineScale = Math.max(0.2, 1 - 0.4 * adsVal);
              let kbTarget = 0.35;
              let mouseTarget = null;
              if (w && w.scope && awpZoomStage >= 2) {
                kbTarget = 0.09;
                mouseTarget = 0.14;
              } else if (w && w.scope && awpZoomStage === 1) {
                kbTarget = 0.15;
                mouseTarget = 0.24;
              } else if (w && w.opticType === 'acog') {
                kbTarget = 0.28;
                mouseTarget = 0.42;
              }
              const kbDx = G.input.look.dx - preDx;
              const kbDy = G.input.look.dy - preDy;
              const kbMul = Math.min(1, kbTarget / engineScale);
              const mouseMul = mouseTarget !== null ? Math.min(1, mouseTarget / engineScale) : 1;
              G.input.look.dx = preDx * mouseMul + kbDx * kbMul;
              G.input.look.dy = preDy * mouseMul + kbDy * kbMul;
            }
          }
        };
      }
      const origFrame = G.render.frame.bind(G.render);
      G.render.frame = (dt) => {
        const safeDt = dt || 0.016;
        if (mpActive) updateRemoteOperators(safeDt);
        updateDeathPuffs(safeDt);
        if (killBannerTimer > 0) {
          killBannerTimer = Math.max(0, killBannerTimer - safeDt);
          if (killBannerTimer <= 0 && killBannerEl) killBannerEl.classList.add('slmp-hidden');
        }
        updateAwpScope();
        syncActiveWeaponViewmodel();
        stepCustomWeapon(safeDt);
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

  function clearLocalDeathCam() {
    localDeathState.active = false;
    localDeathState.t = 0;
    localDeathState.killerPos = null;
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

  function activatePvpHooks() {
    if (!originalEnemySpawn) originalEnemySpawn = G.enemies.spawn;
    if (!originalEnemyRaycast) originalEnemyRaycast = G.enemies.raycast;
    installGlobalHooks();

    G.enemies.clear();
    G.enemies.spawn = () => null;
    G.enemies.raycast = pvpRaycast;

    if (!stateSendTimer) {
      stateSendTimer = setInterval(() => {
        if (!mpActive || !socket || !currentRoom || currentRoom.status !== 'PLAYING' || !G.player) return;
        socket.emit('sl:state', {
          x: G.player.pos.x, y: G.player.pos.y, z: G.player.pos.z,
          yaw: G.player.yaw, pitch: G.player.pitch,
          crouch: G.player.crouching, ads: G.player.ads > 0.3 || awpZoomStage > 0, speed: G.player.speed
        });
      }, 45);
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
    const show = Boolean(
      G.player.alive && !awpScoped && !buyMenuOpen &&
      adsVal > 0.42 && w.opticType && w.opticType !== 'native' && w.opticType !== 'sniper'
    );
    opticEl.classList.toggle('slmp-hidden', !show);
    if (!show) {
      opticEl.classList.remove('is-acog');
      return;
    }
    opticEl.style.opacity = String(Math.min(1, (adsVal - 0.35) * 1.8));
    const sig = `${w.id}|${w.opticType}`;
    if (sig !== currentOpticSig) {
      currentOpticSig = sig;
      opticEl.classList.toggle('is-acog', w.opticType === 'acog');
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

  function updateAwpScope() {
    if (!scopeEl || !G || !G.player) return;
    const w = getActiveWeaponDef();
    const shouldScope = Boolean(w.scope && awpZoomStage > 0 && G.player.alive && !buyMenuOpen);
    if (shouldScope !== awpScoped) {
      awpScoped = shouldScope;
      scopeEl.classList.toggle('slmp-hidden', !awpScoped);
      const tag = scopeEl.querySelector('.slmp-scope-tag');
      if (tag) {
        if (w.id === 'ssg08') {
          tag.textContent = awpZoomStage === 2 ? 'SSG 08 SCOUT • 7.0× OPTIC [Q]' : 'SSG 08 SCOUT • 3.5× OPTIC [Q]';
        } else {
          tag.textContent = awpZoomStage === 2 ? 'AWP MAGNUM • 8.0× OPTIC [Q]' : 'AWP MAGNUM • 4.0× OPTIC [Q]';
        }
      }
      syncActiveWeaponViewmodel(true);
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

  function updateRemoteOperators(dt) {
    const k = Math.min(1, dt * 14);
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

      e.group.position.lerp(e.targetPos, k);

      let diff = e.targetYaw - e.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      e.group.rotation.y += diff * k;

      if (e.pivots) {
        const spd = e.speed || 0;
        if (spd > 0.35) {
          e.walkPhase += dt * Math.min(13, 4.5 + spd * 1.45);
        }
        const strideAmp = spd > 0.35 ? Math.min(0.62, spd * 0.11) : 0;
        const swing = Math.sin(e.walkPhase) * strideAmp;
        const bob = spd > 0.35 ? Math.abs(Math.cos(e.walkPhase)) * 0.045 : Math.sin(tNow * 2.2) * 0.012;

        if (e.pivots.legL) e.pivots.legL.rotation.x = swing;
        if (e.pivots.legR) e.pivots.legR.rotation.x = -swing;
        if (e.pivots.torso) {
          const targetTorsoY = (e.crouch ? 0.64 : 0.90) + bob;
          e.pivots.torso.position.y += (targetTorsoY - e.pivots.torso.position.y) * k;
          e.pivots.torso.rotation.x = e.crouch ? -0.14 : -Math.min(0.08, spd * 0.015);
        }
        if (e.pivots.armL) e.pivots.armL.rotation.x = swing * 0.12 + Math.sin(tNow * 2.2) * 0.015;
        if (e.pivots.armR) e.pivots.armR.rotation.x = -swing * 0.08 + Math.max(-0.35, Math.min(0.35, (e.targetPitch || 0) * 0.6));
        if (e.pivots.head) e.pivots.head.rotation.x = Math.max(-0.55, Math.min(0.55, -(e.targetPitch || 0) * 0.75));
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
      resetAllWeaponAmmo();
      activatePvpHooks();
      closeLobby();
      closeBuyMenu();
      hideEndOverlay();
      hideRespawnBanner();

      if (room.mapId === 'cs_italy' && window.__SaltlineMaps) {
        if (G.hud && G.hud.message) G.hud.message('Đang tải bản đồ cs_italy.glb...', 4);
        try {
          const italySpawns = await window.__SaltlineMaps.activate(G, 'cs_italy');
          if (italySpawns && italySpawns.blue && italySpawns.red) {
            teamSpawns = { blue: italySpawns.blue, red: italySpawns.red, all: italySpawns };
            spawnPoints = italySpawns;
          } else {
            buildTeamSpawnsFromList(italySpawns || []);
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
        const mLabel = room.mapId === 'cs_italy' ? 'cs_italy (CS 1.6)' : 'Berth 4';
        const sLabel = mySide === 'red' ? 'Căn cứ ĐỘI ĐỎ' : 'Căn cứ ĐỘI XANH';
        G.hud.setObjective && G.hud.setObjective(`${mLabel} • ${sLabel} • [B] 16 Súng • [Giữ Q] Ngắm • [R] Nạp • [G] Đồ họa`);
      }

      syncRemoteOperatorsFromRoom();
      syncActiveWeaponViewmodel(true);
      showHud(true);
      updateHudBar(true);
      updateEconAndArsenal(true);
      if (G.input && G.input.requestLock) G.input.requestLock();
    });

    socket.on('sl:tick', ({ timeLeft, scores }) => {
      if (!currentRoom) return;
      currentRoom.timeLeft = timeLeft;
      currentRoom.scores = scores;
      updateHudBar();
    });

    socket.on('sl:p_state', (st) => {
      const entry = remotePlayers.get(st.id);
      if (!entry) return;
      entry.targetPos.set(st.x, st.y, st.z);
      entry.targetYaw = st.yaw;
      entry.targetPitch = st.pitch || 0;
      entry.crouch = st.crouch;
      entry.speed = st.speed || 0;
    });

    socket.on('sl:p_shoot', (sh) => {
      if (!mpActive || !G.fx) return;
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
        const me = getMyPlayer();
        if (me && ev.armor !== undefined) {
          me.armor = ev.armor;
          updateEconAndArsenal();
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
      const wName = (WEAPONS[ev.weapon] && WEAPONS[ev.weapon].name) || 'PAC-9';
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
  // 11. Buy Menu (Works in BOTH Solo & Online PvP!)
  // ---------------------------------------------------------------------------
  let entryBtn, perfEl, lobbyEl, hudEl, topbarEl, kfEl, econEl, arsenalEl, respawnEl, boardEl, buyEl, chEl, opticEl, hmEl, reloadBarEl, reloadFillEl, scopeEl, endEl, deathFxEl, killBannerEl;
  let chBloom = 0;
  let lobbyError = '';
  let buyFeedback = '';
  let selectedMode = 'ffa';
  let selectedMap = 'cs_italy';

  function openBuyMenu() {
    if (mpActive && (!currentRoom || currentRoom.status !== 'PLAYING')) return;
    if (!G || !G.player || !G.player.alive) return;
    qAdsToggle = false;
    awpZoomStage = 0;
    buyMenuOpen = true;
    buyCategory = null;
    buyFeedback = '';
    buyEl.classList.remove('slmp-hidden');
    renderBuyMenu();
  }

  function closeBuyMenu() {
    buyMenuOpen = false;
    buyCategory = null;
    if (buyEl) buyEl.classList.add('slmp-hidden');
  }

  function equipLocalWeapon(weaponId) {
    const wDef = WEAPONS[weaponId];
    if (!wDef) return;
    const target = getMyPlayer();
    if (!target) return;
    if (wDef.slot === 'primary') target.primaryWeapon = weaponId;
    if (wDef.slot === 'secondary') target.secondaryWeapon = weaponId;
    target.activeWeapon = weaponId;

    customReloadT = -1;
    customBoltT = 0;
    customEquipT = 0.28;
    customBurst = 0;
    awpZoomStage = 0;
    qAdsToggle = false;
    currentOpticSig = '';
    if (reloadBarEl) reloadBarEl.classList.add('slmp-hidden');
    if (weaponAmmo[weaponId]) {
      weaponAmmo[weaponId].ammo = wDef.magSize;
      weaponAmmo[weaponId].reserve = wDef.reserveMax;
    }
    playMechanicalClick(720, 0.05, 0.16);
    syncActiveWeaponViewmodel(true);
    updateEconAndArsenal(true);
  }

  function buyItem(itemId) {
    // Solo instant weapon swap for testing all 10 Blender weapons anytime!
    if (!mpActive) {
      if (itemId === 'kevlar') {
        if (G && G.hud && G.hud.message) G.hud.message('Đã trang bị Kevlar (Solo)', 1.8);
        closeBuyMenu();
        return;
      }
      equipLocalWeapon(itemId);
      if (G && G.hud && G.hud.message) {
        G.hud.message(`EQUIPPED: ${WEAPONS[itemId]?.name || itemId}`, 2.0);
      }
      closeBuyMenu();
      return;
    }

    if (!socket) return;
    socket.emit('sl:buy', { itemId }, (res) => {
      if (res && res.ok) {
        const me = getMyPlayer();
        if (me) {
          if (res.money !== undefined) me.money = res.money;
          if (res.armor !== undefined) me.armor = res.armor;
        }
        if (res.activeWeapon) equipLocalWeapon(res.activeWeapon);
        if (G.hud && G.hud.message) {
          const wName = (WEAPONS[itemId] && WEAPONS[itemId].name) || 'Kevlar + Helmet';
          G.hud.message(`EQUIPPED: ${wName}`, 2.2);
        }
        closeBuyMenu();
      } else {
        buyFeedback = (res && res.error) || 'Không thể mua!';
        renderBuyMenu();
      }
    });
  }

  function renderBuyMenu() {
    if (!buyEl || !buyMenuOpen) return;
    const me = getMyPlayer();
    const money = mpActive && me && me.money !== undefined ? `$${me.money}` : 'SOLO FREE';

    if (!buyCategory) {
      buyEl.innerHTML = `
        <div class="slmp-buy-title"><span>KHO SÚNG BLENDER 3D (16 KHẨU)</span><span style="color:#4ade80">${money}</span></div>
        <div class="slmp-buy-sub">Phím nhanh: <b>B51</b> M249 • <b>B42</b> AK • <b>B44</b> AUG • <b>B45</b> SG553 • <b>B46</b> AWP • <b>B47</b> SSG08 • <b>B48</b> FAMAS • <b>B32</b> MAC10</div>
        ${BUY_CATEGORIES.map((cat) => `<button class="slmp-buy-item" data-cat="${cat.key}"><span>${cat.label}</span><span>›</span></button>`).join('')}
        <button class="slmp-buy-item" data-close="1" style="margin-top:6px;opacity:0.75"><span>0. ĐÓNG MENU [B / ESC]</span><span></span></button>
        <div class="slmp-buy-msg">${buyFeedback}</div>
      `;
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
      <div class="slmp-buy-sub">Nhấn phím số để trang bị ngay • Nhấn 0 để quay lại</div>
      ${cat.items.map((it) => {
        const cant = mpActive && me && me.money < it.price;
        return `<button class="slmp-buy-item ${cant ? 'cant' : ''}" data-buy="${it.id}">
          <span><b>${it.key}.</b> ${it.label}</span>
          <span class="slmp-buy-price">${!mpActive || it.price === 0 ? 'FREE' : '$' + it.price}</span>
        </button>`;
      }).join('')}
      <button class="slmp-buy-item" data-back="1" style="margin-top:6px;opacity:0.75"><span>0. QUAY LẠI</span><span>‹</span></button>
      <div class="slmp-buy-msg">${buyFeedback}</div>
    `;
    buyEl.querySelectorAll('[data-buy]').forEach((b) => {
      b.onclick = () => buyItem(b.getAttribute('data-buy'));
    });
    buyEl.querySelector('[data-back]').onclick = () => { buyCategory = null; renderBuyMenu(); };
  }

  function handleKey(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'KeyG' || e.code === 'F8') {
      e.preventDefault();
      cycleQualityMode();
      return;
    }
    if (e.code === 'KeyB' && G && G.player && G.player.alive && (!mpActive || (currentRoom && currentRoom.status === 'PLAYING'))) {
      e.preventDefault();
      if (buyMenuOpen) closeBuyMenu();
      else openBuyMenu();
      return;
    }
    if (e.code === 'KeyQ' && !buyMenuOpen && G && G.player && G.player.alive) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const w = getActiveWeaponDef();
      if (w.scope) {
        if (customReloadT < 0 && customBoltT <= 0.15) {
          awpZoomStage = awpZoomStage === 0 ? 1 : awpZoomStage;
          qAdsToggle = true;
          playMechanicalClick(980, 0.03, 0.12);
        }
      } else if (!qAdsToggle) {
        qAdsToggle = true;
        playMechanicalClick(760, 0.03, 0.08);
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
      if (e.code === 'Digit1' && me.primaryWeapon && me.activeWeapon !== me.primaryWeapon) {
        equipLocalWeapon(me.primaryWeapon);
        if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: me.primaryWeapon });
      } else if (e.code === 'Digit2' && me.secondaryWeapon && me.activeWeapon !== me.secondaryWeapon) {
        equipLocalWeapon(me.secondaryWeapon);
        if (mpActive && socket) socket.emit('sl:weapon_switch', { weaponId: me.secondaryWeapon });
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
      if (item) buyItem(item.id);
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
    perfEl.onclick = () => cycleQualityMode();
    document.body.appendChild(perfEl);

    entryBtn = document.createElement('button');
    entryBtn.className = 'slmp-entry-btn';
    entryBtn.textContent = '⚡ ONLINE PvP (4 NGƯỜI)';
    entryBtn.onclick = () => openLobby();
    document.body.appendChild(entryBtn);

    lobbyEl = document.createElement('div');
    lobbyEl.className = 'slmp-overlay slmp-hidden';
    document.body.appendChild(lobbyEl);

    hudEl = document.createElement('div');
    hudEl.className = 'slmp-hud slmp-hidden';
    hudEl.innerHTML = `
      <div class="slmp-topbar" id="slmp-topbar"></div>
      <div class="slmp-kf" id="slmp-kf"></div>
      <div class="slmp-econ" id="slmp-econ"></div>
      <div class="slmp-arsenal" id="slmp-arsenal"></div>
      <div class="slmp-respawn slmp-hidden" id="slmp-respawn"></div>
      <div class="slmp-board slmp-hidden" id="slmp-board"></div>
    `;
    document.body.appendChild(hudEl);

    topbarEl = hudEl.querySelector('#slmp-topbar');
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
      if (e.code === 'Tab' && mpActive) boardEl.classList.add('slmp-hidden');
      if (e.code === 'KeyQ') {
        e.preventDefault();
        e.stopPropagation();
        if (qAdsToggle) {
          qAdsToggle = false;
          if (getActiveWeaponDef().scope) awpZoomStage = 0;
          playMechanicalClick(540, 0.025, 0.06);
        }
      }
    }, true);

    window.addEventListener('blur', () => {
      qAdsToggle = false;
      awpZoomStage = 0;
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
    const sig = `${currentRoom.roomCode}|${currentRoom.timeLeft}|${currentRoom.scores.blue}|${currentRoom.scores.red}|${currentRoom.players.length}`;
    if (!force && sig === lastHudSig) return;
    lastHudSig = sig;
    const scoreHtml = currentRoom.mode === 'tdm'
      ? `<span class="slmp-sc-blue">BLUE ${currentRoom.scores.blue}</span> <span>vs</span> <span class="slmp-sc-red">${currentRoom.scores.red} RED</span>`
      : `<span>FFA (${currentRoom.players.length}/4) • ${currentRoom.killLimit} kills</span>`;
    topbarEl.innerHTML = `
      <span>PHÒNG ${currentRoom.roomCode}</span><span>•</span>
      <span class="slmp-timer">${fmtTime(currentRoom.timeLeft)}</span><span>•</span>
      ${scoreHtml}
      <span style="color:#94a3b8;font-size:11px">[Giữ Q] Ngắm • [B] Súng • [R] Nạp • [TAB] Điểm</span>
    `;
  }

  function updateEconAndArsenal(force = false) {
    const me = getMyPlayer();
    if (!me || !econEl || !arsenalEl) return;
    const sig = `${me.money}|${me.armor}|${me.primaryWeapon}|${me.secondaryWeapon}|${me.activeWeapon}`;
    if (!force && sig === lastEconSig) return;
    lastEconSig = sig;
    econEl.innerHTML = `
      <span class="slmp-money">$${me.money ?? 0}</span>
      <span class="slmp-armor">🛡️ ${me.armor ?? 0}</span>
      <span class="slmp-buy-hint">[Giữ Q] NGẮM • [B] 16 SÚNG BLENDER (B51 M249 • B42 AK • B44 AUG • B46 AWP)</span>
    `;
    const pW = WEAPONS[me.primaryWeapon] || WEAPONS.pac9;
    const sW = WEAPONS[me.secondaryWeapon] || WEAPONS.usp;
    arsenalEl.innerHTML = `
      <div class="slmp-wslot ${me.activeWeapon === pW.id ? 'active' : ''}">[1] ${pW.name} (${pW.dmg}${pW.pellets > 1 ? '×' + pW.pellets : ''} DMG)</div>
      <div class="slmp-wslot ${me.activeWeapon === sW.id ? 'active' : ''}">[2] ${sW.name} (${sW.dmg} DMG)</div>
    `;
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
    const me = getMyPlayer();
    const side = (me && me.spawnSide) || (me && me.team === 'red' ? 'red' : 'blue');
    const baseLabel = side === 'red' ? 'Căn cứ ĐỘI ĐỎ (T)' : 'Căn cứ ĐỘI XANH (CT)';
    localDeathState.remaining = 3.0;
    localDeathState.killerName = killerName;
    localDeathState.weaponName = wName;
    localDeathState.baseLabel = baseLabel;

    respawnEl.innerHTML = `
      <h3>BẠN ĐÃ BỊ HẠ BỞI ${killerName} [${wName}]</h3>
      <div class="slmp-muted">Hồi sinh về <b>${baseLabel}</b> (+$300)</div>
      <div class="slmp-cd" id="slmp-cd-val">${localDeathState.remaining.toFixed(1)}s</div>
    `;
    const cdEl = respawnEl.querySelector('#slmp-cd-val');
    respawnEl.classList.remove('slmp-hidden');

    if (localDeathTimer) clearInterval(localDeathTimer);
    localDeathTimer = setInterval(() => {
      localDeathState.remaining = Math.max(0, localDeathState.remaining - 0.1);
      if (cdEl) cdEl.textContent = `${localDeathState.remaining.toFixed(1)}s`;
      if (localDeathState.remaining <= 0) {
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
    const sorted = [...currentRoom.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    boardEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span class="slmp-kicker">SALTLINE PvP • PHÒNG ${currentRoom.roomCode}</span>
        <span class="slmp-muted">${currentRoom.mode === 'tdm' ? '2v2 TEAM DEATHMATCH' : 'FREE-FOR-ALL 4P'}</span>
      </div>
      <table>
        <thead><tr><th>Người chơi</th><th>Đội</th><th>Vũ khí</th><th>$</th><th>K / D</th></tr></thead>
        <tbody>
          ${sorted.map((p) => `<tr>
            <td><b>${p.name}</b>${p.id === myPlayerId ? ' (Bạn)' : ''}</td>
            <td style="color:${p.team === 'blue' ? '#38bdf8' : p.team === 'red' ? '#fb7185' : '#fb923c'}">${p.team.toUpperCase()}</td>
            <td>${(WEAPONS[p.activeWeapon] && WEAPONS[p.activeWeapon].name) || 'PAC-9'}</td>
            <td style="color:#4ade80">$${p.money ?? 0}</td>
            <td><b>${p.kills}</b> / ${p.deaths}</td>
          </tr>`).join('')}
        </tbody>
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

  function leaveOnlineRoom() {
    if (socket) socket.emit('sl:leave_room');
    currentRoom = null;
    deactivatePvpHooks();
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
      lobbyEl.innerHTML = `
        <div class="slmp-modal">
          <div class="slmp-head">
            <div>
              <div class="slmp-kicker">SALTLINE ONLINE • PHÒNG CHỜ PvP</div>
              <h2 class="slmp-title">MÃ PHÒNG: <span style="color:#fb923c">${currentRoom.roomCode}</span> (${currentRoom.players.length}/4)</h2>
            </div>
            <button class="slmp-btn danger" id="slmp-leave">Rời phòng</button>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:12px">
            <div class="slmp-seg" style="width:270px">
              <button class="${currentRoom.mode === 'ffa' ? 'active' : ''}" id="slmp-m-ffa" ${isHost ? '' : 'disabled'}>Đấu Đơn 4P (FFA)</button>
              <button class="${currentRoom.mode === 'tdm' ? 'active' : ''}" id="slmp-m-tdm" ${isHost ? '' : 'disabled'}>Đội 2v2 (TDM)</button>
            </div>
            <div class="slmp-seg" style="width:260px">
              <button class="${(currentRoom.mapId || 'cs_italy') === 'cs_italy' ? 'active' : ''}" id="slmp-map-italy" ${isHost ? '' : 'disabled'}>🏛️ cs_italy</button>
              <button class="${currentRoom.mapId === 'berth4' ? 'active' : ''}" id="slmp-map-berth" ${isHost ? '' : 'disabled'}>🚢 Berth 4</button>
            </div>
            ${currentRoom.mode === 'tdm' ? `<div style="display:flex;gap:6px"><button class="slmp-btn cyan" id="slmp-sw-blue">Vào Đội Xanh</button><button class="slmp-btn danger" id="slmp-sw-red">Vào Đội Đỏ</button></div>` : ''}
          </div>
          <div class="slmp-players">
            ${currentRoom.players.map((p) => `<div class="slmp-p-row ${p.team}">
              <span><b>${p.name}</b> <span style="color:#64748b;font-size:11px">[${OPERATOR_LABELS[p.skinId] || 'OP'}]</span> ${p.id === currentRoom.hostPlayerId ? '<span style="color:#facc15;font-size:11px">[HOST]</span>' : ''} ${p.id === myPlayerId ? '<span style="color:#38bdf8;font-size:11px">[BẠN]</span>' : ''}</span>
              <span style="font-size:12px;color:#94a3b8">${p.team === 'blue' ? '🔵 BLUE' : p.team === 'red' ? '🔴 RED' : '⚔️ FFA'}</span>
            </div>`).join('')}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;flex-wrap:wrap;gap:10px">
            <span class="slmp-muted">16 súng Blender • 6 nhân vật CS ngẫu nhiên • <b>[B]</b> Mua • <b>[Q]</b> Ngắm • <b>[G]</b> Đồ họa</span>
            ${isHost ? '<button class="slmp-btn primary" id="slmp-start">🎯 BẮT ĐẦU TRẬN ĐẤU PvP</button>' : '<span class="slmp-muted">Đang chờ chủ phòng bắt đầu...</span>'}
          </div>
        </div>
      `;
      lobbyEl.querySelector('#slmp-leave').onclick = () => leaveOnlineRoom();
      const startBtn = lobbyEl.querySelector('#slmp-start');
      if (startBtn) startBtn.onclick = () => socket.emit('sl:start_match');
      if (isHost) {
        lobbyEl.querySelector('#slmp-m-ffa').onclick = () => socket.emit('sl:set_mode', { mode: 'ffa' });
        lobbyEl.querySelector('#slmp-m-tdm').onclick = () => socket.emit('sl:set_mode', { mode: 'tdm' });
        lobbyEl.querySelector('#slmp-map-italy').onclick = () => socket.emit('sl:set_map', { mapId: 'cs_italy' });
        lobbyEl.querySelector('#slmp-map-berth').onclick = () => socket.emit('sl:set_map', { mapId: 'berth4' });
      }
      const swB = lobbyEl.querySelector('#slmp-sw-blue');
      const swR = lobbyEl.querySelector('#slmp-sw-red');
      if (swB && me && me.team !== 'blue') swB.onclick = () => socket.emit('sl:switch_team', { team: 'blue' });
      if (swR && me && me.team !== 'red') swR.onclick = () => socket.emit('sl:switch_team', { team: 'red' });
      return;
    }

    lobbyEl.innerHTML = `
      <div class="slmp-modal">
        <div class="slmp-head">
          <div>
            <div class="slmp-kicker">SALTLINE • 16 BLENDER WEAPONS • 6 CS OPERATORS</div>
            <h2 class="slmp-title">SALTLINE ONLINE PvP (4P + KHO SÚNG CS)</h2>
          </div>
          <button class="slmp-close" id="slmp-close">✕ Đóng (Chơi Solo • B đổi súng)</button>
        </div>
        ${lobbyError ? `<div class="slmp-err">${lobbyError}</div>` : ''}
        <div class="slmp-grid">
          <div class="slmp-box">
            <div><label class="slmp-label">Tên chiến binh</label><input class="slmp-input" id="slmp-name" maxlength="18" value="${savedName}" /></div>
            <div><label class="slmp-label">Chế độ chơi</label><div class="slmp-seg"><button id="slmp-mode-ffa" class="${selectedMode === 'ffa' ? 'active' : ''}">⚔️ Đấu Đơn 4P (FFA)</button><button id="slmp-mode-tdm" class="${selectedMode === 'tdm' ? 'active' : ''}">🔵🔴 Đội 2v2 (TDM)</button></div></div>
            <div><label class="slmp-label">Bản đồ thi đấu</label><div class="slmp-seg"><button id="slmp-pick-italy" class="${selectedMap === 'cs_italy' ? 'active' : ''}">🏛️ cs_italy (CS 1.6)</button><button id="slmp-pick-berth" class="${selectedMap === 'berth4' ? 'active' : ''}">🚢 Berth 4 (Cảng)</button></div></div>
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
                ? '<div class="slmp-muted" style="text-align:center;padding:28px 8px">Chưa có phòng nào. Đóng popup rồi nhấn <b>[B]</b> để thử ngay 16 súng Blender (B51 M249, AUG, SG553, SSG08, FAMAS, MAC10...)!</div>'
                : openRooms.map((r) => `<div class="slmp-room-item"><div><div class="slmp-code">${r.roomCode}</div><div class="slmp-muted">${r.hostName} • ${r.mode.toUpperCase()} • ${r.playerCount}/4 • ${r.status}</div></div>${r.joinable ? `<button class="slmp-btn cyan slmp-join-item" data-code="${r.roomCode}" style="padding:7px 12px;font-size:11px">Vào</button>` : '<span class="slmp-muted">Đầy</span>'}</div>`).join('')}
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
