/**
 * 3D Volumetric & Shader VFX adapted from Eteru-ThreeJS-VFX (Apache-2.0)
 * https://github.com/SunneV/Eteru-ThreeJS-VFX
 *
 * Performance-tuned for 60 FPS WebGL 2 gameplay (including Retina/mobile):
 * - Pre-allocated mesh & material pools (0 allocations & 0 shader compiles mid-match)
 * - Explicit GPU shader warmup at renderer startup
 * - Lightweight 8-step 2-fetch 3D raymarching + 2D crater noise
 */
import * as THREE from 'three'

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)))
  return t * t * (3 - 2 * t)
}

// ============================================================================
// 1. Volumetric Raymarched Mushroom Cloud Plume (WebGL 2 / GLSL3, 8 steps)
// ============================================================================

const PLUME_VERT = /* glsl */ `
  out vec3 vEye;
  out vec3 vBack;
  void main() {
    vEye = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vBack = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const PLUME_FRAG = /* glsl */ `
  precision mediump float;
  precision mediump sampler3D;

  uniform mediump sampler3D uCloud;
  uniform vec3 uShadow;
  uniform vec3 uMid;
  uniform vec3 uHigh;
  uniform vec2 uDrift;
  uniform float uTime;
  uniform float uPhase;
  uniform float uSeed;
  uniform float uEnv;
  uniform float uDensity;
  uniform float uRim;
  uniform float uTurbulence;
  uniform float uFrequency;

  in vec3 vEye;
  in vec3 vBack;
  out vec4 fragColor;

  vec4 field(vec3 p) {
    return texture(uCloud, p * (1.0 / 32.0));
  }

  vec4 sampleCloud(vec3 p, vec3 sun) {
    float h = p.y * 0.5 + 0.5;
    float edge = max(abs(p.y), max(abs(p.x), abs(p.z)));
    p.xz -= uDrift * h * h;
    vec3 advect = vec3(0.39, -2.86, 0.33) * uTime;
    vec3 q = p * uFrequency + advect + uSeed;

    // 2x 3D texture fetches per step (curl + billow) for 4x higher GPU throughput
    vec4 curl = field(q * 0.64) - 0.5;
    vec3 folded = q + curl.xyz * (1.68 * uTurbulence);
    vec4 billow = field(folded);
    vec3 v = p + curl.xyz * (0.32 * uTurbulence);

    // Rising nuclear stem + rolling toroidal mushroom cap
    float rXZ = length(v.xz);
    float column = 0.25 + 0.21 * h + 0.05 * sin(q.y * 2.7) - rXZ;
    float cap = 0.62 - length(vec3(v.x, (v.y - 0.29) * 1.08, v.z));
    float fold = 0.36 - length(vec2(rXZ - 0.37, v.y - 0.16 - 0.19 * curl.r));
    cap = max(cap, fold);
    float stem = min(column, 0.39 - v.y);
    float d = max(stem, cap);
    if (d < -0.34) return vec4(0.0);

    float turbulence = (billow.r - 0.5) * 0.52 + (billow.g - 0.5) * 0.32 + curl.w * 0.34;
    d += turbulence * (0.61 + 0.44 * uTurbulence);
    float weight = smoothstep(-0.07, 0.15, d) * (1.0 - smoothstep(0.83, 0.995, edge));
    if (weight < 0.004) return vec4(0.0);

    float sunlight = clamp(0.45 + 0.72 * dot(v, sun) + 0.45 * (billow.r - 0.5) - d * 0.68, 0.0, 1.0);
    float air = 1.0 - smoothstep(-0.03, 0.22, d);
    float scatter = clamp(0.72 * sunlight + 0.42 * (billow.a - 0.43) + 0.38 * curl.g, 0.0, 1.0);
    float rim = (0.1 + 0.9 * scatter) * air * uRim;

    vec3 shadow = mix(uShadow, vec3(0.016, 0.022, 0.035), 0.33);
    vec3 soot = mix(shadow * 0.55, uMid, 0.02 + 0.18 * scatter);
    vec3 color = soot * (0.22 + 0.84 * scatter) + uHigh * (rim * 0.32 + scatter * scatter * 0.38);

    // Incandescent fireball core cooling into smoke
    float fire = h + 0.42 * turbulence + 0.29 * rXZ + 0.14 * billow.b;
    float heat = (1.0 - smoothstep(0.25, 0.68, fire)) * (1.0 - smoothstep(0.37, 0.88, uPhase));
    float heat2 = heat * heat;
    color += uMid * (1.6 * heat2 + 0.2 * heat) + uHigh * (0.55 * heat2 * heat2 * heat);
    color += uMid * 0.32 * rim * (1.0 - h);

    return vec4(color, weight);
  }

  void main() {
    vec3 ray = normalize(vBack - vEye);
    vec3 inv = 1.0 / (ray + vec3(0.000001));
    vec3 nearFace = min((-1.0 - vEye) * inv, (1.0 - vEye) * inv);
    float start = max(0.0, max(nearFace.x, max(nearFace.y, nearFace.z)));
    float finish = length(vBack - vEye);
    if (finish <= start) discard;

    float stride = (finish - start) / 8.0;
    float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = start + stride * (0.28 + 0.44 * jitter);
    float extinction = stride * 6.8 * uDensity * uEnv;
    vec3 sun = normalize(vec3(-0.69, 0.84, 0.38));

    vec4 volume = vec4(0.0);
    for (int i = 0; i < 8; i++, t += stride) {
      vec4 cloud = sampleCloud(vEye + ray * t, sun);
      if (cloud.a <= 0.0) continue;
      float absorb = 1.0 - exp(-cloud.a * extinction);
      volume += (1.0 - volume.a) * absorb * vec4(cloud.rgb, 1.0);
      if (volume.a > 0.97) break;
    }

    if (volume.a < 0.005) discard;
    fragColor = vec4(volume.rgb / volume.a, volume.a);
  }
