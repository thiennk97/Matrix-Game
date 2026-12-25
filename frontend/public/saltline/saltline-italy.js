(() => {
  'use strict';

  // Real Counter-Strike GLB Map Loader (cs_italy & cs_assault) + Octree Capsule Physics + three-mesh-bvh Raycast
  const MAP_CONFIGS = {
    cs_italy: {
      url: '/saltline/models/cs_italy.glb',
      scale: 0.0254,
      colorMul: 0.68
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
      const { GLTFLoader, DRACOLoader, Octree } = await ensureGltfTools(G);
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
          // CS 1.6 textures already include baked lighting; skip real-time shadow casting on static map meshes
          obj.castShadow = false;
          obj.receiveShadow = true;
          obj.frustumCulled = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!m) continue;
            if (m.roughness !== undefined && m.roughness < 0.5) m.roughness = 0.78;
            if (m.metalness !== undefined && m.metalness > 0.3) m.metalness = 0.1;
            if (m.envMapIntensity !== undefined) m.envMapIntensity = 0.25;
            if (m.color) m.color.multiplyScalar(cfg.colorMul);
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
      const spawns = findVerifiedSpawns(THREE, root, bounds);
      console.log(`[SaltlineMaps] Loaded ${mapId}: ${spawns.length} spawns`);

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

    if (!origMoveCapsule) origMoveCapsule = G.physics.moveCapsule.bind(G.physics);
    if (!origRaycast) origRaycast = G.physics.raycast.bind(G.physics);
    if (!origBoundsMin) origBoundsMin = G.physics.bounds.min.clone();
    if (!origBoundsMax) origBoundsMax = G.physics.bounds.max.clone();

    G.physics.bounds.min.copy(entry.bounds.min).addScalar(-2);
    G.physics.bounds.max.copy(entry.bounds.max).addScalar(4);

    const playerCap = new Capsule(new THREE.Vector3(), new THREE.Vector3(), 0.32);
    const bvhRay = new THREE.Raycaster();
    bvhRay.firstHitOnly = true;
    const _hitNorm = new THREE.Vector3();
    const _negDir = new THREE.Vector3();

    G.physics.moveCapsule = (pos, vel, dt, radius = 0.32, height = 1.8) => {
      const res = { onGround: false, hitWall: false, hitCeil: false, surface: 'concrete' };
      const steps = Math.max(1, Math.min(2, Math.ceil((vel.length() * dt) / (radius * 0.85))));
      const subDt = dt / steps;

      for (let s = 0; s < steps; s++) {
        pos.x += vel.x * subDt;
        pos.y += vel.y * subDt;
        pos.z += vel.z * subDt;

        playerCap.radius = radius;
        playerCap.start.set(pos.x, pos.y + radius, pos.z);
        playerCap.end.set(pos.x, pos.y + Math.max(radius + 0.1, height - radius), pos.z);

        const hit = entry.octree.capsuleIntersect(playerCap);
        if (hit) {
          pos.addScaledVector(hit.normal, hit.depth);
          if (hit.normal.y > 0.38) {
            res.onGround = true;
            if (vel.y < 0) vel.y = 0;
          } else if (hit.normal.y < -0.5) {
            res.hitCeil = true;
            if (vel.y > 0) vel.y = 0;
          } else {
            res.hitWall = true;
            const vn = vel.dot(hit.normal);
            if (vn < 0) vel.addScaledVector(hit.normal, -vn);
          }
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
      bvhRay.near = 0.08;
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
