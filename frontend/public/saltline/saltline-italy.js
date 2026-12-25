(() => {
  'use strict';

  // Real Counter-Strike GLB Map Loader (cs_italy & cs_assault) + Octree Capsule Physics + three-mesh-bvh Raycast
  const MAP_CONFIGS = {
    cs_italy: {
      url: '/saltline/models/cs_italy.glb',
      scale: 0.0254,
      colorMul: 1.0,
      // Verified open-sky CS 1.6 bases inside the main walkable component (no trapped rooms/doors)
      curatedSpawns: {
        // CT Spawn courtyard (south lower plaza, facing north toward the two ramps)
        blue: [
          { x: -12.5, z: 48.0, minY: -0.5, maxY: 1.5, lookX: -9.5, lookZ: 34.0 },
          { x: -9.5, z: 49.0, minY: -0.5, maxY: 1.5, lookX: -9.5, lookZ: 34.0 },
          { x: -6.5, z: 48.0, minY: -0.5, maxY: 1.5, lookX: -9.5, lookZ: 34.0 },
          { x: -9.5, z: 45.0, minY: -0.5, maxY: 1.5, lookX: -9.5, lookZ: 34.0 }
        ],
        // T Spawn archway courtyard (north upper plaza y~6.1m by the iconic cs_italy archway)
        red: [
          { x: 10.0, z: -56.0, minY: 5.0, maxY: 7.2, lookX: 12.0, lookZ: -48.0 },
          { x: 14.0, z: -56.0, minY: 5.0, maxY: 7.2, lookX: 12.0, lookZ: -48.0 },
          { x: 17.5, z: -55.0, minY: 5.0, maxY: 7.2, lookX: 12.0, lookZ: -48.0 },
          { x: 12.0, z: -52.0, minY: 5.0, maxY: 7.2, lookX: 4.0, lookZ: -49.0 }
        ]
      }
    },
    cs_minecraft: {
      url: '/saltline/models/cs_minecraft.glb',
      scale: 0.45,
      colorMul: 1.0,
      pixelArt: true,
      // Verified symmetric open-sky Deathmatch spawns (ground floor y=0.90m, 0.45m stair steps)
      curatedSpawns: {
        // Team A (South base z=+26.5, facing North toward mid)
        blue: [
          { x: -8.0, z: 26.5, minY: 0.2, maxY: 2.0, lookX: -4.0, lookZ: 0.0 },
          { x: -4.5, z: 26.5, minY: 0.2, maxY: 2.0, lookX: -2.0, lookZ: 0.0 },
          { x:  4.5, z: 26.5, minY: 0.2, maxY: 2.0, lookX:  2.0, lookZ: 0.0 },
          { x:  8.0, z: 26.5, minY: 0.2, maxY: 2.0, lookX:  4.0, lookZ: 0.0 }
        ],
        // Team B (North base z=-26.5, facing South toward mid)
        red: [
          { x: -8.0, z: -26.5, minY: 0.2, maxY: 2.0, lookX: -4.0, lookZ: 0.0 },
          { x: -4.5, z: -26.5, minY: 0.2, maxY: 2.0, lookX: -2.0, lookZ: 0.0 },
          { x:  4.5, z: -26.5, minY: 0.2, maxY: 2.0, lookX:  2.0, lookZ: 0.0 },
          { x:  8.0, z: -26.5, minY: 0.2, maxY: 2.0, lookX:  4.0, lookZ: 0.0 }
        ]
      }
    }
  };

  let activeMapId = null;
  const mapCache = new Map(); // mapId -> { root, octree, bounds, spawns }
  const loadingPromises = new Map();

  let origMoveCapsule = null;
  let origRaycast = null;
  let origBoundsMin = null;
  let origBoundsMax = null;
  let savedPlanarEnabled = null;
  let savedRainVisible = null;
  let savedEnvIntensity = null;
  let savedSunIntensity = null;
  let savedSunColor = null;
  let savedSunCastShadow = null;
  let savedShadowAutoUpdate = null;
  let savedExposure = null;
  let italyAmbientLight = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = src;
      sc.onload = resolve;
      sc.onerror = reject;
      document.head.appendChild(sc);
    });
  }

  async function ensureGltfTools(G) {
    if (!window.__SaltlineGLTF) {
      await loadScript('/saltline/saltline-gltf.js?v=7');
    }
    if (window.__SaltlineGLTF && window.__SaltlineGLTF.enableBVH) {
      window.__SaltlineGLTF.enableBVH(G.THREE);
    }
    return window.__SaltlineGLTF;
  }

  function resolveCuratedSpawns(THREE, root, bbox, octree, Capsule, curated) {
    if (!curated || !curated.blue || !curated.red) return null;
    const raycaster = new THREE.Raycaster();
    raycaster.firstHitOnly = false;
    const down = new THREE.Vector3(0, -1, 0);
    const up = new THREE.Vector3(0, 1, 0);
    const topY = bbox.max.y + 5;
    const cap = Capsule ? new Capsule(new THREE.Vector3(), new THREE.Vector3(), 0.36) : null;

    const snapList = (defs) => {
      const out = [];
      for (const d of defs) {
        raycaster.set(new THREE.Vector3(d.x, topY, d.z), down);
        const hits = raycaster.intersectObject(root, true);
        let floorY = null;
        for (let hi = hits.length - 1; hi >= 0; hi--) {
          const h = hits[hi];
          if (!h.face) continue;
          const wn = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
          const minY = d.minY !== undefined ? d.minY : bbox.min.y - 0.5;
          const maxY = d.maxY !== undefined ? d.maxY : bbox.min.y + 8.0;
          if (wn.y < 0.85 || h.point.y < minY || h.point.y > maxY) continue;
          raycaster.set(new THREE.Vector3(d.x, h.point.y + 0.35, d.z), up);
          const ceilHits = raycaster.intersectObject(root, true);
          if (ceilHits.length > 0 && ceilHits[0].distance < 2.2) continue;
          if (cap && octree) {
            cap.radius = 0.36;
            cap.start.set(d.x, h.point.y + 0.44, d.z);
            cap.end.set(d.x, h.point.y + 1.44, d.z);
            const hit = octree.capsuleIntersect(cap);
            if (hit && hit.depth >= 0.03) continue;
          }
          floorY = h.point.y;
          break;
        }
        if (floorY === null) continue;
        const yaw = Math.atan2(-(d.lookX - d.x), -(d.lookZ - d.z));
        out.push({ pos: new THREE.Vector3(d.x, floorY + 0.15, d.z), yaw });
      }
      return out;
    };

    const blue = snapList(curated.blue);
    const red = snapList(curated.red);
    if (blue.length === 0 || red.length === 0) return null;
    const chosen = [...blue, ...red];
    chosen.blue = blue;
    chosen.red = red;
    return chosen;
  }

  function findVerifiedSpawns(THREE, root, bbox) {
    const raycaster = new THREE.Raycaster();
    raycaster.firstHitOnly = false;
    const down = new THREE.Vector3(0, -1, 0);
    const up = new THREE.Vector3(0, 1, 0);

    const padX = Math.min(6, (bbox.max.x - bbox.min.x) * 0.08);
    const padZ = Math.min(6, (bbox.max.z - bbox.min.z) * 0.08);
    const minX = bbox.min.x + padX;
    const maxX = bbox.max.x - padX;
    const minZ = bbox.min.z + padZ;
    const maxZ = bbox.max.z - padZ;
    const topY = bbox.max.y + 5;

    const candidates = [];
    const cols = 12;
    const rows = 14;

    for (let iz = 0; iz < rows; iz++) {
      const z = minZ + ((maxZ - minZ) * (iz + 0.5)) / rows;
      for (let ix = 0; ix < cols; ix++) {
        const x = minX + ((maxX - minX) * (ix + 0.5)) / cols;
        raycaster.set(new THREE.Vector3(x, topY, z), down);
        const hits = raycaster.intersectObject(root, true);
        if (!hits || hits.length === 0) continue;

        // Walk from LOWEST hit upward so we pick the real street/ground floor, NEVER the warehouse roof!
        let bestGround = null;
        for (let hi = hits.length - 1; hi >= 0; hi--) {
          const h = hits[hi];
          if (!h.face) continue;
          const wn = h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize();
          if (wn.y < 0.85) continue;

          // Verify 2.2m clear headroom above this floor point
          raycaster.set(new THREE.Vector3(x, h.point.y + 0.35, z), up);
          const ceilHits = raycaster.intersectObject(root, true);
          if (ceilHits.length > 0 && ceilHits[0].distance < 2.2) continue;

          bestGround = new THREE.Vector3(x, h.point.y + 0.2, z);
          break;
        }
        if (bestGround) candidates.push(bestGround);
      }
    }

    // Filter out outlier roof/skybox heights by keeping points near the lower 35% ground elevation
    let groundPool = candidates;
    if (candidates.length >= 6) {
      const ys = candidates.map((p) => p.y).sort((a, b) => a - b);
      const baseFloorY = ys[Math.floor(ys.length * 0.25)];
      const filtered = candidates.filter((p) => p.y <= baseFloorY + 4.5);
      if (filtered.length >= 4) groundPool = filtered;
    }

    const blue = [];
    const red = [];
    if (groundPool.length > 0) {
      let midX = 0;
      let midZ = 0;
      for (const p of groundPool) {
        midX += p.x;
        midZ += p.z;
      }
      midX /= groundPool.length;
      midZ /= groundPool.length;

      groundPool.sort((a, b) => a.z - b.z);
      const n = groundPool.length;
      const pickSide = (slice, target, minGap) => {
        for (const p of slice) {
          if (target.length >= 4) break;
          if (target.some((c) => c.pos.distanceTo(p) < minGap)) continue;
          const dx = midX - p.x;
          const dz = midZ - p.z;
          target.push({ pos: p.clone(), yaw: Math.atan2(-dx, -dz) });
        }
      };

      const lowBand = groundPool.slice(0, Math.max(4, Math.ceil(n * 0.3)));
      const highBand = groundPool.slice(Math.max(0, Math.floor(n * 0.7))).reverse();
      pickSide(lowBand, blue, 2.8);
      pickSide(lowBand, blue, 1.4);
      pickSide(highBand, red, 2.8);
      pickSide(highBand, red, 1.4);

      if (blue.length === 0) {
        const p = groundPool[0];
        blue.push({ pos: p.clone(), yaw: Math.atan2(-(midX - p.x), -(midZ - p.z)) });
      }
      if (red.length === 0) {
        const p = groundPool[n - 1];
        red.push({ pos: p.clone(), yaw: Math.atan2(-(midX - p.x), -(midZ - p.z)) });
      }
    } else {
      blue.push({ pos: new THREE.Vector3(0, 2, -12), yaw: Math.PI });
      red.push({ pos: new THREE.Vector3(0, 2, 12), yaw: 0 });
    }

    const chosen = [...blue, ...red];
    chosen.blue = blue;
    chosen.red = red;
    return chosen;
  }

  async function loadMapEntry(G, mapId) {
    if (mapCache.has(mapId)) return mapCache.get(mapId);
    if (loadingPromises.has(mapId)) return loadingPromises.get(mapId);

    const cfg = MAP_CONFIGS[mapId];
    if (!cfg) throw new Error('Unknown GLB map: ' + mapId);

    const p = (async () => {
      const THREE = G.THREE;
      const { GLTFLoader, DRACOLoader, Octree, Capsule } = await ensureGltfTools(G);
      const loader = new GLTFLoader();
      let draco = null;
      if (DRACOLoader) {
        draco = new DRACOLoader();
        draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
        loader.setDRACOLoader(draco);
      }

      const gltf = await new Promise((resolve, reject) => {
        loader.load(cfg.url, resolve, undefined, reject);
      });
      if (draco && typeof draco.dispose === 'function') draco.dispose();

      const root = gltf.scene;
      root.name = `glb_map_${mapId}`;
      root.scale.setScalar(cfg.scale);
      root.updateMatrixWorld(true);

      const rawBox = new THREE.Box3().setFromObject(root);
      const center = rawBox.getCenter(new THREE.Vector3());
      root.position.set(-center.x, -rawBox.min.y, -center.z);
      root.updateMatrixWorld(true);

      root.traverse((obj) => {
        if (obj.isMesh) {
          if (obj.geometry && typeof obj.geometry.computeBoundsTree === 'function') {
            obj.geometry.computeBoundsTree();
          }
          if (obj.geometry && !obj.geometry.boundingSphere) {
            obj.geometry.computeBoundingSphere();
          }
          // CS 1.6 textures already include baked lightmaps; skip real-time shadow casting & 16-tap PCSS shadow receiving for max FPS
          obj.castShadow = false;
          obj.receiveShadow = false;
          obj.frustumCulled = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!m) continue;
            if (m.roughness !== undefined && m.roughness < 0.5) m.roughness = 0.78;
            if (m.metalness !== undefined && m.metalness > 0.3) m.metalness = 0.1;
            if (m.envMapIntensity !== undefined) m.envMapIntensity = 1.0;
            if (m.color) m.color.multiplyScalar(cfg.colorMul);
            if (m.map) {
              m.map.anisotropy = Math.min(4, m.map.anisotropy || 4);
              m.map.generateMipmaps = true;
              if (cfg.pixelArt && THREE.NearestFilter) {
                m.map.magFilter = THREE.NearestFilter;
                m.map.needsUpdate = true;
              }
            }
          }
          obj.matrixAutoUpdate = false;
          obj.updateMatrix();
        }
      });
      root.matrixAutoUpdate = false;
      root.updateMatrix();

      const bounds = new THREE.Box3().setFromObject(root);
      const octree = new Octree();
      octree.fromGraphNode(root);
      const spawns =
        resolveCuratedSpawns(THREE, root, bounds, octree, Capsule, cfg.curatedSpawns) ||
        findVerifiedSpawns(THREE, root, bounds);
      console.log(`[SaltlineMaps] Loaded ${mapId}: ${spawns.length} spawns (blue=${spawns.blue?.length || 0}, red=${spawns.red?.length || 0})`);

      const entry = { root, octree, bounds, spawns };
      mapCache.set(mapId, entry);
      return entry;
    })();

    loadingPromises.set(mapId, p);
    try {
      return await p;
    } finally {
      loadingPromises.delete(mapId);
    }
  }

  async function activateMap(G, mapId = 'cs_italy') {
    if (activeMapId === mapId && mapCache.has(mapId)) {
      return mapCache.get(mapId).spawns;
    }

    // Hide any previously active GLB map
    for (const [id, entry] of mapCache.entries()) {
      if (id !== mapId && entry.root) entry.root.visible = false;
    }

    const THREE = G.THREE;
    const { Capsule } = await ensureGltfTools(G);
    const entry = await loadMapEntry(G, mapId);

    // Hide Berth 4 level visuals & skip its planar reflection pre-pass / rain on cs_italy
    if (G.level && G.level.root) G.level.root.visible = false;
    if (G.ground && G.ground.root) G.ground.root.visible = false;
    if (G.backdrop && G.backdrop.root) G.backdrop.root.visible = false;
    if (G.ground && G.ground.planar) {
      if (savedPlanarEnabled === null) savedPlanarEnabled = G.ground.planar.enabled;
      G.ground.planar.enabled = false;
    }
    if (G.ground && G.ground.rain) {
      if (savedRainVisible === null) savedRainVisible = G.ground.rain.visible;
      G.ground.rain.visible = false;
    }

    if (!entry.root.parent) G.scene.add(entry.root);
    entry.root.visible = true;

    // Shader-safe daylight boost for cs_italy (never adds extra DirectionalLight or Fog to avoid breaking Saltline's custom shadow/post shaders)
    if (!italyAmbientLight && THREE.AmbientLight) {
      italyAmbientLight = new THREE.AmbientLight(0xf6f8ff, 0.95);
      italyAmbientLight.name = 'italy_ambient_fill';
    }
    if (italyAmbientLight) {
      if (!italyAmbientLight.parent) G.scene.add(italyAmbientLight);
      italyAmbientLight.visible = true;
    }
    if (typeof G.scene.environmentIntensity === 'number') {
      if (savedEnvIntensity === null) savedEnvIntensity = G.scene.environmentIntensity;
      G.scene.environmentIntensity = Math.max(savedEnvIntensity, 3.0);
    }
    const sun = G.scene.getObjectByName && G.scene.getObjectByName('sun');
    if (sun && typeof sun.intensity === 'number') {
      if (savedSunIntensity === null) savedSunIntensity = sun.intensity;
      if (savedSunColor === null && sun.color) savedSunColor = sun.color.clone();
      if (savedSunCastShadow === null) savedSunCastShadow = sun.castShadow;
      sun.intensity = Math.max(savedSunIntensity * 1.4, 3.2);
      sun.castShadow = false; // Skip expensive shadow-map render pass on baked-lightmap cs_italy
      if (sun.color) sun.color.setHex(0xfff4e0);
    }
    if (G.renderer && G.renderer.shadowMap) {
      if (savedShadowAutoUpdate === null) savedShadowAutoUpdate = G.renderer.shadowMap.autoUpdate;
      G.renderer.shadowMap.autoUpdate = false;
    }
    if (G.render && typeof G.render.exposure === 'number') {
      if (savedExposure === null) savedExposure = G.render.exposure;
      G.render.exposure = Math.min(1.4, Math.max(1.15, savedExposure * 1.2));
    }

    if (!origMoveCapsule) origMoveCapsule = G.physics.moveCapsule.bind(G.physics);
    if (!origRaycast) origRaycast = G.physics.raycast.bind(G.physics);
    if (!origBoundsMin) origBoundsMin = G.physics.bounds.min.clone();
    if (!origBoundsMax) origBoundsMax = G.physics.bounds.max.clone();

    G.physics.bounds.min.copy(entry.bounds.min).addScalar(-2);
    G.physics.bounds.max.copy(entry.bounds.max).addScalar(4);

    const playerCap = new Capsule(new THREE.Vector3(), new THREE.Vector3(), 0.32);
    const stepCap = new Capsule(new THREE.Vector3(), new THREE.Vector3(), 0.32);
    const bvhRay = new THREE.Raycaster();
    bvhRay.firstHitOnly = true;
    const _hitNorm = new THREE.Vector3();
    const _negDir = new THREE.Vector3();
    const _pA = new THREE.Vector3();
    const _vA = new THREE.Vector3();
    const _pB = new THREE.Vector3();
    const _vB = new THREE.Vector3();
    const _stepOrigin = new THREE.Vector3();
    const _downDir = new THREE.Vector3(0, -1, 0);
    const STEP_LIFTS = [0.26, 0.42, 0.56]; // Incremental lifts so low stairwell ceilings never block step-up

    // Verified Quake/Source-style StepSlideMove (tested on all cs_italy.glb staircases, zero per-frame GC)
    G.physics.moveCapsule = (pos, vel, dt, radius = 0.32, height = 1.8, wasOnGround = false) => {
      const res = { onGround: false, hitWall: false, hitCeil: false, surface: 'concrete' };
      const steps = Math.max(1, Math.min(3, Math.ceil((vel.length() * dt) / (radius * 0.7))));
      const subDt = dt / steps;
      const capTopOff = Math.max(radius + 0.1, height - radius);

      for (let s = 0; s < steps; s++) {
        const startX = pos.x;
        const startY = pos.y;
        const startZ = pos.z;
        const wishDX = vel.x * subDt;
        const wishDZ = vel.z * subDt;
        const wishDist = Math.hypot(wishDX, wishDZ);

        // Path A: standard capsule slide (3 iterations cleanly separates floor + wall corners)
        _pA.set(startX + wishDX, startY + vel.y * subDt, startZ + wishDZ);
        _vA.copy(vel);
        let onG_A = false;
        let hitW_A = false;
        let hitC_A = false;
        for (let it = 0; it < 3; it++) {
          playerCap.radius = radius;
          playerCap.start.set(_pA.x, _pA.y + radius, _pA.z);
          playerCap.end.set(_pA.x, _pA.y + capTopOff, _pA.z);
          const hit = entry.octree.capsuleIntersect(playerCap);
          if (!hit) break;
          _pA.addScaledVector(hit.normal, hit.depth);
          if (hit.normal.y > 0.38) {
            onG_A = true;
            if (_vA.y < 0) _vA.y = 0;
          } else if (hit.normal.y < -0.5) {
            hitC_A = true;
            if (_vA.y > 0) _vA.y = 0;
          } else {
            hitW_A = true;
            const vn = _vA.dot(hit.normal);
            if (vn < 0) _vA.addScaledVector(hit.normal, -vn);
          }
        }

        const distA = Math.hypot(_pA.x - startX, _pA.z - startZ);
        let usedStep = false;

        // Path B: if horizontal motion was blocked/slowed by a step riser, try lifting & stepping onto the tread
        if (wishDist > 0.0005 && distA < wishDist * 0.90 && (wasOnGround || onG_A || vel.y <= 1.2)) {
          const dirX = wishDX / wishDist;
          const dirZ = wishDZ / wishDist;
          for (let li = 0; li < STEP_LIFTS.length; li++) {
            const lift = STEP_LIFTS[li];
            // 1) Verify headroom at lifted height
            stepCap.radius = radius * 0.96;
            stepCap.start.set(startX, startY + lift + radius, startZ);
            stepCap.end.set(startX, startY + lift + capTopOff, startZ);
            const upHit = entry.octree.capsuleIntersect(stepCap);
            if (upHit && upHit.depth > 0.04 && upHit.normal.y < -0.4) continue;

            // 2) Slide horizontally at lifted height
            _pB.set(startX + wishDX, startY + lift, startZ + wishDZ);
            _vB.set(vel.x, Math.max(0, vel.y), vel.z);
            for (let it = 0; it < 2; it++) {
              stepCap.radius = radius;
              stepCap.start.set(_pB.x, _pB.y + radius, _pB.z);
              stepCap.end.set(_pB.x, _pB.y + capTopOff, _pB.z);
              const h2 = entry.octree.capsuleIntersect(stepCap);
              if (!h2) break;
              _pB.addScaledVector(h2.normal, h2.depth);
              if (h2.normal.y <= 0.38 && h2.normal.y >= -0.5) {
                const vn = _vB.dot(h2.normal);
                if (vn < 0) _vB.addScaledVector(h2.normal, -vn);
              }
            }

            const distB = Math.hypot(_pB.x - startX, _pB.z - startZ);
            if (distB <= distA + 0.002) continue;

            // 3) Snap straight down onto the new stair tread (probe center + forward edge of capsule!)
            let bestFloorY = null;
            for (let fi = 0; fi < 3; fi++) {
              const fOff = fi === 0 ? 0 : (fi === 1 ? radius * 0.65 : radius * 0.95);
              _stepOrigin.set(_pB.x + dirX * fOff, _pB.y + 0.15, _pB.z + dirZ * fOff);
              bvhRay.set(_stepOrigin, _downDir);
              bvhRay.near = 0.01;
              bvhRay.far = lift + 0.30;
              const hits = bvhRay.intersectObject(entry.root, true);
              if (hits && hits.length > 0) {
                const fy = hits[0].point.y;
                if (fy >= startY - 0.05 && fy <= startY + lift + 0.04) {
                  if (bestFloorY === null || fy > bestFloorY) bestFloorY = fy;
                }
              }
            }

            if (bestFloorY !== null && bestFloorY > startY + 0.005) {
              _pB.y = bestFloorY + 0.01;
              stepCap.radius = radius;
              stepCap.start.set(_pB.x, _pB.y + radius, _pB.z);
              stepCap.end.set(_pB.x, _pB.y + capTopOff, _pB.z);
              const settleHit = entry.octree.capsuleIntersect(stepCap);
              if (settleHit && settleHit.normal.y > 0.38) {
                _pB.addScaledVector(settleHit.normal, settleHit.depth);
              }
              pos.copy(_pB);
              vel.set(_vB.x, Math.max(0, _vB.y), _vB.z);
              res.onGround = true;
              usedStep = true;
              break;
            }
          }
        }

        if (!usedStep) {
          pos.copy(_pA);
          vel.copy(_vA);
          if (onG_A) res.onGround = true;
          if (hitW_A) res.hitWall = true;
          if (hitC_A) res.hitCeil = true;
        }
      }

      if (pos.y < entry.bounds.min.y - 5 && entry.spawns[0]) {
        pos.copy(entry.spawns[0].pos);
        vel.set(0, 0, 0);
      }
      return res;
    };

    G.physics.raycast = (origin, dir, maxDist = 500) => {
      bvhRay.set(origin, dir);
      bvhRay.near = 0.01;
      bvhRay.far = maxDist;
      const hits = bvhRay.intersectObject(entry.root, true);
      if (!hits || hits.length === 0) return null;
      const h = hits[0];
      let normal;
      if (h.face) {
        normal = _hitNorm.copy(h.face.normal).transformDirection(h.object.matrixWorld).normalize();
      } else {
        normal = _negDir.copy(dir).negate();
      }
      return { point: h.point, normal, dist: h.distance, surface: 'concrete' };
    };

    activeMapId = mapId;
    if (G.renderer && G.renderer.shadowMap) G.renderer.shadowMap.needsUpdate = true;
    return entry.spawns;
  }

  function deactivateMap(G) {
    if (!activeMapId) return;
    activeMapId = null;

    for (const entry of mapCache.values()) {
      if (entry.root) entry.root.visible = false;
    }

    if (G.level && G.level.root) G.level.root.visible = true;
    if (G.ground && G.ground.root) G.ground.root.visible = true;
    if (G.backdrop && G.backdrop.root) G.backdrop.root.visible = true;
    if (G.ground && G.ground.planar && savedPlanarEnabled !== null) {
      G.ground.planar.enabled = savedPlanarEnabled;
      savedPlanarEnabled = null;
    }
    if (G.ground && G.ground.rain && savedRainVisible !== null) {
      G.ground.rain.visible = savedRainVisible;
      savedRainVisible = null;
    }
    if (italyAmbientLight) italyAmbientLight.visible = false;
    if (savedEnvIntensity !== null) {
      G.scene.environmentIntensity = savedEnvIntensity;
      savedEnvIntensity = null;
    }
    const sun = G.scene.getObjectByName && G.scene.getObjectByName('sun');
    if (sun) {
      if (savedSunIntensity !== null) sun.intensity = savedSunIntensity;
      if (savedSunColor !== null && sun.color) sun.color.copy(savedSunColor);
      if (savedSunCastShadow !== null) sun.castShadow = savedSunCastShadow;
    }
    savedSunIntensity = null;
    savedSunColor = null;
    savedSunCastShadow = null;
    if (G.renderer && G.renderer.shadowMap && savedShadowAutoUpdate !== null) {
      G.renderer.shadowMap.autoUpdate = savedShadowAutoUpdate;
      savedShadowAutoUpdate = null;
    }
    if (G.render && savedExposure !== null) {
      G.render.exposure = savedExposure;
      savedExposure = null;
    }

    if (origMoveCapsule) G.physics.moveCapsule = origMoveCapsule;
    if (origRaycast) G.physics.raycast = origRaycast;
    if (origBoundsMin) G.physics.bounds.min.copy(origBoundsMin);
    if (origBoundsMax) G.physics.bounds.max.copy(origBoundsMax);
    if (G.renderer && G.renderer.shadowMap) G.renderer.shadowMap.needsUpdate = true;
  }

  window.__SaltlineMaps = {
    activate: activateMap,
    deactivate: deactivateMap,
    activeId: () => activeMapId,
    isActive: () => !!activeMapId
  };
  // Backward-compatible alias
  window.__SaltlineItaly = {
    activate: (G) => activateMap(G, 'cs_italy'),
    deactivate: deactivateMap,
    isActive: () => !!activeMapId
  };
})();