`

// ============================================================================
// 2. Scorched Crater & Cooling Lava Cracks Decal (2D noise, 7 cracks)
// ============================================================================

const CRATER_VERT = /* glsl */ `
  varying vec2 vLocal;
  void main() {
    vLocal = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const CRATER_FRAG = /* glsl */ `
  precision mediump float;

  uniform float uLife;
  uniform float uDuration;
  uniform float uReach;
  uniform float uDepth;
  uniform float uPattern;
  uniform vec3 uDeep;
  uniform vec3 uBody;
  uniform vec3 uGlow;

  varying vec2 vLocal;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float jagged(float x, float id) {
    float i = floor(x);
    float f = x - i;
    return mix(hash21(vec2(i, id)), hash21(vec2(i + 1.0, id)), f) - 0.5;
  }

  vec2 cracks(vec2 p, float r, float a) {
    vec2 best = vec2(9.0, 1.0);
    for (int i = 0; i < 7; i++) {
      float n = float(i) + uPattern;
      float to = 6.2832 * (float(i) + 0.65 * hash21(vec2(n, 1.7))) / 7.0;
      float far = uReach * (0.45 + 0.55 * hash21(vec2(n, 5.2)));
      float turn = mod(a - to + 3.1416, 6.2832) - 3.1416;
      float bend = 0.32 * jagged(r * 1.6, n) + 0.1 * jagged(r * 4.5, n + 7.0);
      float off = turn * r - bend * min(1.0, r);
      float fork = uReach * (0.24 + 0.28 * hash21(vec2(n, 8.4)));
      float side = hash21(vec2(n, 3.9)) > 0.5 ? 1.0 : -1.0;
      float split = off - side * (r - fork) * (0.45 + 0.35 * jagged(r * 2.2, n + 3.0));
      float width = 1.0 - r / far;
      if (width > 0.0 && abs(turn) < 1.5) {
        if (abs(off) < best.x) best = vec2(abs(off), width);
        if (r > fork && abs(split) < best.x) best = vec2(abs(split), width * 0.7);
      }
    }
    return best;
  }

  void main() {
    vec2 p = vLocal;
    float r = length(p);
    if (r > uReach) discard;

    float a = atan(p.y, p.x);
    float s = uLife * uDuration;
    float grown = uReach * (1.0 - exp(-s * 13.0));
    float broad = noise2(p * 1.1 + uPattern);
    float grain = noise2(p * 4.2 + uPattern + 5.0);

    vec2 c = cracks(p + 0.18 * (vec2(broad, grain) - 0.5), r, a);
    float shown = smoothstep(grown, grown * 0.86, r);
    float wide = (0.016 + 0.062 * c.y * c.y) * uDepth;
    float line = smoothstep(wide + 0.014, wide - 0.006, c.x) * shown;
    float near = exp(-c.x * 8.5) * c.y * shown;

    float age = s * 0.45;
    float cool = exp(-age * (1.5 - 0.9 * c.y));
    float beat = 0.84 + 0.16 * sin(s * 5.0 + broad * 15.0);
    float heat = line * cool * (0.5 + 0.85 * c.y) * beat + near * 0.45 * cool * (0.5 + 0.8 * grain);

    float scar = smoothstep(0.98, 0.12, r / uReach + 0.75 * (broad - 0.5) + 0.3 * (grain - 0.5)) * shown;
    float veil = scar * uDepth * (0.36 + 0.38 * grain);
    float cut = line * 0.86;
    vec3 base = vec3(0.012, 0.014, 0.02);
    vec3 hot = mix(mix(uDeep, uBody, smoothstep(0.02, 0.35, heat)), uGlow, smoothstep(0.45, 1.05, heat)) * (0.85 + 1.55 * heat);
    float lit = clamp(heat * 1.5, 0.0, 1.0);
    float cover = max(veil, cut);
    float edge = smoothstep(1.0, 0.84, r / uReach);
    float fadeOut = 1.0 - smoothstep(0.72, 1.0, uLife);

    float alpha = max(cover, lit) * edge * fadeOut;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(mix(base, hot, lit), alpha);
  }
`

// ============================================================================
// 3. Hexagonal Energy Dome Shield (from hexBarrier SHELL_LIGHT)
// ============================================================================

const HEX_SHIELD_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNorm;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNorm = normalize(normalMatrix * normal);
    vView = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`

const HEX_SHIELD_FRAG = /* glsl */ `
  precision mediump float;

  uniform float uTime;
  uniform float uHex;
  uniform vec3 uShadow;
  uniform vec3 uMid;
  uniform vec3 uHigh;

  varying vec2 vUv;
  varying vec3 vNorm;
  varying vec3 vView;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float hexDist(vec2 p) {
    p = abs(p);
    return max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x);
  }

  vec3 hexCell(vec2 uv) {
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(uv, r) - h;
    vec2 b = mod(uv - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    float d = 0.5 - hexDist(gv);
    vec2 id = uv - gv;
    return vec3(d, id);
  }

  vec3 rampPalette(float t, vec3 a, vec3 b, vec3 c) {
    return t < 0.5 ? mix(a, b, t * 2.0) : mix(b, c, (t - 0.5) * 2.0);
  }

  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vNorm), normalize(vView))), 1.85);
    vec3 hc = hexCell(vUv * vec2(uHex * 2.0, uHex));
    float hexLine = 1.0 - smoothstep(0.015, 0.055, hc.x);
    float innerBevel = exp(-pow((hc.x - 0.07) * 28.0, 2.0)) * 0.35;
    float facetSeed = hash21(hc.yz + 1.37);
    float shimmer = pow(0.5 + 0.5 * sin(uTime * 4.5 + facetSeed * 18.0 + fres * 4.0), 3.0) * 0.34;
    float pulse = 0.85 + 0.15 * sin(uTime * 6.5);

    float lattice = hexLine * 0.9 + innerBevel * 0.3;
    float alpha = clamp((0.06 + 0.34 * fres + lattice * 0.62 + shimmer * 0.22) * pulse, 0.0, 0.88);
    vec3 col = rampPalette(clamp(fres * 0.45 + lattice * 0.5 + shimmer * 0.3, 0.0, 1.0), uShadow, uMid, uHigh);
    col += vec3(0.95, 0.98, 1.0) * (hexLine * 0.25 + fres * 0.2);

    gl_FragColor = vec4(col, alpha);
  }
