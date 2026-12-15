(() => {
  'use strict';

  const NAME_KEY = 'saltline_mp_name';
  let G = null;
  let THREE = null;
  let socket = null;

  let mpActive = false;
  let myPlayerId = null;
  let currentRoom = null;
  let openRooms = [];
  let spawnPoints = [];
  let remotePlayers = new Map();
  let originalEnemySpawn = null;
  let originalEnemyRaycast = null;
  let originalPlayerShot = null;
  let stateSendTimer = null;
  let animHookInstalled = false;
  let fireHookInstalled = false;

  // GLTF Soldier.glb template cache
  let soldierTemplate = null; // { scene, animations }
  let soldierLoading = false;

  // ---------------------------------------------------------------------------
  // 1. Half-Life / CS 1.6 Weapon Arsenal Definitions
  // ---------------------------------------------------------------------------
  const WEAPONS = {
    usp: { id: 'usp', name: 'USP Tactical', slot: 'secondary', price: 0, dmg: 24, pellets: 1, spread: 0.014, fireDelayMs: 170, recoil: 0.012, scope: false },
    g34: { id: 'g34', name: 'Glock 34 Gen 6', slot: 'secondary', price: 500, dmg: 30, pellets: 1, spread: 0.012, fireDelayMs: 145, recoil: 0.016, scope: false },
    deagle: { id: 'deagle', name: 'Desert Eagle', slot: 'secondary', price: 650, dmg: 54, pellets: 1, spread: 0.01, fireDelayMs: 360, recoil: 0.045, scope: false },
    m3: { id: 'm3', name: 'M3 Super 90', slot: 'primary', price: 1500, dmg: 18, pellets: 7, spread: 0.065, fireDelayMs: 720, recoil: 0.06, scope: false },
    mp5: { id: 'mp5', name: 'MP5 Navy', slot: 'primary', price: 1200, dmg: 21, pellets: 1, spread: 0.022, fireDelayMs: 90, recoil: 0.008, scope: false },
    p90: { id: 'p90', name: 'FN P90', slot: 'primary', price: 1800, dmg: 19, pellets: 1, spread: 0.025, fireDelayMs: 75, recoil: 0.007, scope: false },
    pac9: { id: 'pac9', name: 'PAC-9 Carbine', slot: 'primary', price: 0, dmg: 28, pellets: 1, spread: 0.012, fireDelayMs: 125, recoil: 0.014, scope: false },
    ak47: { id: 'ak47', name: 'AK-47 (CS 1.6)', slot: 'primary', price: 2500, dmg: 38, pellets: 1, spread: 0.016, fireDelayMs: 120, recoil: 0.028, scope: false },
    m4a1: { id: 'm4a1', name: 'M4A1 (CS 1.6)', slot: 'primary', price: 2700, dmg: 33, pellets: 1, spread: 0.01, fireDelayMs: 105, recoil: 0.016, scope: false },
    honey_badger: { id: 'honey_badger', name: 'Q Honey Badger', slot: 'primary', price: 2400, dmg: 31, pellets: 1, spread: 0.011, fireDelayMs: 95, recoil: 0.013, scope: false },
    awp: { id: 'awp', name: 'LS7 / AWP Sniper', slot: 'primary', price: 4200, dmg: 115, pellets: 1, spread: 0.002, fireDelayMs: 1150, recoil: 0.085, scope: true }
  };

  const WEAPON_GLB_FILES = {
    ak47: { url: '/saltline/models/weapons/ak47.glb', targetLen: 0.78, rotY: 0, offsetZ: -0.22, offsetY: -0.04 },
    m4a1: { url: '/saltline/models/weapons/m4a1.glb', targetLen: 0.78, rotY: 0, offsetZ: -0.22, offsetY: -0.04 },
    honey_badger: { url: '/saltline/models/weapons/honey_badger.glb', targetLen: 0.72, rotY: Math.PI / 2, offsetZ: -0.24, offsetY: -0.03 },
    g34: { url: '/saltline/models/weapons/g34.glb', targetLen: 0.34, rotY: Math.PI / 2, offsetZ: -0.28, offsetY: -0.01 },
    awp: { url: '/saltline/models/weapons/csls7.glb', targetLen: 0.88, rotX: 0, rotY: 0, offsetZ: -0.26, offsetY: -0.04 }
  };

  const BUY_CATEGORIES = [
    {
      key: '1',
      label: '1. PISTOLS',
      items: [
        { key: '1', id: 'usp', price: 0, label: 'USP Tactical' },
        { key: '2', id: 'g34', price: 500, label: 'Glock 34 Gen 6 (GLB 3D)' },
        { key: '4', id: 'deagle', price: 650, label: 'Desert Eagle' }
      ]
    },
    { key: '2', label: '2. SHOTGUNS', items: [{ key: '1', id: 'm3', price: 1500, label: 'M3 Super 90 (7 viên/phát)' }] },
    { key: '3', label: '3. SMGs', items: [{ key: '1', id: 'mp5', price: 1200, label: 'MP5 Navy (Nhanh)' }, { key: '3', id: 'p90', price: 1800, label: 'FN P90 (Siêu nhanh)' }] },
    {
      key: '4',
      label: '4. RIFLES',
      items: [
        { key: '1', id: 'pac9', price: 0, label: 'PAC-9 Carbine (Mặc định)' },
        { key: '2', id: 'ak47', price: 2500, label: 'AK-47 CS 1.6 (GLB 3D)' },
        { key: '3', id: 'm4a1', price: 2700, label: 'M4A1 CS 1.6 (GLB 3D)' },
        { key: '4', id: 'honey_badger', price: 2400, label: 'Q Honey Badger (GLB 3D)' },
        { key: '6', id: 'awp', price: 4200, label: 'LS7 / AWP Sniper (GLB 3D + Scope)' }
      ]
    },
    { key: '8', label: '8. EQUIPMENT', items: [{ key: '2', id: 'kevlar', price: 800, label: 'Kevlar + Helmet (+100 Giáp)' }] }
  ];

  let buyMenuOpen = false;
  let buyCategory = null; // null = root menu, or '1'|'2'|'3'|'4'|'8'
  let lastCustomShotAt = 0;
  let awpScoped = false;

  // Custom 3D CS/Half-Life First-Person Weapon Viewmodels (mounted inside G.weapon.root on layer 1)
  // Keeping G.weapon.root.visible = true ensures Saltline's native fire/reload/sway/ADS loop ALWAYS works!
  let fpWeaponRig = null;
  let origPac9Children = null;
  let fpWeaponModels = {};
  let fpRecoilZ = 0;
  let fpRecoilPitch = 0;
  let fpMuzzleFlash = null;
  let fpMuzzleTimer = 0;

  function setLayer1(obj) {
    obj.traverse((c) => {
      c.layers.set(1);
    });
    return obj;
  }

  function buildCustomWeaponViewmodels() {
    if (fpWeaponRig || !G || !G.weapon || !G.weapon.root) return;
    // Snapshot original PAC-9 child meshes BEFORE adding our custom rig
    origPac9Children = G.weapon.root.children.slice();

    const matGun = (G.mats && G.mats.get && G.mats.get('gunmetal')) || new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.35, metalness: 0.85 });
    const matDark = (G.mats && G.mats.get && G.mats.get('polymer_black')) || new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.6, metalness: 0.3 });
    const matWood = new THREE.MeshStandardMaterial({ color: 0x8a4b20, roughness: 0.68, metalness: 0.08 });
    const matOlive = new THREE.MeshStandardMaterial({ color: 0x3f5434, roughness: 0.62, metalness: 0.15 });
    const matChrome = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.16, metalness: 0.95 });
    const matAmber = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.2, transparent: true, opacity: 0.85 });
    const matScope = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.8 });

    const box = (w, h, d, mat, x, y, z, rx = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      return m;
    };
    const cyl = (rt, rb, len, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, 12), mat);
      m.rotation.x = Math.PI / 2;
      m.position.set(x, y, z);
      return m;
    };

    fpWeaponRig = new THREE.Group();
    fpWeaponRig.name = 'cs_weapon_rig';

    // 1. AK-47 (Wood stock/handguard + curved banana mag + steel barrel)
    const ak = new THREE.Group();
    ak.add(
      box(0.055, 0.075, 0.38, matGun, 0, 0, -0.1),
      box(0.052, 0.064, 0.25, matWood, 0, -0.005, -0.4),
      box(0.052, 0.08, 0.22, matWood, 0, -0.025, 0.16),
      cyl(0.013, 0.015, 0.36, matGun, 0, 0.012, -0.62),
      cyl(0.01, 0.01, 0.22, matGun, 0, 0.042, -0.42),
      box(0.036, 0.17, 0.068, matWood, 0, -0.11, -0.2, 0.28),
      box(0.014, 0.048, 0.02, matGun, 0, 0.05, -0.74)
    );

    // 2. M4A1 Carbine (Matte black + suppressor + carry handle + straight mag)
    const m4 = new THREE.Group();
    m4.add(
      box(0.056, 0.08, 0.36, matDark, 0, 0, -0.1),
      box(0.058, 0.062, 0.26, matDark, 0, 0.005, -0.4),
      cyl(0.022, 0.022, 0.3, matScope, 0, 0.01, -0.68),
      box(0.024, 0.048, 0.22, matDark, 0, 0.062, -0.12),
      box(0.034, 0.16, 0.055, matGun, 0, -0.11, -0.18, 0.08)
    );

    // 3. AWP Magnum Sniper (Olive green body + long barrel + big scope)
    const awp = new THREE.Group();
    awp.add(
      box(0.064, 0.088, 0.56, matOlive, 0, -0.01, -0.16),
      cyl(0.016, 0.02, 0.62, matGun, 0, 0.022, -0.68),
      cyl(0.028, 0.026, 0.36, matScope, 0, 0.084, -0.18),
      cyl(0.035, 0.028, 0.09, matScope, 0, 0.084, -0.37),
      box(0.02, 0.035, 0.025, matGun, 0, 0.05, -0.1),
      box(0.02, 0.035, 0.025, matGun, 0, 0.05, -0.26)
    );

    // 4. M3 Super 90 Shotgun (Twin tubes + ribbed wood pump grip)
    const m3 = new THREE.Group();
    m3.add(
      box(0.055, 0.072, 0.34, matGun, 0, 0, -0.08),
      cyl(0.017, 0.017, 0.54, matGun, 0, 0.02, -0.48),
      cyl(0.015, 0.015, 0.46, matDark, 0, -0.012, -0.44),
      box(0.06, 0.058, 0.24, matWood, 0, -0.018, -0.42)
    );

    // 5. MP5 Navy SMG (Compact black + curved slim mag)
    const mp5 = new THREE.Group();
    mp5.add(
      box(0.048, 0.07, 0.32, matDark, 0, 0, -0.1),
      cyl(0.014, 0.016, 0.24, matGun, 0, 0.008, -0.36),
      box(0.028, 0.15, 0.042, matGun, 0, -0.1, -0.18, 0.22),
      cyl(0.016, 0.016, 0.02, matGun, 0, 0.046, -0.32)
    );

    // 6. FN P90 (Bullpup body + top translucent amber mag)
    const p90 = new THREE.Group();
    p90.add(
      box(0.062, 0.1, 0.42, matDark, 0, -0.01, -0.14),
      box(0.05, 0.03, 0.32, matAmber, 0, 0.054, -0.16),
      cyl(0.015, 0.015, 0.14, matGun, 0, 0.01, -0.4)
    );

    // 7. Desert Eagle (Heavy bright chrome hand-cannon)
    const deagle = new THREE.Group();
    deagle.add(
      box(0.046, 0.065, 0.3, matChrome, 0, 0.02, -0.2),
      box(0.042, 0.115, 0.056, matDark, 0, -0.055, -0.1, 0.22)
    );

    // 8. USP Tactical (Matte black pistol + suppressor)
    const usp = new THREE.Group();
    usp.add(
      box(0.038, 0.052, 0.22, matDark, 0, 0.02, -0.18),
      cyl(0.016, 0.016, 0.2, matScope, 0, 0.025, -0.38),
      box(0.034, 0.1, 0.046, matDark, 0, -0.045, -0.1, 0.2)
    );

    fpWeaponModels = { ak47: ak, m4a1: m4, honey_badger: m4.clone(), awp, m3, mp5, p90, deagle, g34: usp.clone(), usp };
    for (const m of Object.values(fpWeaponModels)) {
      m.visible = false;
      fpWeaponRig.add(m);
    }

    fpMuzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.075, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 })
    );
    fpMuzzleFlash.position.set(0, 0.02, -0.78);
    fpMuzzleFlash.visible = false;
    fpWeaponRig.add(fpMuzzleFlash);

    setLayer1(fpWeaponRig);
    fpWeaponRig.visible = false;
    // Parent directly inside G.weapon.root so it renders in G.scene layer 1 AND inherits Saltline's sway/bob/ADS!
    G.weapon.root.add(fpWeaponRig);

    // Asynchronously upgrade AK-47, M4A1, Honey Badger, G34 & LS7/AWP to the real .glb models!
    loadGlbWeaponModels();
  }

  let glbWeaponsLoading = false;
  async function loadGlbWeaponModels() {
    if (glbWeaponsLoading || !fpWeaponRig) return;
    glbWeaponsLoading = true;
    try {
      if (!window.__SaltlineGLTF) {
        await loadScript('/saltline/saltline-gltf.js?v=7');
      }
      const { GLTFLoader, DRACOLoader } = window.__SaltlineGLTF;
      const loader = new GLTFLoader();
      if (DRACOLoader) {
        const draco = new DRACOLoader();
        draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
        loader.setDRACOLoader(draco);
      }

      for (const [id, cfg] of Object.entries(WEAPON_GLB_FILES)) {
        loader.load(
          cfg.url,
          (gltf) => {
            const holder = new THREE.Group();
            const model = gltf.scene;
            if (cfg.rotX) model.rotation.x = cfg.rotX;
            if (cfg.rotY) model.rotation.y = cfg.rotY;
            model.updateMatrixWorld(true);

            const box = new THREE.Box3().setFromObject(model);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const scale = cfg.targetLen / maxDim;
            model.scale.setScalar(scale);
            model.updateMatrixWorld(true);

            const scaledBox = new THREE.Box3().setFromObject(model);
            const center = scaledBox.getCenter(new THREE.Vector3());
            model.position.sub(center);
            model.position.z += cfg.offsetZ || -0.22;
            model.position.y += cfg.offsetY || -0.03;

            model.traverse((obj) => {
              if (obj.isMesh) {
                obj.frustumCulled = false;
                obj.castShadow = false;
                obj.receiveShadow = false;
              }
            });

            holder.add(model);
            setLayer1(holder);

            const old = fpWeaponModels[id];
            const wasVis = old ? old.visible : false;
            if (old) fpWeaponRig.remove(old);
            holder.visible = wasVis;
            fpWeaponRig.add(holder);
            fpWeaponModels[id] = holder;
            syncActiveWeaponViewmodel();
          },
          undefined,
          (err) => console.warn('[Saltline MP] Weapon GLB load failed:', id, err)
        );
      }
    } catch (err) {
      console.warn('[Saltline MP] GLB weapon loader error:', err);
    }
  }

  function syncActiveWeaponViewmodel() {
    if (!G || !G.weapon || !G.weapon.root) return;
    if (!fpWeaponRig) buildCustomWeaponViewmodels();
    const w = getActiveWeaponDef();
    const useNativePac9 = !mpActive || w.id === 'pac9';
    const hiddenByScope = awpScoped;

    // ALWAYS keep G.weapon.root.visible = true during PvP so Saltline's fire loop never disables!
    if (mpActive && G.player && G.player.alive) {
      G.weapon.root.visible = true;
    }

    if (origPac9Children) {
      for (const ch of origPac9Children) {
        ch.visible = useNativePac9 && !hiddenByScope;
      }
    }
    if (fpWeaponRig) {
      fpWeaponRig.visible = !useNativePac9 && !hiddenByScope && Boolean(G.player && G.player.alive);
      for (const [id, mesh] of Object.entries(fpWeaponModels)) {
        mesh.visible = id === w.id;
      }
    }
  }

  function updateCustomWeaponAnim(dt) {
    if (!fpWeaponRig || !fpWeaponRig.visible) return;
    fpRecoilZ = Math.max(0, fpRecoilZ - dt * 0.9);
    fpRecoilPitch = Math.max(0, fpRecoilPitch - dt * 1.4);
    if (fpMuzzleTimer > 0) fpMuzzleTimer = Math.max(0, fpMuzzleTimer - dt);
    if (fpMuzzleFlash) {
      fpMuzzleFlash.visible = fpMuzzleTimer > 0;
      fpMuzzleFlash.rotation.z += dt * 30;
    }
    fpWeaponRig.position.set(0, 0, fpRecoilZ);
    fpWeaponRig.rotation.set(fpRecoilPitch, 0, 0);
  }

  function getMyPlayer() {
    if (!currentRoom || !myPlayerId) return null;
    return currentRoom.players.find((p) => p.id === myPlayerId) || null;
  }

  function getActiveWeaponDef() {
    const me = getMyPlayer();
    return WEAPONS[(me && me.activeWeapon) || 'pac9'] || WEAPONS.pac9;
  }

  // ---------------------------------------------------------------------------
  // 2. Load GLTFLoader bundle + Soldier.glb asynchronously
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

  async function ensureSoldierLoaded() {
    if (soldierTemplate || soldierLoading) return;
    soldierLoading = true;
    try {
      if (!window.__SaltlineGLTF) {
        await loadScript('/saltline/saltline-gltf.js?v=7');
      }
      const { GLTFLoader, DRACOLoader, enableBVH } = window.__SaltlineGLTF;
      if (enableBVH) enableBVH(THREE);
      const loader = new GLTFLoader();
      if (DRACOLoader) {
        const draco = new DRACOLoader();
        draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
        loader.setDRACOLoader(draco);
      }
      const gltf = await new Promise((resolve, reject) => {
        loader.load('/saltline/models/Soldier.glb', resolve, undefined, reject);
      });
      soldierTemplate = { scene: gltf.scene, animations: gltf.animations || [] };
      console.log('[Saltline MP] Loaded Soldier.glb with clips:', soldierTemplate.animations.map((a) => a.name));

      // Upgrade any already-spawned remote operators to the real Soldier.glb model!
      for (const entry of remotePlayers.values()) {
        upgradeOperatorToSoldier(entry);
      }
    } catch (err) {
      console.warn('[Saltline MP] Could not load Soldier.glb, using fallback rig:', err);
    } finally {
      soldierLoading = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Styles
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
      .slmp-entry-btn:hover { transform: translateY(-1px); }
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

      /* In-match HUD */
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

      /* CS / Half-Life Bottom Arsenal & Economy Bar */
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

      /* Half-Life / CS 1.6 Classic Buy Menu (Left Side, Keyboard-first!) */
      .slmp-buy {
        position: fixed; left: 24px; top: 50%; transform: translateY(-50%); z-index: 125;
        width: 320px; background: rgba(8, 13, 20, 0.92);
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

      /* CS 1.6 Dynamic Crosshair for All Weapons */
      .slmp-ch {
        position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%);
        z-index: 96; pointer-events: none;
      }
      .slmp-ch-dot {
        position: absolute; width: 3px; height: 3px; border-radius: 50%;
        background: #4ade80; left: -1.5px; top: -1.5px;
        box-shadow: 0 0 4px rgba(0,0,0,0.9);
      }
      .slmp-ch-bar {
        position: absolute; background: #4ade80;
        box-shadow: 0 0 3px rgba(0,0,0,0.95);
      }
      .slmp-ch-bar.t { width: 2px; height: 10px; left: -1px; bottom: var(--gap, 6px); }
      .slmp-ch-bar.b { width: 2px; height: 10px; left: -1px; top: var(--gap, 6px); }
      .slmp-ch-bar.l { width: 10px; height: 2px; right: var(--gap, 6px); top: -1px; }
      .slmp-ch-bar.r { width: 10px; height: 2px; left: var(--gap, 6px); top: -1px; }
      .slmp-ch.shotgun .slmp-ch-bar { display: none; }
      .slmp-ch-ring {
        display: none; position: absolute; width: 42px; height: 42px;
        left: -21px; top: -21px; border-radius: 50%;
        border: 2px solid rgba(74, 222, 128, 0.85);
        box-shadow: 0 0 4px rgba(0,0,0,0.85);
      }
      .slmp-ch.shotgun .slmp-ch-ring { display: block; }
      .slmp-ch.sniper .slmp-ch-bar { opacity: 0.45; }

      /* AWP 46 Sniper Scope (CS 1.6 Mil-Dot) */
      .slmp-scope {
        position: fixed; inset: 0; z-index: 97; pointer-events: none;
        background: radial-gradient(circle at center, transparent 30%, rgba(0,0,0,0.98) 43%);
        display: flex; align-items: center; justify-content: center;
      }
      .slmp-scope-ring {
        position: relative; width: min(68vh, 68vw); height: min(68vh, 68vw);
        border: 2px solid rgba(15,23,42,0.9); border-radius: 50%;
      }
      .slmp-scope-h { position: absolute; left: 0; right: 0; top: 50%; height: 1.5px; background: rgba(0,0,0,0.92); }
      .slmp-scope-v { position: absolute; top: 0; bottom: 0; left: 50%; width: 1.5px; background: rgba(0,0,0,0.92); }
      .slmp-scope-ticks-h {
        position: absolute; left: 22%; right: 22%; top: 50%; height: 10px; margin-top: -5px;
        background: repeating-linear-gradient(90deg, transparent 0 18px, rgba(0,0,0,0.9) 18px 20px);
      }
      .slmp-scope-ticks-v {
        position: absolute; top: 22%; bottom: 22%; left: 50%; width: 10px; margin-left: -5px;
        background: repeating-linear-gradient(0deg, transparent 0 18px, rgba(0,0,0,0.9) 18px 20px);
      }
      .slmp-scope-dot { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px 0 0 -2.5px; border-radius: 50%; background: #ef4444; box-shadow: 0 0 8px #ef4444; }
      .slmp-scope-tag { position: absolute; bottom: 14%; font: 800 12px/1 ui-monospace, monospace; color: #4ade80; letter-spacing: 2px; }

      .slmp-respawn {
        position: absolute; left: 50%; top: 38%; transform: translate(-50%, -50%);
        background: rgba(9, 14, 23, 0.88); border: 1px solid rgba(239,68,68,0.55);
        padding: 16px 28px; border-radius: 10px; text-align: center; color: #f8fafc;
      }
      .slmp-respawn h3 { margin: 0 0 6px; color: #f87171; font: 800 18px/1 ui-monospace, monospace; }

      .slmp-board {
        position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
        width: min(90vw, 520px); background: rgba(9,14,23,0.92);
        border: 1px solid rgba(56,189,248,0.45); border-radius: 12px; padding: 18px; color: #f8fafc;
      }
      .slmp-board table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
      .slmp-board th, .slmp-board td { text-align: left; padding: 6px 8px; border-bottom: 1px solid rgba(148,163,184,0.15); }
      .slmp-board th { color: #94a3b8; font-size: 11px; text-transform: uppercase; }
    `;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // 4. Spawn points on Berth 4
  // ---------------------------------------------------------------------------
  function collectSpawnPoints() {
    const pts = [];
    if (G.level && G.level.playerStart && G.level.playerStart.pos) {
      pts.push({ pos: G.level.playerStart.pos.clone(), yaw: G.level.playerStart.yaw || 0 });
    }
    const raw = (G.level && G.level.enemySpawns) || [];
    for (const sp of raw) {
      if (sp && sp.type === 'ground' && sp.pos) {
        if (!pts.some((p) => p.pos.distanceTo(sp.pos) < 10)) {
          pts.push({ pos: sp.pos.clone(), yaw: Math.atan2(-sp.pos.x, -sp.pos.z) });
        }
      }
    }
    if (pts.length === 0) pts.push({ pos: new THREE.Vector3(0, 0, 4), yaw: 0 });
    spawnPoints = pts;
  }

  function getSpawn(idx) {
    if (spawnPoints.length === 0) collectSpawnPoints();
    const s = spawnPoints[Math.abs(idx || 0) % spawnPoints.length];
    return { pos: s.pos.clone(), yaw: s.yaw };
  }

  // ---------------------------------------------------------------------------
  // 5. Remote Player — Real Animated Soldier.glb (with team ring & nameplate)
  // ---------------------------------------------------------------------------
  function upgradeOperatorToSoldier(entry) {
    if (!soldierTemplate || !window.__SaltlineGLTF || entry.hasSoldierModel) return;
    entry.hasSoldierModel = true;

    // Remove fallback visual children
    if (entry.fallbackGroup) {
      entry.group.remove(entry.fallbackGroup);
      entry.fallbackGroup = null;
    }

    const model = window.__SaltlineGLTF.cloneSkeleton(soldierTemplate.scene);
    model.scale.setScalar(1.0);
    // Soldier.glb faces -Z natively, matching Saltline forward
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // Subtle team indicator ring at feet + glowing shoulder beacon
    const teamColor = entry.team === 'blue' ? 0x38bdf8 : entry.team === 'red' ? 0xf43f5e : 0xfb923c;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.52, 24),
      new THREE.MeshBasicMaterial({ color: teamColor, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    entry.teamRing = ring;

    const mixer = new THREE.AnimationMixer(model);
    const clips = soldierTemplate.animations;
    const findClip = (name) => clips.find((c) => c.name.toLowerCase().includes(name)) || clips[0];
    const idleAction = mixer.clipAction(findClip('idle'));
    const walkAction = mixer.clipAction(findClip('walk'));
    const runAction = mixer.clipAction(findClip('run'));
    idleAction.play();
    walkAction.play();
    runAction.play();
    walkAction.setEffectiveWeight(0);
    runAction.setEffectiveWeight(0);

    entry.modelRoot = model;
    entry.mixer = mixer;
    entry.actions = { idle: idleAction, walk: walkAction, run: runAction };
    entry.group.add(model, ring);
  }

  function createRemoteOperator(player) {
    const group = new THREE.Group();
    const teamColor = player.team === 'blue' ? 0x38bdf8 : player.team === 'red' ? 0xf43f5e : 0xfb923c;

    // Minimal temporary silhouette while Soldier.glb loads (~100ms)
    const fallbackGroup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 0.95, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 })
    );
    body.position.y = 0.95;
    fallbackGroup.add(body);
    group.add(fallbackGroup);

    // Overhead Name + HP + Weapon Sprite
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const ctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(1.55, 0.44, 1);
    sprite.position.y = 2.15;
    group.add(sprite);

    const sp = getSpawn(player.spawnIdx);
    group.position.copy(sp.pos);
    G.scene.add(group);

    const entry = {
      id: player.id,
      name: player.name,
      team: player.team,
      hp: player.hp ?? 100,
      activeWeapon: player.activeWeapon || 'pac9',
      alive: player.alive !== false,
      group,
      fallbackGroup,
      hasSoldierModel: false,
      modelRoot: null,
      teamRing: null,
      mixer: null,
      actions: null,
      canvas,
      ctx,
      tex,
      lastLabel: '',
      targetPos: sp.pos.clone(),
      targetYaw: sp.yaw,
      targetPitch: 0,
      crouch: false,
      speed: 0
    };

    if (soldierTemplate) {
      upgradeOperatorToSoldier(entry);
    } else {
      ensureSoldierLoaded();
    }
    updateOperatorLabel(entry);
    return entry;
  }

  function updateOperatorLabel(entry) {
    const wName = (WEAPONS[entry.activeWeapon] && WEAPONS[entry.activeWeapon].name) || 'PAC-9';
    const key = `${entry.name}|${entry.hp}|${entry.team}|${wName}`;
    if (entry.lastLabel === key) return;
    entry.lastLabel = key;
    const { ctx, canvas } = entry;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(9, 14, 23, 0.8)';
    ctx.fillRect(14, 4, 228, 36);
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = entry.team === 'blue' ? '#7dd3fc' : entry.team === 'red' ? '#fda4af' : '#fed7aa';
    ctx.fillText(`${entry.name.slice(0, 12)}`, 128, 28);

    const ratio = Math.max(0, Math.min(1, entry.hp / 100));
    ctx.fillStyle = 'rgba(9, 14, 23, 0.9)';
    ctx.fillRect(36, 46, 184, 14);
    ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(38, 48, 180 * ratio, 10);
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
      entry.hp = p.hp;
      entry.activeWeapon = p.activeWeapon || 'pac9';
      entry.alive = p.alive;
      entry.group.visible = p.alive;
      if (entry.teamRing) {
        entry.teamRing.material.color.setHex(
          entry.team === 'blue' ? 0x38bdf8 : entry.team === 'red' ? 0xf43f5e : 0xfb923c
        );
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
  // 6. Raycast Hitbox + Multi-Weapon Ballistics Hook
  // ---------------------------------------------------------------------------
  function raySphereHit(origin, dir, center, radius, maxDist) {
    const ocX = origin.x - center.x;
    const ocY = origin.y - center.y;
    const ocZ = origin.z - center.z;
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
      point: new THREE.Vector3(px, py, pz),
      normal: new THREE.Vector3((px - center.x) / radius, (py - center.y) / radius, (pz - center.z) / radius)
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

      const hHit = raySphereHit(origin, dir, new THREE.Vector3(base.x, base.y + 1.62 + crouchOff, base.z), 0.28, bestDist);
      if (hHit) {
        bestDist = hHit.dist;
        best = { entry, hit: hHit, part: 'weak' };
      }

      const cHit = raySphereHit(origin, dir, new THREE.Vector3(base.x, base.y + 1.15 + crouchOff * 0.65, base.z), 0.42, bestDist);
      if (cHit) {
        bestDist = cHit.dist;
        best = { entry, hit: cHit, part: 'body' };
      }

      const lHit = raySphereHit(origin, dir, new THREE.Vector3(base.x, base.y + 0.55, base.z), 0.38, bestDist);
      if (lHit) {
        bestDist = lHit.dist;
        best = { entry, hit: lHit, part: 'body' };
      }
    }

    if (!best) return null;
    const { entry, hit, part } = best;
    return {
      dist: hit.dist,
      point: hit.point,
      normal: hit.normal,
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

  function customPlayerShot(origin, dir, opts = {}) {
    if (!mpActive) return originalPlayerShot(origin, dir, opts);

    const w = getActiveWeaponDef();
    const now = performance.now();
    if (now - lastCustomShotAt < w.fireDelayMs) {
      return null;
    }
    lastCustomShotAt = now;

    if (w.recoil > 0.02 && G.player && G.player.addRecoil) {
      G.player.addRecoil(w.recoil, (Math.random() - 0.5) * w.recoil * 0.5);
    }
    fpRecoilZ = Math.min(0.14, fpRecoilZ + 0.06 + w.recoil * 0.6);
    fpRecoilPitch = Math.min(0.24, fpRecoilPitch + 0.05 + w.recoil * 1.2);
    fpMuzzleTimer = 0.055;
    chBloom = Math.min(18, chBloom + 6 + w.recoil * 80);

    // Primary pellet
    const mainRes = originalPlayerShot(origin, dir, { ...opts, damage: w.dmg });

    // Extra pellets for M3 Shotgun!
    if (w.pellets > 1) {
      for (let i = 1; i < w.pellets; i++) {
        const spreadDir = dir.clone();
        spreadDir.x += (Math.random() - 0.5) * w.spread * 2;
        spreadDir.y += (Math.random() - 0.5) * w.spread * 2;
        spreadDir.z += (Math.random() - 0.5) * w.spread * 2;
        spreadDir.normalize();
        const res = originalPlayerShot(origin, spreadDir, { ...opts, damage: w.dmg });
        if (G.fx && G.fx.tracer) {
          const end = res && res.point ? res.point : origin.clone().addScaledVector(spreadDir, 80);
          G.fx.tracer(origin, end);
        }
      }
    }

    return mainRes;
  }

  function activatePvpHooks() {
    ensureSoldierLoaded();
    if (!originalEnemySpawn) originalEnemySpawn = G.enemies.spawn;
    if (!originalEnemyRaycast) originalEnemyRaycast = G.enemies.raycast;
    if (!originalPlayerShot) originalPlayerShot = G.combat.playerShot.bind(G.combat);

    G.enemies.clear();
    G.enemies.spawn = () => null;
    G.enemies.raycast = pvpRaycast;
    G.combat.playerShot = customPlayerShot;

    if (!fireHookInstalled) {
      fireHookInstalled = true;
      G.events.on('weapon:fire', () => {
        if (!mpActive || !socket || !currentRoom || currentRoom.status !== 'PLAYING') return;
        const origin = G.player.eye.clone();
        const dir = G.player.forward.clone().normalize();
        const wall = G.physics.raycast(origin, dir, 220);
        const dist = wall ? wall.dist : 180;
        const target = origin.clone().addScaledVector(dir, dist);
        socket.emit('sl:shoot', {
          ox: origin.x,
          oy: origin.y - 0.12,
          oz: origin.z,
          tx: target.x,
          ty: target.y,
          tz: target.z
        });
      });

      G.events.on('player:dead', () => {
        if (!mpActive) return;
        closeBuyMenu();
        setTimeout(() => {
          if (mpActive && G.game && G.game.menus) G.game.menus.show('none');
        }, 1600);
      });
    }

    if (!animHookInstalled) {
      animHookInstalled = true;
      const origFrame = G.render.frame.bind(G.render);
      G.render.frame = (dt) => {
        if (mpActive) {
          updateRemoteOperators(dt || 0.016);
          updateAwpScope();
          syncActiveWeaponViewmodel();
          updateCustomWeaponAnim(dt || 0.016);
          updateCrosshair(dt || 0.016);
        }
        return origFrame(dt);
      };
    }

    if (!stateSendTimer) {
      stateSendTimer = setInterval(() => {
        if (!mpActive || !socket || !currentRoom || currentRoom.status !== 'PLAYING' || !G.player) return;
        socket.emit('sl:state', {
          x: G.player.pos.x,
          y: G.player.pos.y,
          z: G.player.pos.z,
          yaw: G.player.yaw,
          pitch: G.player.pitch,
          crouch: G.player.crouching,
          ads: G.player.ads > 0.3,
          speed: G.player.speed
        });
      }, 45);
    }
  }

  function deactivatePvpHooks() {
    mpActive = false;
    closeBuyMenu();
    if (window.__SaltlineItaly && window.__SaltlineItaly.isActive()) {
      window.__SaltlineItaly.deactivate(G);
      collectSpawnPoints();
    }
    if (originalEnemySpawn) G.enemies.spawn = originalEnemySpawn;
    if (originalEnemyRaycast) G.enemies.raycast = originalEnemyRaycast;
    if (originalPlayerShot) G.combat.playerShot = originalPlayerShot;
    clearRemoteOperators();
    if (stateSendTimer) {
      clearInterval(stateSendTimer);
      stateSendTimer = null;
    }
    if (scopeEl) scopeEl.classList.add('slmp-hidden');
    if (fpWeaponRig) fpWeaponRig.visible = false;
    if (origPac9Children) {
      for (const ch of origPac9Children) ch.visible = true;
    }
    if (G && G.weapon && G.weapon.setVisible) G.weapon.setVisible(true);
  }

  function updateCrosshair(dt) {
    if (!chEl || !G || !G.player) return;
    const show = Boolean(mpActive && currentRoom && currentRoom.status === 'PLAYING' && G.player.alive && !awpScoped && !buyMenuOpen);
    chEl.classList.toggle('slmp-hidden', !show);
    if (!show) return;

    const w = getActiveWeaponDef();
    chEl.classList.toggle('shotgun', w.id === 'm3');
    chEl.classList.toggle('sniper', w.id === 'awp');

    chBloom = Math.max(0, chBloom - dt * 28);
    const moveGap = Math.min(8, (G.player.speed || 0) * 1.1);
    const adsTighten = G.player.ads > 0.3 ? 0.45 : 1;
    const gap = Math.max(3, Math.round((5 + moveGap + chBloom) * adsTighten));
    chEl.style.setProperty('--gap', gap + 'px');
  }

  function updateAwpScope() {
    if (!scopeEl || !G.player) return;
    const w = getActiveWeaponDef();
    const shouldScope = Boolean(w.scope && G.player.ads > 0.5 && G.player.alive && !buyMenuOpen);
    if (shouldScope !== awpScoped) {
      awpScoped = shouldScope;
      scopeEl.classList.toggle('slmp-hidden', !awpScoped);
      if (G.camera) {
        G.camera.fov = awpScoped ? 22 : (G.player.baseFov || 75);
        G.camera.updateProjectionMatrix();
      }
      syncActiveWeaponViewmodel();
    }
  }

  function updateRemoteOperators(dt) {
    const k = Math.min(1, dt * 14);
    for (const e of remotePlayers.values()) {
      if (!e.alive) continue;
      e.group.position.lerp(e.targetPos, k);

      let diff = e.targetYaw - e.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      e.group.rotation.y += diff * k;

      if (e.modelRoot) {
        // Crouch height compression on skeletal model
        const targetScaleY = e.crouch ? 0.72 : 1.0;
        e.modelRoot.scale.y += (targetScaleY - e.modelRoot.scale.y) * k;
      }

      if (e.mixer && e.actions) {
        e.mixer.update(dt);
        const spd = e.speed || 0;
        const runW = spd > 4.2 ? 1 : 0;
        const walkW = spd > 0.35 && spd <= 4.2 ? 1 : 0;
        const idleW = spd <= 0.35 ? 1 : 0;
        e.actions.idle.setEffectiveWeight(e.actions.idle.getEffectiveWeight() + (idleW - e.actions.idle.getEffectiveWeight()) * k);
        e.actions.walk.setEffectiveWeight(e.actions.walk.getEffectiveWeight() + (walkW - e.actions.walk.getEffectiveWeight()) * k);
        e.actions.run.setEffectiveWeight(e.actions.run.getEffectiveWeight() + (runW - e.actions.run.getEffectiveWeight()) * k);
      }
    }
  }

  // 3D Spatial HRTF Gunshot Audio (Web Audio PannerNode synced to G.camera)
  let spatialCtx = null;
  function play3DGunshot(x, y, z) {
    try {
      if (!spatialCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        spatialCtx = new AC();
      }
      if (spatialCtx.state === 'suspended') spatialCtx.resume();
      const now = spatialCtx.currentTime;

      // Sync listener to Saltline camera
      const L = spatialCtx.listener;
      if (G && G.camera && L) {
        const cp = G.camera.position;
        const fwd = G.player && G.player.forward ? G.player.forward : new THREE.Vector3(0, 0, -1);
        if (L.positionX) {
          L.positionX.setValueAtTime(cp.x, now);
          L.positionY.setValueAtTime(cp.y, now);
          L.positionZ.setValueAtTime(cp.z, now);
          L.forwardX.setValueAtTime(fwd.x, now);
          L.forwardY.setValueAtTime(fwd.y, now);
          L.forwardZ.setValueAtTime(fwd.z, now);
          L.upX.setValueAtTime(0, now);
          L.upY.setValueAtTime(1, now);
          L.upZ.setValueAtTime(0, now);
        }
      }

      const panner = spatialCtx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 4;
      panner.maxDistance = 85;
      panner.rolloffFactor = 1.4;
      if (panner.positionX) {
        panner.positionX.setValueAtTime(x, now);
        panner.positionY.setValueAtTime(y, now);
        panner.positionZ.setValueAtTime(z, now);
      }

      // Punchy rifle crack noise burst
      const dur = 0.14;
      const len = Math.floor(spatialCtx.sampleRate * dur);
      const buf = spatialCtx.createBuffer(1, len, spatialCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));

      const src = spatialCtx.createBufferSource();
      src.buffer = buf;
      const bp = spatialCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100, now);
      bp.Q.value = 0.8;
      const gain = spatialCtx.createGain();
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(bp).connect(gain).connect(panner).connect(spatialCtx.destination);
      src.start(now);
      src.stop(now + dur);
    } catch {
      // ignore audio context errors
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Socket.IO Connection & Match Lifecycle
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
      activatePvpHooks();
      closeLobby();
      closeBuyMenu();
      hideEndOverlay();
      hideRespawnBanner();

      // Switch 3D Map: real cs_italy.glb (with Octree + BVH) or Berth 4
      if (room.mapId === 'cs_italy' && window.__SaltlineMaps) {
        if (G.hud && G.hud.message) {
          G.hud.message('Đang tải bản đồ cs_italy.glb...', 4);
        }
        try {
          spawnPoints = await window.__SaltlineMaps.activate(G, 'cs_italy');
        } catch (err) {
          console.error('[Saltline MP] Failed to load GLB map:', room.mapId, err);
          collectSpawnPoints();
        }
      } else {
        if (window.__SaltlineMaps && window.__SaltlineMaps.isActive()) {
          window.__SaltlineMaps.deactivate(G);
        }
        collectSpawnPoints();
      }

      G.game.start({ skipIntro: true, quick: true });
      G.enemies.clear();

      const me = getMyPlayer();
      const sp = getSpawn(me ? me.spawnIdx : 0);
      G.player.reset(sp);
      if (G.weapon && G.weapon.reset) G.weapon.reset();
      if (G.hud) {
        G.hud.setMarkers && G.hud.setMarkers([]);
        const mLabel = room.mapId === 'cs_italy' ? 'cs_italy (CS 1.6)' : 'Berth 4';
        G.hud.setObjective && G.hud.setObjective(`${mLabel} • Press [B] to Buy Weapons`);
      }

      syncRemoteOperatorsFromRoom();
      syncActiveWeaponViewmodel();
      showHud(true);
      updateHudBar();
      updateEconAndArsenal();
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
      const from = new THREE.Vector3(sh.ox, sh.oy, sh.oz);
      const to = new THREE.Vector3(sh.tx, sh.ty, sh.tz);
      const dir = to.clone().sub(from).normalize();
      try {
        G.fx.tracer && G.fx.tracer(from, to);
        G.fx.muzzleFlash && G.fx.muzzleFlash(from, dir);
        play3DGunshot(sh.ox, sh.oy, sh.oz);
      } catch {
        // ignore
      }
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
      const victimEntry = remotePlayers.get(ev.victimId);
      if (victimEntry) {
        victimEntry.alive = false;
        victimEntry.group.visible = false;
        try {
          G.fx.explosion && G.fx.explosion(victimEntry.group.position.clone().add(new THREE.Vector3(0, 1, 0)), 0.85);
        } catch {
          // ignore
        }
      }
      const wName = (WEAPONS[ev.weapon] && WEAPONS[ev.weapon].name) || 'PAC-9';
      pushKillFeed(ev.killerName, ev.victimName, wName, ev.headshot);
      if (ev.victimId === myPlayerId) showRespawnBanner(ev.killerName, wName);
    });

    socket.on('sl:p_respawn', ({ playerId, spawnIdx }) => {
      if (!mpActive) return;
      const sp = getSpawn(spawnIdx);
      if (playerId === myPlayerId) {
        hideRespawnBanner();
        if (G.game && G.game.menus) G.game.menus.show('none');
        G.game.start({ skipIntro: true, quick: true });
        G.enemies.clear();
        G.player.reset(sp);
        if (G.weapon && G.weapon.reset) G.weapon.reset();
        if (G.input && G.input.requestLock) G.input.requestLock();
      } else {
        const entry = remotePlayers.get(playerId);
        if (entry) {
          entry.alive = true;
          entry.hp = 100;
          entry.group.position.copy(sp.pos);
          entry.targetPos.copy(sp.pos);
          entry.group.visible = true;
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
  // 8. Half-Life / CS 1.6 Buy Menu Logic & UI
  // ---------------------------------------------------------------------------
  let entryBtn, lobbyEl, hudEl, topbarEl, kfEl, econEl, arsenalEl, respawnEl, boardEl, buyEl, chEl, scopeEl, endEl;
  let chBloom = 0;
  let lobbyError = '';
  let buyFeedback = '';
  let selectedMode = 'ffa';
  let selectedMap = 'cs_italy';

  function openBuyMenu() {
    if (!mpActive || !currentRoom || currentRoom.status !== 'PLAYING') return;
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

  function buyItem(itemId) {
    if (!socket) return;
    socket.emit('sl:buy', { itemId }, (res) => {
      if (res && res.ok) {
        const me = getMyPlayer();
        if (me) {
          if (res.money !== undefined) me.money = res.money;
          if (res.armor !== undefined) me.armor = res.armor;
          if (res.activeWeapon) {
            me.activeWeapon = res.activeWeapon;
            const wDef = WEAPONS[res.activeWeapon];
            if (wDef && wDef.slot === 'primary') me.primaryWeapon = res.activeWeapon;
            if (wDef && wDef.slot === 'secondary') me.secondaryWeapon = res.activeWeapon;
          }
        }
        buyFeedback = `✓ Đã mua ${itemId.toUpperCase()}!`;
        if (G.events) G.events.emit('ui:click', {});
        if (G.hud && G.hud.message) {
          const wName = (WEAPONS[itemId] && WEAPONS[itemId].name) || 'Kevlar + Helmet';
          G.hud.message(`EQUIPPED: ${wName}`, 2.4);
        }
        closeBuyMenu();
        syncActiveWeaponViewmodel();
        updateEconAndArsenal();
      } else {
        buyFeedback = (res && res.error) || 'Không thể mua!';
        renderBuyMenu();
      }
    });
  }

  function renderBuyMenu() {
    if (!buyEl || !buyMenuOpen) return;
    const me = getMyPlayer();
    const money = me ? me.money : 0;

    if (!buyCategory) {
      buyEl.innerHTML = `
        <div class="slmp-buy-title"><span>BUY MENU (HALF-LIFE / CS)</span><span style="color:#4ade80">$${money}</span></div>
        <div class="slmp-buy-sub">Nhấn phím số nhanh (VD: <b>B42</b> = AK-47, <b>B46</b> = AWP, <b>B82</b> = Giáp)</div>
        ${BUY_CATEGORIES.map(
          (cat) => `<button class="slmp-buy-item" data-cat="${cat.key}"><span>${cat.label}</span><span>›</span></button>`
        ).join('')}
        <button class="slmp-buy-item" data-close="1" style="margin-top:6px;opacity:0.75"><span>0. ĐÓNG MENU [B / ESC]</span><span></span></button>
        <div class="slmp-buy-msg">${buyFeedback}</div>
      `;
      buyEl.querySelectorAll('[data-cat]').forEach((b) => {
        b.onclick = () => {
          buyCategory = b.getAttribute('data-cat');
          renderBuyMenu();
        };
      });
      buyEl.querySelector('[data-close]').onclick = () => closeBuyMenu();
      return;
    }

    const cat = BUY_CATEGORIES.find((c) => c.key === buyCategory);
    if (!cat) {
      buyCategory = null;
      return renderBuyMenu();
    }
    buyEl.innerHTML = `
      <div class="slmp-buy-title"><span>${cat.label}</span><span style="color:#4ade80">$${money}</span></div>
      <div class="slmp-buy-sub">Nhấn phím số để mua ngay • Nhấn 0 để quay lại</div>
      ${cat.items
        .map((it) => {
          const cant = money < it.price;
          return `<button class="slmp-buy-item ${cant ? 'cant' : ''}" data-buy="${it.id}">
            <span><b>${it.key}.</b> ${it.label}</span>
            <span class="slmp-buy-price">${it.price === 0 ? 'FREE' : '$' + it.price}</span>
          </button>`;
        })
        .join('')}
      <button class="slmp-buy-item" data-back="1" style="margin-top:6px;opacity:0.75"><span>0. QUAY LẠI</span><span>‹</span></button>
      <div class="slmp-buy-msg">${buyFeedback}</div>
    `;
    buyEl.querySelectorAll('[data-buy]').forEach((b) => {
      b.onclick = () => buyItem(b.getAttribute('data-buy'));
    });
    buyEl.querySelector('[data-back]').onclick = () => {
      buyCategory = null;
      renderBuyMenu();
    };
  }

  function handleBuyKey(e) {
    if (!mpActive || !currentRoom || currentRoom.status !== 'PLAYING') return;
    if (e.code === 'KeyB') {
      e.preventDefault();
      if (buyMenuOpen) closeBuyMenu();
      else openBuyMenu();
      return;
    }
    if (!buyMenuOpen) {
      // Weapon switch 1 (Primary) / 2 (Secondary)
      const me = getMyPlayer();
      if (!me) return;
      if (e.code === 'Digit1' && me.primaryWeapon && me.activeWeapon !== me.primaryWeapon) {
        me.activeWeapon = me.primaryWeapon;
        syncActiveWeaponViewmodel();
        updateEconAndArsenal();
        socket.emit('sl:weapon_switch', { weaponId: me.primaryWeapon });
      } else if (e.code === 'Digit2' && me.secondaryWeapon && me.activeWeapon !== me.secondaryWeapon) {
        me.activeWeapon = me.secondaryWeapon;
        syncActiveWeaponViewmodel();
        updateEconAndArsenal();
        socket.emit('sl:weapon_switch', { weaponId: me.secondaryWeapon });
      }
      return;
    }

    // Buy menu keyboard shortcuts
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
      if (buyCategory) {
        buyCategory = null;
        renderBuyMenu();
      } else {
        closeBuyMenu();
      }
      return;
    }

    if (!buyCategory) {
      if (BUY_CATEGORIES.some((c) => c.key === digit)) {
        buyCategory = digit;
        renderBuyMenu();
      }
    } else {
      const cat = BUY_CATEGORIES.find((c) => c.key === buyCategory);
      const item = cat && cat.items.find((it) => it.key === digit);
      if (item) buyItem(item.id);
    }
  }

  // ---------------------------------------------------------------------------
  // 9. DOM UI
  // ---------------------------------------------------------------------------
  function buildUI() {
    injectStyles();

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

    scopeEl = document.createElement('div');
    scopeEl.className = 'slmp-scope slmp-hidden';
    scopeEl.innerHTML = '<div class="slmp-scope-ring"><div class="slmp-scope-h"></div><div class="slmp-scope-v"></div><div class="slmp-scope-ticks-h"></div><div class="slmp-scope-ticks-v"></div><div class="slmp-scope-dot"></div></div><div class="slmp-scope-tag">AWP 46 • 4.0× OPTIC</div>';
    document.body.appendChild(scopeEl);

    endEl = document.createElement('div');
    endEl.className = 'slmp-overlay slmp-hidden';
    document.body.appendChild(endEl);

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' && mpActive) {
        e.preventDefault();
        renderScoreboard();
        boardEl.classList.remove('slmp-hidden');
        return;
      }
      handleBuyKey(e);
    }, true);

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Tab' && mpActive) boardEl.classList.add('slmp-hidden');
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

  function updateHudBar() {
    if (!currentRoom || !topbarEl) return;
    const scoreHtml =
      currentRoom.mode === 'tdm'
        ? `<span class="slmp-sc-blue">BLUE ${currentRoom.scores.blue}</span> <span>vs</span> <span class="slmp-sc-red">${currentRoom.scores.red} RED</span>`
        : `<span>FFA (${currentRoom.players.length}/4) • Mục tiêu ${currentRoom.killLimit} kills</span>`;
    topbarEl.innerHTML = `
      <span>PHÒNG ${currentRoom.roomCode}</span>
      <span>•</span>
      <span class="slmp-timer">${fmtTime(currentRoom.timeLeft)}</span>
      <span>•</span>
      ${scoreHtml}
      <span style="color:#94a3b8;font-size:11px">[TAB] Điểm • [B] Mua súng</span>
    `;
  }

  function updateEconAndArsenal() {
    const me = getMyPlayer();
    if (!me || !econEl || !arsenalEl) return;
    econEl.innerHTML = `
      <span class="slmp-money">$${me.money}</span>
      <span class="slmp-armor">🛡️ ${me.armor}</span>
      <span class="slmp-buy-hint">[B] MUA SÚNG (B42 AK • B46 AWP • B82 GIÁP)</span>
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

  function showRespawnBanner(killerName, wName) {
    respawnEl.innerHTML = `<h3>BẠN ĐÃ BỊ HẠ BỞI ${killerName} (${wName})</h3><div class="slmp-muted">Tự động hồi sinh sau 3 giây (+$300)...</div>`;
    respawnEl.classList.remove('slmp-hidden');
  }

  function hideRespawnBanner() {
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
          ${sorted
            .map(
              (p) => `<tr>
                <td><b>${p.name}</b>${p.id === myPlayerId ? ' (Bạn)' : ''}</td>
                <td style="color:${p.team === 'blue' ? '#38bdf8' : p.team === 'red' ? '#fb7185' : '#fb923c'}">${p.team.toUpperCase()}</td>
                <td>${(WEAPONS[p.activeWeapon] && WEAPONS[p.activeWeapon].name) || 'PAC-9'}</td>
                <td style="color:#4ade80">$${p.money ?? 0}</td>
                <td><b>${p.kills}</b> / ${p.deaths}</td>
              </tr>`
            )
            .join('')}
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
          ${sorted
            .map(
              (p) => `<div class="slmp-p-row ${p.team}">
                <span><b>${p.name}</b></span>
                <span>${p.kills} Kills / ${p.deaths} Deaths</span>
              </div>`
            )
            .join('')}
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

  function hideEndOverlay() {
    endEl.classList.add('slmp-hidden');
  }

  function openLobby() {
    ensureSocket();
    ensureSoldierLoaded();
    lobbyError = '';
    lobbyEl.classList.remove('slmp-hidden');
    refreshOpenRooms();
    renderLobby();
  }

  function closeLobby() {
    lobbyEl.classList.add('slmp-hidden');
  }

  function refreshOpenRooms() {
    if (!socket) return;
    socket.emit('sl:list_rooms', {}, (res) => {
      if (res && res.ok) {
        openRooms = res.rooms || [];
        renderLobby();
      }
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
            ${
              currentRoom.mode === 'tdm'
                ? `<div style="display:flex;gap:6px">
                     <button class="slmp-btn cyan" id="slmp-sw-blue">Vào Đội Xanh</button>
                     <button class="slmp-btn danger" id="slmp-sw-red">Vào Đội Đỏ</button>
                   </div>`
                : ''
            }
          </div>

          <div class="slmp-players">
            ${currentRoom.players
              .map(
                (p) => `<div class="slmp-p-row ${p.team}">
                  <span><b>${p.name}</b> ${p.id === currentRoom.hostPlayerId ? '<span style="color:#facc15;font-size:11px">[HOST]</span>' : ''} ${p.id === myPlayerId ? '<span style="color:#38bdf8;font-size:11px">[BẠN]</span>' : ''}</span>
                  <span style="font-size:12px;color:#94a3b8">${p.team === 'blue' ? '🔵 BLUE' : p.team === 'red' ? '🔴 RED' : '⚔️ FFA'}</span>
                </div>`
              )
              .join('')}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;flex-wrap:wrap;gap:10px">
            <span class="slmp-muted">Trong trận bấm <b>B</b> mua súng kiểu Half-Life (<b>B42</b> AK-47, <b>B46</b> AWP, <b>B21</b> Shotgun, <b>B82</b> Giáp).</span>
            ${
              isHost
                ? '<button class="slmp-btn primary" id="slmp-start">🎯 BẮT ĐẦU TRẬN ĐẤU PvP</button>'
                : '<span class="slmp-muted">Đang chờ chủ phòng bắt đầu...</span>'
            }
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
            <div class="slmp-kicker">SALTLINE TERMINAL • BERTH 4</div>
            <h2 class="slmp-title">SALTLINE ONLINE PvP (4P + MUA SÚNG CS)</h2>
          </div>
          <button class="slmp-close" id="slmp-close">✕ Đóng (Chơi Solo)</button>
        </div>

        ${lobbyError ? `<div class="slmp-err">${lobbyError}</div>` : ''}

        <div class="slmp-grid">
          <div class="slmp-box">
            <div>
              <label class="slmp-label">Tên chiến binh</label>
              <input class="slmp-input" id="slmp-name" maxlength="18" value="${savedName}" />
            </div>

            <div>
              <label class="slmp-label">Chế độ chơi</label>
              <div class="slmp-seg">
                <button id="slmp-mode-ffa" class="${selectedMode === 'ffa' ? 'active' : ''}">⚔️ Đấu Đơn 4P (FFA)</button>
                <button id="slmp-mode-tdm" class="${selectedMode === 'tdm' ? 'active' : ''}">🔵🔴 Đội 2v2 (TDM)</button>
              </div>
            </div>

            <div>
              <label class="slmp-label">Bản đồ thi đấu</label>
              <div class="slmp-seg">
                <button id="slmp-pick-italy" class="${selectedMap === 'cs_italy' ? 'active' : ''}">🏛️ cs_italy (CS 1.6)</button>
                <button id="slmp-pick-berth" class="${selectedMap === 'berth4' ? 'active' : ''}">🚢 Berth 4 (Cảng)</button>
              </div>
            </div>

            <button class="slmp-btn primary" id="slmp-create">+ TẠO PHÒNG PvP MỚI</button>

            <div style="border-top:1px solid rgba(148,163,184,0.16);padding-top:10px">
              <label class="slmp-label">Vào nhanh bằng mã phòng</label>
              <div class="slmp-join-row">
                <input class="slmp-input" id="slmp-code" placeholder="VD: SLABCD" style="text-transform:uppercase" />
                <button class="slmp-btn cyan" id="slmp-join">VÀO</button>
              </div>
            </div>
          </div>

          <div class="slmp-box">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="slmp-label" style="margin:0">Phòng đang mở (${openRooms.length})</span>
              <button class="slmp-close" id="slmp-refresh" style="font-size:11px;padding:4px 8px">Làm mới</button>
            </div>
            <div class="slmp-room-list">
              ${
                openRooms.length === 0
                  ? '<div class="slmp-muted" style="text-align:center;padding:28px 8px">Chưa có phòng nào. Tạo phòng mới để đấu 4 người với model lính 3D &amp; kho súng Half-Life!</div>'
                  : openRooms
                      .map(
                        (r) => `<div class="slmp-room-item">
                          <div>
                            <div class="slmp-code">${r.roomCode}</div>
                            <div class="slmp-muted">${r.hostName} • ${r.mode.toUpperCase()} • ${r.playerCount}/4 • ${r.status}</div>
                          </div>
                          ${r.joinable ? `<button class="slmp-btn cyan slmp-join-item" data-code="${r.roomCode}" style="padding:7px 12px;font-size:11px">Vào</button>` : '<span class="slmp-muted">Đầy</span>'}
                        </div>`
                      )
                      .join('')
              }
            </div>
          </div>
        </div>
      </div>
    `;

    lobbyEl.querySelector('#slmp-close').onclick = () => closeLobby();
    lobbyEl.querySelector('#slmp-refresh').onclick = () => refreshOpenRooms();
    lobbyEl.querySelector('#slmp-mode-ffa').onclick = () => {
      selectedMode = 'ffa';
      renderLobby();
    };
    lobbyEl.querySelector('#slmp-mode-tdm').onclick = () => {
      selectedMode = 'tdm';
      renderLobby();
    };
    lobbyEl.querySelector('#slmp-pick-italy').onclick = () => {
      selectedMap = 'cs_italy';
      renderLobby();
    };
    lobbyEl.querySelector('#slmp-pick-berth').onclick = () => {
      selectedMap = 'berth4';
      renderLobby();
    };

    const getName = () => {
      const val = (lobbyEl.querySelector('#slmp-name')?.value || '').trim() || 'Breacher';
      try {
        localStorage.setItem(NAME_KEY, val);
      } catch {
        // ignore
      }
      return val;
    };

    lobbyEl.querySelector('#slmp-create').onclick = () => {
      lobbyError = '';
      socket.emit('sl:create_room', { playerName: getName(), mode: selectedMode, mapId: selectedMap }, (res) => {
        if (res && res.ok) {
          myPlayerId = res.playerId;
          currentRoom = res.room;
          renderLobby();
        } else {
          lobbyError = (res && res.error) || 'Không thể tạo phòng.';
          renderLobby();
        }
      });
    };

    const doJoin = (code) => {
      if (!code) return;
      lobbyError = '';
      socket.emit('sl:join_room', { roomCode: code, playerName: getName() }, (res) => {
        if (res && res.ok) {
          myPlayerId = res.playerId;
          currentRoom = res.room;
          renderLobby();
        } else {
          lobbyError = (res && res.error) || 'Không thể vào phòng.';
          renderLobby();
        }
      });
    };

    lobbyEl.querySelector('#slmp-join').onclick = () => {
      doJoin((lobbyEl.querySelector('#slmp-code')?.value || '').trim().toUpperCase());
    };
    lobbyEl.querySelectorAll('.slmp-join-item').forEach((btn) => {
      btn.onclick = () => doJoin(btn.getAttribute('data-code'));
    });
  }

  // ---------------------------------------------------------------------------
  // 10. Boot watcher
  // ---------------------------------------------------------------------------
  const waitBoot = setInterval(() => {
    if (window.__ready && window.__G && window.__G.scene && window.__G.player && window.__G.THREE) {
      clearInterval(waitBoot);
      G = window.__G;
      THREE = G.THREE;
      collectSpawnPoints();
      buildUI();
      ensureSoldierLoaded();

      if (new URLSearchParams(location.search).get('mp') === '1') {
        openLobby();
      }
    }
  }, 120);
})();