`

export function createHexShieldMaterial(isBlue: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: HEX_SHIELD_VERT,
    fragmentShader: HEX_SHIELD_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uHex: { value: 7.0 },
      uShadow: { value: new THREE.Color(isBlue ? 0x0369a1 : 0x991b1b) },
      uMid: { value: new THREE.Color(isBlue ? 0x38bdf8 : 0xf97316) },
      uHigh: { value: new THREE.Color(isBlue ? 0xe0f2fe : 0xfef08a) }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  })
}

// ============================================================================
// Zero-Allocation Pre-Compiled VFX Pool Manager
// ============================================================================

interface PlumeSlot {
  mesh: THREE.Mesh
  mat: THREE.ShaderMaterial
  active: boolean
  elapsed: number
  duration: number
  radius: number
  height: number
  speed: number
}

interface CraterSlot {
  mesh: THREE.Mesh
  mat: THREE.ShaderMaterial
  active: boolean
  elapsed: number
  duration: number
}

const PLUME_POOL_SIZE = 4
const CRATER_POOL_SIZE = 6

export class TankEteruVfx {
  private group: THREE.Group
  private cloudTex: THREE.Data3DTexture
  private boxGeo: THREE.BoxGeometry
  private planeGeo: THREE.PlaneGeometry
  private plumePool: PlumeSlot[] = []
  private craterPool: CraterSlot[] = []
  private plumeCursor = 0
  private craterCursor = 0
  private seedCounter = 1

  constructor(parent: THREE.Group) {
    this.group = parent

    // Single shared 128 KiB periodic 3D noise volume
    const bytes = new Uint8Array(32 * 32 * 32 * 4)
    let seed = 0x5ca17829
    for (let i = 0; i < bytes.length; i++) {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      bytes[i] = seed >>> 24
    }
    this.cloudTex = new THREE.Data3DTexture(bytes, 32, 32, 32)
    this.cloudTex.format = THREE.RGBAFormat
    this.cloudTex.minFilter = THREE.LinearFilter
    this.cloudTex.magFilter = THREE.LinearFilter
    this.cloudTex.wrapS = THREE.RepeatWrapping
    this.cloudTex.wrapT = THREE.RepeatWrapping
    this.cloudTex.wrapR = THREE.RepeatWrapping
    this.cloudTex.unpackAlignment = 1
    this.cloudTex.needsUpdate = true

    this.boxGeo = new THREE.BoxGeometry(2, 2, 2)
    this.planeGeo = new THREE.PlaneGeometry(2, 2)

    // Pre-allocate plume pool so shaders compile once during warmup (zero mid-match stutter)
    for (let i = 0; i < PLUME_POOL_SIZE; i++) {
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: PLUME_VERT,
        fragmentShader: PLUME_FRAG,
        uniforms: {
          uCloud: { value: this.cloudTex },
          uShadow: { value: new THREE.Color(0x1c120d) },
          uMid: { value: new THREE.Color(0xff4d00) },
          uHigh: { value: new THREE.Color(0xfff5b8) },
          uDrift: { value: new THREE.Vector2(0, 0) },
          uTime: { value: 0 },
          uPhase: { value: 0 },
          uSeed: { value: 1.0 },
          uEnv: { value: 0 },
          uDensity: { value: 1.35 },
          uRim: { value: 1.15 },
          uTurbulence: { value: 1.05 },
          uFrequency: { value: 3.1 }
        },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending
      })
      const mesh = new THREE.Mesh(this.boxGeo, mat)
      mesh.visible = false
      mesh.renderOrder = 6
      mesh.frustumCulled = false
      this.group.add(mesh)
      this.plumePool.push({
        mesh,
        mat,
        active: false,
        elapsed: 0,
        duration: 2.0,
        radius: 32,
        height: 44,
        speed: 1.4
      })
    }

    // Pre-allocate crater pool
    for (let i = 0; i < CRATER_POOL_SIZE; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: CRATER_VERT,
        fragmentShader: CRATER_FRAG,
        uniforms: {
          uLife: { value: 0 },
          uDuration: { value: 4.0 },
          uReach: { value: 0.96 },
          uDepth: { value: 1.1 },
          uPattern: { value: 1.0 },
          uDeep: { value: new THREE.Color(0x7c1d0a) },
          uBody: { value: new THREE.Color(0xff5a1f) },
          uGlow: { value: new THREE.Color(0xfef08a) }
        },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2
      })
      const mesh = new THREE.Mesh(this.planeGeo, mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.visible = false
      mesh.renderOrder = 1
      this.group.add(mesh)
      this.craterPool.push({
        mesh,
        mat,
        active: false,
        elapsed: 0,
        duration: 4.0
      })
    }
  }

  /**
   * Pre-compiles WebGL 2 shader programs on startup so the first bomb never stutters.
   */
  public warmup(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const p0 = this.plumePool[0]
    const c0 = this.craterPool[0]
    if (p0) {
      p0.mesh.visible = true
      p0.mesh.scale.setScalar(0.001)
    }
    if (c0) {
      c0.mesh.visible = true
      c0.mesh.scale.setScalar(0.001)
    }
    renderer.compile(scene, camera)
    if (p0) p0.mesh.visible = false
    if (c0) c0.mesh.visible = false
  }

  /**
   * Spawns a volumetric 3D raymarched mushroom cloud explosion from the pre-compiled pool.
   */
  public spawnMushroomPlume(worldX: number, worldZ: number, isNuclear: boolean) {
    const slot = this.plumePool[this.plumeCursor]!
    this.plumeCursor = (this.plumeCursor + 1) % PLUME_POOL_SIZE

    slot.active = true
    slot.elapsed = 0
    slot.duration = isNuclear ? 2.2 : 1.35
    slot.radius = isNuclear ? 34 : 18
    slot.height = isNuclear ? 46 : 24
    slot.speed = isNuclear ? 1.4 : 1.75

    const u = slot.mat.uniforms
    ;(u.uMid!.value as THREE.Color).setHex(isNuclear ? 0xff4d00 : 0xf97316)
    ;(u.uDrift!.value as THREE.Vector2).set((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25)
    u.uSeed!.value = ((this.seedCounter++ * 17) % 997) * 0.137 + 1.0
    u.uDensity!.value = isNuclear ? 1.45 : 1.15
    u.uRim!.value = isNuclear ? 1.25 : 0.95
    u.uTurbulence!.value = isNuclear ? 1.1 : 0.9
    u.uFrequency!.value = isNuclear ? 3.2 : 2.9
    u.uTime!.value = 0
    u.uPhase!.value = 0
    u.uEnv!.value = 0

    slot.mesh.position.set(worldX, 6, worldZ)
    slot.mesh.scale.set(slot.radius * 0.27, slot.height * 0.14, slot.radius * 0.27)
    slot.mesh.visible = true
  }

  /**
   * Spawns a glowing scorched crater with branching cooling lava cracks from the pre-compiled pool.
   */
  public spawnImpactCrater(worldX: number, worldZ: number, isNuclear: boolean) {
    const slot = this.craterPool[this.craterCursor]!
    this.craterCursor = (this.craterCursor + 1) % CRATER_POOL_SIZE

    slot.active = true
    slot.elapsed = 0
    slot.duration = isNuclear ? 4.8 : 2.8

    const scale = isNuclear ? 38 : 19
    const u = slot.mat.uniforms
    u.uLife!.value = 0
    u.uDuration!.value = slot.duration
    u.uDepth!.value = isNuclear ? 1.25 : 0.95
    u.uPattern!.value = (this.seedCounter++ * 7.13) % 100

    slot.mesh.position.set(worldX, 0.28, worldZ)
    slot.mesh.scale.set(scale, scale, 1)
    slot.mesh.visible = true
  }

  public update(dtSeconds: number) {
    for (let i = 0; i < PLUME_POOL_SIZE; i++) {
      const p = this.plumePool[i]!
      if (!p.active) continue
      p.elapsed += dtSeconds
      if (p.elapsed >= p.duration) {
        p.active = false
        p.mesh.visible = false
        continue
      }
      const phase = p.elapsed / p.duration
      const env = smoothstep(0, 0.07, phase) * (1 - smoothstep(0.8, 1.0, phase))
      const age = 1 - Math.pow(1 - phase, p.speed)
      const spread = 0.27 + 0.73 * smoothstep(0, 0.61, age)
      const lift = smoothstep(0, 0.77, age)
      const radius = p.radius * spread
      const halfH = p.height * (0.14 + 0.36 * lift)
      const detach = smoothstep(0.45, 1.0, age)

      p.mesh.scale.set(radius, halfH, radius)
      p.mesh.position.y = halfH + detach * p.height * 0.22
      p.mat.uniforms.uTime!.value = p.elapsed * p.speed
      p.mat.uniforms.uPhase!.value = age
      p.mat.uniforms.uEnv!.value = env * (1 - 0.8 * detach)
    }

    for (let i = 0; i < CRATER_POOL_SIZE; i++) {
      const c = this.craterPool[i]!
      if (!c.active) continue
      c.elapsed += dtSeconds
      if (c.elapsed >= c.duration) {
        c.active = false
        c.mesh.visible = false
        continue
      }
      c.mat.uniforms.uLife!.value = c.elapsed / c.duration
    }
  }

  public dispose() {
    for (const p of this.plumePool) {
      this.group.remove(p.mesh)
      p.mat.dispose()
    }
    this.plumePool.length = 0
    for (const c of this.craterPool) {
      this.group.remove(c.mesh)
      c.mat.dispose()
    }
    this.craterPool.length = 0
    this.cloudTex.dispose()
    this.boxGeo.dispose()
    this.planeGeo.dispose()
  }
}
