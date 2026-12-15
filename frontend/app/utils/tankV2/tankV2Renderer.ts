import * as THREE from 'three'
import {
  TILE_BRICK,
  TILE_STEEL,
  TILE_WATER,
  TILE_TREES,
  TILE_BASE_BLUE,
  TILE_BASE_RED,
  TILE_FORT_BLUE,
  TILE_FORT_RED,
  MAP_SIZE
} from '~/utils/tank/tankMaps'
import {
  createBrickTextures,
  createSteelTextures,
  createGroundTextures,
  createWaterNormalTexture,
  createGrassTexture,
  createHazardTexture
} from '~/utils/tank/tankTextures'
import type { TankV2Entity, BulletV2Entity, DropV2Entity } from '~/types/tankV2'

export const TILE_SIZE = 16
export const WORLD_SIZE = MAP_SIZE * TILE_SIZE // 416
const HALF_WORLD = WORLD_SIZE / 2

export type CameraModeV2 = 'fps' | 'tps'
export type WeaponSlotV2 = 'cannon' | 'rocket'

interface TankMeshEntry {
  group: THREE.Group
  hullGroup: THREE.Group
  turretGroup: THREE.Group
  barrelMesh: THREE.Mesh
  shieldMesh: THREE.Mesh
  labelSprite: THREE.Sprite
  labelCanvas: HTMLCanvasElement
  labelCtx: CanvasRenderingContext2D
  labelTex: THREE.CanvasTexture
  lastLabelKey: string
  recoil: number
  team: 'blue' | 'red'
  visX: number
  visY: number
  visHullAngle: number
  visTurretAngle: number
}

interface Particle {
  mesh: THREE.Mesh
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
  gravity: number
  spin: number
  startScale: number
  fadeOut: boolean
}

interface TracerBeam {
  mesh: THREE.Mesh
  mat: THREE.MeshBasicMaterial
  life: number
  maxLife: number
}

interface Shockwave {
  mesh: THREE.Mesh
  mat: THREE.MeshBasicMaterial
  life: number
  maxLife: number
  maxScale: number
}

interface FlashLight {
  light: THREE.PointLight
  life: number
  maxLife: number
  baseIntensity: number
}

function worldTo3D(x: number, y: number): [number, number] {
  return [x - HALF_WORLD, y - HALF_WORLD]
}

function lerpAngle(current: number, target: number, t: number): number {
  let diff = target - current
  while (diff > Math.PI) diff -= Math.PI * 2
  while (diff < -Math.PI) diff += Math.PI * 2
  return current + diff * t
}

export class TankV2Renderer {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private mapGroup: THREE.Group
  private tileMeshes = new Map<string, THREE.Object3D>()
  private tileTypes = new Map<string, number>()

  private tankMeshes = new Map<string, TankMeshEntry>()
  private bulletMeshes = new Map<number, THREE.Group>()
  private dropMeshes = new Map<number, THREE.Group>()
  private eagleMeshes: { blue: THREE.Group | null; red: THREE.Group | null } = { blue: null, red: null }

  private particles: Particle[] = []
  private tracers: TracerBeam[] = []
  private shockwaves: Shockwave[] = []
  private flashes: FlashLight[] = []

  // Saltline-style FPS Weapon Viewmodel Rig
  private fpRig: THREE.Group
  private cannonModel: THREE.Group
  private rocketModel: THREE.Group
  private fpMuzzleFlash: THREE.Mesh
  private fpMuzzleLight: THREE.PointLight
  private fpRecoilZ = 0
  private fpRecoilPitch = 0
  private fpMuzzleTimer = 0
  private adsBlend = 0
  private swayX = 0
  private swayY = 0
  private walkBobPhase = 0
  private screenShake = 0

  // Camera state
  public cameraMode: CameraModeV2 = 'fps'
  private currentFov = 78
  private waterTex: THREE.CanvasTexture
  private smokeTimer = 0

  // Shared geometries & materials
  private brickGeo: THREE.BoxGeometry
  private steelGeo: THREE.BoxGeometry
  private fortGeo: THREE.BoxGeometry
  private waterGeo: THREE.PlaneGeometry
  private treeGeo: THREE.DodecahedronGeometry
  private particleGeo: THREE.BoxGeometry
  private smokeGeo: THREE.SphereGeometry
  private shockGeo: THREE.SphereGeometry

  private brickMat: THREE.MeshStandardMaterial
  private steelMat: THREE.MeshStandardMaterial
  private fortBlueMat: THREE.MeshStandardMaterial
  private fortRedMat: THREE.MeshStandardMaterial
  private waterMat: THREE.MeshStandardMaterial
  private treeMat: THREE.MeshStandardMaterial

  private lastFrameTime = performance.now()
  private disposed = false

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.18

    // Saltline-inspired atmospheric dawn-industrial palette
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x1b2838)
    this.scene.fog = new THREE.FogExp2(0x1b2838, 0.0026)

    this.camera = new THREE.PerspectiveCamera(78, 16 / 9, 0.2, 950)
    this.scene.add(this.camera)

    const brickTex = createBrickTextures()
    const steelTex = createSteelTextures()
    const groundTex = createGroundTextures()
    const grassTex = createGrassTexture()
    const hazardTex = createHazardTexture()
    this.waterTex = createWaterNormalTexture()

    this.brickGeo = new THREE.BoxGeometry(TILE_SIZE, 13.5, TILE_SIZE)
    this.steelGeo = new THREE.BoxGeometry(TILE_SIZE, 15, TILE_SIZE)
    this.fortGeo = new THREE.BoxGeometry(TILE_SIZE, 13, TILE_SIZE)
    this.waterGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE)
    this.treeGeo = new THREE.DodecahedronGeometry(8.2, 0)
    this.particleGeo = new THREE.BoxGeometry(1.4, 1.4, 1.4)
    this.smokeGeo = new THREE.SphereGeometry(1.5, 6, 6)
    this.shockGeo = new THREE.SphereGeometry(1, 16, 12)

    this.brickMat = new THREE.MeshStandardMaterial({
      map: brickTex.map,
      normalMap: brickTex.normalMap,
      roughness: 0.85,
      metalness: 0.08
    })
    this.steelMat = new THREE.MeshStandardMaterial({
      map: steelTex.map,
      normalMap: steelTex.normalMap,
      roughness: 0.32,
      metalness: 0.82
    })
    this.fortBlueMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.2,
      roughness: 0.4,
      metalness: 0.6
    })
    this.fortRedMat = new THREE.MeshStandardMaterial({
      map: hazardTex,
      color: 0xfb7185,
      emissive: 0xe11d48,
      emissiveIntensity: 0.2,
      roughness: 0.4,
      metalness: 0.6
    })
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      normalMap: this.waterTex,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.85
    })
    this.treeMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      color: 0x2e7d32,
      roughness: 0.9,
      transparent: true,
      opacity: 0.84
    })

    this.mapGroup = new THREE.Group()
    this.scene.add(this.mapGroup)

    this.setupLighting()
    this.setupArena(groundTex)

    // Build FPS Weapon Viewmodel Rig
    this.fpRig = new THREE.Group()
    this.cannonModel = this.buildCannonViewmodel()
    this.rocketModel = this.buildRocketViewmodel()
    this.rocketModel.visible = false

    this.fpMuzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 })
    )
    this.fpMuzzleFlash.position.set(0, 0.02, -2.9)
    this.fpMuzzleFlash.visible = false

    this.fpMuzzleLight = new THREE.PointLight(0xffb74d, 0, 48)
    this.fpMuzzleLight.position.set(0, 0.2, -2.5)

    this.fpRig.add(this.cannonModel, this.rocketModel, this.fpMuzzleFlash, this.fpMuzzleLight)
    this.camera.add(this.fpRig)
  }

  private buildCannonViewmodel(): THREE.Group {
    const g = new THREE.Group()
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.78 })
    const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.85 })
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })

    // Receiver
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 1.5), bodyMat)
    receiver.position.set(0, -0.05, -1.1)

    // Twin magnetic rails
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 1.8), railMat)
    topRail.position.set(0, 0.1, -1.75)
    const botRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 1.65), railMat)
    botRail.position.set(0, -0.14, -1.68)

    // Glowing cyan energy core strips
    const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 1.55), glowMat)
    stripL.position.set(-0.1, 0, -1.7)
    const stripR = stripL.clone()
    stripR.position.x = 0.1

    // Optic sight frame on top (lines up with center during ADS!)
    const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.35), bodyMat)
    sightBase.position.set(0, 0.16, -0.95)
    const sightRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.012, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    )
    sightRing.position.set(0, 0.23, -0.95)

    // Muzzle brake
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.28), bodyMat)
    muzzle.position.set(0, -0.01, -2.65)

    g.add(receiver, topRail, botRail, stripL, stripR, sightBase, sightRing, muzzle)
    return g
  }

  private buildRocketViewmodel(): THREE.Group {
    const g = new THREE.Group()
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 })
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.35, metalness: 0.45 })
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 })

    // Heavy launcher tube
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 2.3, 12), tubeMat)
    tube.rotation.x = Math.PI / 2
    tube.position.set(0, 0, -1.35)

    const collarFront = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.25, 12), accentMat)
    collarFront.rotation.x = Math.PI / 2
    collarFront.position.set(0, 0, -2.35)

    const collarMid = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.22, 12), accentMat)
    collarMid.rotation.x = Math.PI / 2
    collarMid.position.set(0, 0, -1.1)

    // Side targeting pod
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.65), tubeMat)
    pod.position.set(-0.28, 0.12, -1.3)
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), lensMat)
    lens.position.set(-0.28, 0.12, -1.63)

    g.add(tube, collarFront, collarMid, pod, lens)
    return g
  }

  private setupLighting() {
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x292524, 0.85)
    this.scene.add(hemi)

    // Warm golden-hour directional sun (Saltline rim-lighting vibe)
    const sun = new THREE.DirectionalLight(0xffd29d, 1.85)
    sun.position.set(170, 230, 110)
    sun.castShadow = true
    sun.shadow.mapSize.width = 2048
    sun.shadow.mapSize.height = 2048
    sun.shadow.camera.near = 40
    sun.shadow.camera.far = 750
    const d = WORLD_SIZE * 0.65
    sun.shadow.camera.left = -d
    sun.shadow.camera.right = d
    sun.shadow.camera.top = d
    sun.shadow.camera.bottom = -d
    sun.shadow.bias = -0.0004
    this.scene.add(sun)

    // Cool fill rim light from opposite angle
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.45)
    rim.position.set(-150, 90, -140)
    this.scene.add(rim)
  }

  private setupArena(groundTex: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }) {
    groundTex.map.repeat.set(16, 16)
    groundTex.normalMap.repeat.set(16, 16)
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SIZE + 8, WORLD_SIZE + 8),
      new THREE.MeshStandardMaterial({
        map: groundTex.map,
        normalMap: groundTex.normalMap,
        color: 0x94a3b8,
        roughness: 0.88,
        metalness: 0.08
      })
    )
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    this.scene.add(ground)

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.35 })
    const wallH = 24
    const wallThick = 10
    const north = new THREE.Mesh(new THREE.BoxGeometry(WORLD_SIZE + wallThick * 2, wallH, wallThick), wallMat)
    north.position.set(0, wallH / 2, -HALF_WORLD - wallThick / 2)
    const south = north.clone()
    south.position.z = HALF_WORLD + wallThick / 2

    const west = new THREE.Mesh(new THREE.BoxGeometry(wallThick, wallH, WORLD_SIZE), wallMat)
    west.position.set(-HALF_WORLD - wallThick / 2, wallH / 2, 0)
    const east = west.clone()
    east.position.x = HALF_WORLD + wallThick / 2

    this.scene.add(north, south, west, east)
  }

  public setFullMap(map: number[][]) {
    for (const obj of this.tileMeshes.values()) this.mapGroup.remove(obj)
    this.tileMeshes.clear()
    this.tileTypes.clear()

    if (this.eagleMeshes.blue) {
      this.mapGroup.remove(this.eagleMeshes.blue)
      this.eagleMeshes.blue = null
    }
    if (this.eagleMeshes.red) {
      this.mapGroup.remove(this.eagleMeshes.red)
      this.eagleMeshes.red = null
    }

    for (let r = 0; r < MAP_SIZE; r++) {
      for (let c = 0; c < MAP_SIZE; c++) {
        this.setTile(r, c, map[r]?.[c] ?? 0)
      }
    }

    this.eagleMeshes.blue = this.createEagleMonument('blue')
    this.eagleMeshes.blue.position.set(13 * TILE_SIZE - HALF_WORLD, 0, 25 * TILE_SIZE - HALF_WORLD)
    this.mapGroup.add(this.eagleMeshes.blue)

    this.eagleMeshes.red = this.createEagleMonument('red')
    this.eagleMeshes.red.position.set(13 * TILE_SIZE - HALF_WORLD, 0, 1 * TILE_SIZE - HALF_WORLD)
    this.mapGroup.add(this.eagleMeshes.red)
  }

  public applyMapPatch(changes: [number, number, number][]) {
    for (const [r, c, val] of changes) {
      this.setTile(r, c, val)
    }
  }

  private setTile(r: number, c: number, tileType: number) {
    const key = `${r},${c}`
    if (this.tileTypes.get(key) === tileType) return

    const existing = this.tileMeshes.get(key)
    if (existing) {
      this.mapGroup.remove(existing)
      this.tileMeshes.delete(key)
    }

    this.tileTypes.set(key, tileType)
    if (tileType === 0 || tileType === TILE_BASE_BLUE || tileType === TILE_BASE_RED) return

    const wx = c * TILE_SIZE + TILE_SIZE / 2 - HALF_WORLD
    const wz = r * TILE_SIZE + TILE_SIZE / 2 - HALF_WORLD
    let obj: THREE.Object3D | null = null

    if (tileType === TILE_BRICK) {
      const m = new THREE.Mesh(this.brickGeo, this.brickMat)
      m.position.set(wx, 6.75, wz)
      m.castShadow = true
      m.receiveShadow = true
      obj = m
    } else if (tileType === TILE_STEEL) {
      const m = new THREE.Mesh(this.steelGeo, this.steelMat)
      m.position.set(wx, 7.5, wz)
      m.castShadow = true
      m.receiveShadow = true
      obj = m
    } else if (tileType === TILE_FORT_BLUE || tileType === TILE_FORT_RED) {
      const m = new THREE.Mesh(this.fortGeo, tileType === TILE_FORT_BLUE ? this.fortBlueMat : this.fortRedMat)
      m.position.set(wx, 6.5, wz)
      m.castShadow = true
      m.receiveShadow = true
      obj = m
    } else if (tileType === TILE_WATER) {
      const m = new THREE.Mesh(this.waterGeo, this.waterMat)
      m.rotation.x = -Math.PI / 2
      m.position.set(wx, 0.25, wz)
      obj = m
    } else if (tileType === TILE_TREES) {
      const g = new THREE.Group()
      const b1 = new THREE.Mesh(this.treeGeo, this.treeMat)
      b1.position.set(0, 7.2, 0)
      b1.scale.set(1.05, 1.2, 1.05)
      const b2 = new THREE.Mesh(this.treeGeo, this.treeMat)
      b2.position.set(2.5, 12, -2)
      b2.scale.set(0.68, 0.72, 0.68)
      g.add(b1, b2)
      g.position.set(wx, 0, wz)
      obj = g
    }

    if (obj) {
      this.mapGroup.add(obj)
      this.tileMeshes.set(key, obj)
    }
  }

  private createEagleMonument(team: 'blue' | 'red'): THREE.Group {
    const group = new THREE.Group()
    const color = team === 'blue' ? 0x38bdf8 : 0xf43f5e
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(10, 12, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 })
    )
    pedestal.position.y = 2
    pedestal.castShadow = true

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(6.5, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: color,
        emissiveIntensity: 0.75,
        roughness: 0.2,
        metalness: 0.8
      })
    )
    core.position.y = 12

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 3.2, 34, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    )
    beacon.position.y = 22

    group.add(pedestal, core, beacon)
    return group
  }

  private createTankMesh(tank: TankV2Entity): TankMeshEntry {
    const group = new THREE.Group()
    const hullGroup = new THREE.Group()
    const turretGroup = new THREE.Group()

    const primary = tank.team === 'blue' ? 0x1d4ed8 : 0xb91c1c
    const accent = tank.team === 'blue' ? 0x38bdf8 : 0xfb7185
    const darkMetal = 0x0f172a

    const hullMat = new THREE.MeshStandardMaterial({ color: primary, roughness: 0.4, metalness: 0.5 })
    const accentMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.6
    })
    const trackMat = new THREE.MeshStandardMaterial({ color: darkMetal, roughness: 0.85, metalness: 0.25 })

    const hull = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.8, 11.4), hullMat)
    hull.position.y = 2.9
    hull.castShadow = true
    hull.receiveShadow = true

    const visor = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.2, 1.8), accentMat)
    visor.position.set(0, 4.4, -4.4)

    const leftTrack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 3.0, 12.2), trackMat)
    leftTrack.position.set(-4.8, 1.5, 0)
    leftTrack.castShadow = true
    const rightTrack = leftTrack.clone()
    rightTrack.position.x = 4.8

    hullGroup.add(hull, visor, leftTrack, rightTrack)
    group.add(hullGroup)

    turretGroup.position.y = 5.1
    const turretBody = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.0, 7.6), hullMat)
    turretBody.position.y = 1.5
    turretBody.castShadow = true

    const turretStripe = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.8, 3.2), accentMat)
    turretStripe.position.set(0, 2.2, -1.8)

    const barrelMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.64, 9.8, 10),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.85 })
    )
    barrelMesh.rotation.x = Math.PI / 2
    barrelMesh.position.set(0, 1.7, -6.0)
    barrelMesh.castShadow = true

    turretGroup.add(turretBody, turretStripe, barrelMesh)
    group.add(turretGroup)

    const shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, 14, 14),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.22, wireframe: true })
    )
    shieldMesh.position.y = 5.0
    shieldMesh.visible = false
    group.add(shieldMesh)

    const labelCanvas = document.createElement('canvas')
    labelCanvas.width = 256
    labelCanvas.height = 72
    const labelCtx = labelCanvas.getContext('2d')!
    const labelTex = new THREE.CanvasTexture(labelCanvas)
    const labelSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false })
    )
    labelSprite.scale.set(17, 4.8, 1)
    labelSprite.position.y = 14
    group.add(labelSprite)

    this.scene.add(group)

    const entry: TankMeshEntry = {
      group,
      hullGroup,
      turretGroup,
      barrelMesh,
      shieldMesh,
      labelSprite,
      labelCanvas,
      labelCtx,
      labelTex,
      lastLabelKey: '',
      recoil: 0,
      team: tank.team,
      visX: tank.x,
      visY: tank.y,
      visHullAngle: tank.hullAngle,
      visTurretAngle: tank.turretAngle
    }
    this.updateTankLabel(entry, tank)
    return entry
  }

  private updateTankLabel(entry: TankMeshEntry, tank: TankV2Entity) {
    const key = `${tank.name}|${tank.hp}|${tank.maxHp}|${tank.team}`
    if (entry.lastLabelKey === key) return
    entry.lastLabelKey = key

    const ctx = entry.labelCtx
    const w = entry.labelCanvas.width
    const h = entry.labelCanvas.height
    ctx.clearRect(0, 0, w, h)

    ctx.font = 'bold 24px Inter, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'
    ctx.fillRect(24, 6, w - 48, 34)
    ctx.fillStyle = tank.team === 'blue' ? '#7dd3fc' : '#fda4af'
    ctx.fillText(tank.name.slice(0, 12), w / 2, 31)

    const ratio = Math.max(0, Math.min(1, tank.hp / (tank.maxHp || 100)))
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)'
    ctx.fillRect(36, 46, w - 72, 14)
    ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444'
    ctx.fillRect(38, 48, (w - 76) * ratio, 10)

    entry.labelTex.needsUpdate = true
  }

  private createRocketMesh(): THREE.Group {
    const g = new THREE.Group()
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.05, 6.8, 8),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.9 })
    )
    body.rotation.x = Math.PI / 2
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 2.5, 8),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    )
    tip.rotation.x = -Math.PI / 2
    tip.position.z = -4.6
    const glow = new THREE.PointLight(0xff7b00, 3.2, 35)
    glow.position.z = 3.2
    g.add(body, tip, glow)
    this.scene.add(g)
    return g
  }

  private createDropMesh(): THREE.Group {
    const g = new THREE.Group()
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 6.2, 6.2),
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 0.65,
        roughness: 0.3,
        metalness: 0.45
      })
    )
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(5.2, 6.8, 16),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = -3
    g.add(crate, ring)
    this.scene.add(g)
    return g
  }

  public addMouseSway(dx: number, dy: number) {
    this.swayX = Math.max(-0.14, Math.min(0.14, this.swayX - dx * 0.00055))
    this.swayY = Math.max(-0.1, Math.min(0.1, this.swayY + dy * 0.00045))
  }

  public triggerWeaponKick(isRocket = false) {
    this.fpRecoilZ = Math.min(0.75, this.fpRecoilZ + (isRocket ? 0.55 : 0.28))
    this.fpRecoilPitch = Math.min(0.28, this.fpRecoilPitch + (isRocket ? 0.16 : 0.07))
    this.fpMuzzleTimer = isRocket ? 0.1 : 0.06
    this.screenShake = Math.max(this.screenShake, isRocket ? 0.5 : 0.18)
  }

  public triggerTankRecoil(ownerId: string, isMissile = false) {
    const entry = this.tankMeshes.get(ownerId)
    if (entry) entry.recoil = isMissile ? 2.8 : 1.8
  }

  public spawnTracer(x1: number, y1: number, x2: number, y2: number, team: 'blue' | 'red') {
    const [wx1, wz1] = worldTo3D(x1, y1)
    const [wx2, wz2] = worldTo3D(x2, y2)
    const p1 = new THREE.Vector3(wx1, 7.6, wz1)
    const p2 = new THREE.Vector3(wx2, 7.4, wz2)
    const dir = new THREE.Vector3().subVectors(p2, p1)
    const len = dir.length()
    if (len < 1) return

    const geo = new THREE.CylinderGeometry(0.22, 0.22, len, 6)
    geo.rotateX(Math.PI / 2)
    const mat = new THREE.MeshBasicMaterial({
      color: team === 'blue' ? 0x7dd3fc : 0xfda4af,
      transparent: true,
      opacity: 0.95
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.copy(p1).addScaledVector(dir, 0.5)
    mesh.lookAt(p2)
    this.scene.add(mesh)
    this.tracers.push({ mesh, mat, life: 0, maxLife: 0.13 })
  }

  public triggerExplosion(x: number, y: number, kind: 'brick' | 'steel' | 'hit' | 'big' | 'missile') {
    const [wx, wz] = worldTo3D(x, y)
    const isHeavy = kind === 'big' || kind === 'missile'
    const count = isHeavy ? 28 : kind === 'brick' ? 14 : 8
    const color =
      kind === 'brick'
        ? 0xc2410c
        : kind === 'steel'
          ? 0xfef08a
          : kind === 'hit'
            ? 0x38bdf8
            : 0xf97316

    const mat = new THREE.MeshBasicMaterial({ color })
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat)
      const startScale = isHeavy ? 1.1 + Math.random() * 1.4 : 0.55 + Math.random() * 0.75
      m.scale.setScalar(startScale)
      m.position.set(wx, 5.5 + Math.random() * 3.5, wz)
      this.scene.add(m)
      const angle = Math.random() * Math.PI * 2
      const spd = (isHeavy ? 34 : 18) * (0.35 + Math.random())
      this.particles.push({
        mesh: m,
        vx: Math.cos(angle) * spd,
        vy: 12 + Math.random() * (isHeavy ? 30 : 14),
        vz: Math.sin(angle) * spd,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.35,
        gravity: 64,
        spin: (Math.random() - 0.5) * 12,
        startScale,
        fadeOut: false
      })
    }

    if (isHeavy) {
      // Expanding shockwave sphere
      const sMat = new THREE.MeshBasicMaterial({
        color: kind === 'missile' ? 0xf97316 : 0xfef08a,
        transparent: true,
        opacity: 0.65,
        wireframe: false
      })
      const shock = new THREE.Mesh(this.shockGeo, sMat)
      shock.position.set(wx, 6, wz)
      this.scene.add(shock)
      this.shockwaves.push({
        mesh: shock,
        mat: sMat,
        life: 0,
        maxLife: 0.32,
        maxScale: kind === 'missile' ? 28 : 20
      })

      const light = new THREE.PointLight(0xff7b00, 9, 95)
      light.position.set(wx, 11, wz)
      this.scene.add(light)
      this.flashes.push({ light, life: 0, maxLife: 0.3, baseIntensity: 9 })
    }
  }

  public addScreenShake(amount: number) {
    this.screenShake = Math.min(1.2, this.screenShake + amount)
  }

  public renderFrame(params: {
    tanks: TankV2Entity[]
    bullets: BulletV2Entity[]
    drops: DropV2Entity[]
    myPlayerId: string | null
    predictedSelfPos: { x: number; y: number } | null
    localYaw: number
    localPitch: number
    moveSpeedRatio: number
    isSprinting: boolean
    isAds: boolean
    activeWeapon: WeaponSlotV2
    blueEagleAlive: boolean
    redEagleAlive: boolean
  }) {
    if (this.disposed) return

    const now = performance.now()
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000))
    this.lastFrameTime = now

    this.waterTex.offset.x += dt * 0.08
    this.waterTex.offset.y += dt * 0.05
    if (this.eagleMeshes.blue) {
      this.eagleMeshes.blue.visible = params.blueEagleAlive
      if (this.eagleMeshes.blue.children[1]) this.eagleMeshes.blue.children[1].rotation.y += dt * 1.6
    }
    if (this.eagleMeshes.red) {
      this.eagleMeshes.red.visible = params.redEagleAlive
      if (this.eagleMeshes.red.children[1]) this.eagleMeshes.red.children[1].rotation.y += dt * 1.6
    }

    // Sync tanks
    const activeTankIds = new Set<string>()
    let selfTank: TankV2Entity | null = null
    let selfEntry: TankMeshEntry | null = null

    for (const tank of params.tanks) {
      activeTankIds.add(tank.id)
      let entry = this.tankMeshes.get(tank.id)
      if (!entry) {
        entry = this.createTankMesh(tank)
        this.tankMeshes.set(tank.id, entry)
      }

      const isSelf = tank.id === params.myPlayerId
      if (isSelf) {
        selfTank = tank
        selfEntry = entry
      }

      if (isSelf && params.predictedSelfPos) {
        entry.visX = params.predictedSelfPos.x
        entry.visY = params.predictedSelfPos.y
      } else {
        entry.visX += (tank.x - entry.visX) * 0.3
        entry.visY += (tank.y - entry.visY) * 0.3
      }
      entry.visHullAngle = lerpAngle(entry.visHullAngle, tank.hullAngle, 0.3)
      const targetTurret = isSelf ? params.localYaw : tank.turretAngle
      entry.visTurretAngle = lerpAngle(entry.visTurretAngle, targetTurret, isSelf ? 0.85 : 0.32)

      const [wx, wz] = worldTo3D(entry.visX, entry.visY)
      entry.group.position.set(wx, 0, wz)
      entry.hullGroup.rotation.y = -entry.visHullAngle
      entry.turretGroup.rotation.y = -entry.visTurretAngle

      if (entry.recoil > 0) entry.recoil = Math.max(0, entry.recoil - dt * 10)
      entry.barrelMesh.position.z = -6.0 + entry.recoil

      entry.shieldMesh.visible = tank.alive && tank.shield
      if (tank.shield) entry.shieldMesh.rotation.y += dt * 2.2

      this.updateTankLabel(entry, tank)
      entry.group.visible = tank.alive && !(isSelf && this.cameraMode === 'fps')
      entry.labelSprite.visible = !isSelf && tank.alive
    }

    for (const [id, entry] of this.tankMeshes.entries()) {
      if (!activeTankIds.has(id)) {
        this.scene.remove(entry.group)
        entry.labelTex.dispose()
        this.tankMeshes.delete(id)
      }
    }

    // Sync rockets & emit smoke trails
    this.smokeTimer += dt
    const emitSmoke = this.smokeTimer >= 0.025
    if (emitSmoke) this.smokeTimer = 0

    const activeBullets = new Set<number>()
    for (const b of params.bullets) {
      activeBullets.add(b.id)
      let mesh = this.bulletMeshes.get(b.id)
      if (!mesh) {
        mesh = this.createRocketMesh()
        this.bulletMeshes.set(b.id, mesh)
      }
      const [wx, wz] = worldTo3D(b.x, b.y)
      mesh.position.set(wx, 7.6, wz)
      mesh.rotation.y = -b.angle

      if (emitSmoke) {
        const sMat = new THREE.MeshBasicMaterial({
          color: Math.random() < 0.35 ? 0xfb923c : 0x94a3b8,
          transparent: true,
          opacity: 0.65
        })
        const sm = new THREE.Mesh(this.smokeGeo, sMat)
        sm.position.set(wx, 7.6, wz)
        this.scene.add(sm)
        this.particles.push({
          mesh: sm,
          vx: (Math.random() - 0.5) * 4,
          vy: 4 + Math.random() * 4,
          vz: (Math.random() - 0.5) * 4,
          life: 0,
          maxLife: 0.35,
          gravity: -4,
          spin: 2,
          startScale: 0.85,
          fadeOut: true
        })
      }
    }
    for (const [id, mesh] of this.bulletMeshes.entries()) {
      if (!activeBullets.has(id)) {
        this.scene.remove(mesh)
        this.bulletMeshes.delete(id)
      }
    }

    // Sync drops
    const activeDrops = new Set<number>()
    const tSec = now * 0.001
    for (const d of params.drops) {
      activeDrops.add(d.id)
      let mesh = this.dropMeshes.get(d.id)
      if (!mesh) {
        mesh = this.createDropMesh()
        this.dropMeshes.set(d.id, mesh)
      }
      const [wx, wz] = worldTo3D(d.x, d.y)
      mesh.position.set(wx, 5.2 + Math.sin(tSec * 3.8 + d.id) * 1.4, wz)
      mesh.rotation.y = tSec * 2.0
    }
    for (const [id, mesh] of this.dropMeshes.entries()) {
      if (!activeDrops.has(id)) {
        this.scene.remove(mesh)
        this.dropMeshes.delete(id)
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!
      p.life += dt
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh)
        this.particles.splice(i, 1)
        continue
      }
      p.vy -= p.gravity * dt
      p.mesh.position.x += p.vx * dt
      p.mesh.position.y = Math.max(0.4, p.mesh.position.y + p.vy * dt)
      p.mesh.position.z += p.vz * dt
      p.mesh.rotation.x += p.spin * dt
      p.mesh.rotation.y += p.spin * dt
      const k = 1 - p.life / p.maxLife
      if (p.fadeOut) {
        p.mesh.scale.setScalar(p.startScale * (1 + (1 - k) * 1.5))
        ;(p.mesh.material as THREE.MeshBasicMaterial).opacity = k * 0.6
      } else {
        p.mesh.scale.setScalar(Math.max(0.05, p.startScale * k))
      }
    }

    // Update tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i]!
      tr.life += dt
      if (tr.life >= tr.maxLife) {
        this.scene.remove(tr.mesh)
        tr.mesh.geometry.dispose()
        tr.mat.dispose()
        this.tracers.splice(i, 1)
      } else {
        tr.mat.opacity = 1 - tr.life / tr.maxLife
      }
    }

    // Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i]!
      sw.life += dt
      if (sw.life >= sw.maxLife) {
        this.scene.remove(sw.mesh)
        sw.mat.dispose()
        this.shockwaves.splice(i, 1)
      } else {
        const p = sw.life / sw.maxLife
        sw.mesh.scale.setScalar(1 + p * sw.maxScale)
        sw.mat.opacity = (1 - p) * 0.55
      }
    }

    // Update flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!
      f.life += dt
      if (f.life >= f.maxLife) {
        this.scene.remove(f.light)
        this.flashes.splice(i, 1)
      } else {
        f.light.intensity = f.baseIntensity * (1 - f.life / f.maxLife)
      }
    }

    // Smooth ADS & Sprint FOV
    const adsTarget = params.isAds && this.cameraMode === 'fps' ? 1 : 0
    this.adsBlend += (adsTarget - this.adsBlend) * Math.min(1, dt * 14)

    const baseFov = params.isSprinting && params.moveSpeedRatio > 0.2 ? 85 : 78
    const targetFov = baseFov * (1 - this.adsBlend) + 38 * this.adsBlend
    if (Math.abs(this.currentFov - targetFov) > 0.08) {
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 14)
      this.camera.fov = this.currentFov
      this.camera.updateProjectionMatrix()
    }

    // Weapon viewmodel sway, bob, ADS alignment & recoil
    this.swayX += (0 - this.swayX) * Math.min(1, dt * 10)
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 10)
    this.fpRecoilZ = Math.max(0, this.fpRecoilZ - dt * 3.8)
    this.fpRecoilPitch = Math.max(0, this.fpRecoilPitch - dt * 1.4)
    if (this.fpMuzzleTimer > 0) this.fpMuzzleTimer = Math.max(0, this.fpMuzzleTimer - dt)

    this.cannonModel.visible = params.activeWeapon === 'cannon'
    this.rocketModel.visible = params.activeWeapon === 'rocket'
    this.fpMuzzleFlash.visible = this.fpMuzzleTimer > 0
    this.fpMuzzleFlash.rotation.z += dt * 25
    this.fpMuzzleLight.intensity = this.fpMuzzleTimer > 0 ? 5.5 : 0

    if (params.moveSpeedRatio > 0.05) {
      this.walkBobPhase += dt * (params.isSprinting ? 13 : 8.5)
    }
    const bobAmp = params.moveSpeedRatio * (1 - this.adsBlend * 0.8)
    const bobX = Math.cos(this.walkBobPhase) * 0.045 * bobAmp
    const bobY = Math.abs(Math.sin(this.walkBobPhase)) * 0.045 * bobAmp

    // Hip-fire (bottom-right) -> ADS (centered!)
    const hipX = 0.56
    const hipY = -0.44
    const adsX = 0.0
    const adsY = -0.23
    this.fpRig.position.set(
      hipX + (adsX - hipX) * this.adsBlend + this.swayX * (1 - this.adsBlend * 0.7) + bobX,
      hipY + (adsY - hipY) * this.adsBlend + this.swayY * (1 - this.adsBlend * 0.7) - bobY,
      this.fpRecoilZ
    )
    this.fpRig.rotation.set(
      this.fpRecoilPitch,
      this.swayX * 0.5,
      params.isSprinting && !params.isAds ? 0.14 : 0
    )

    // Screen shake decay
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 3.2)
    const shakeX = (Math.random() - 0.5) * this.screenShake * 0.85
    const shakeY = (Math.random() - 0.5) * this.screenShake * 0.85

    // Position camera
    if (selfTank && selfEntry && selfTank.alive) {
      const [sx, sz] = worldTo3D(selfEntry.visX, selfEntry.visY)
      const fwdX = Math.sin(params.localYaw)
      const fwdZ = -Math.cos(params.localYaw)

      if (this.cameraMode === 'fps') {
        this.camera.position.set(sx + shakeX, 8.8 + bobY * 5 + shakeY, sz)
        const lookDist = 60
        const lookY = 8.8 + Math.sin(params.localPitch) * lookDist
        this.camera.lookAt(sx + fwdX * lookDist, lookY, sz + fwdZ * lookDist)
        this.fpRig.visible = true
      } else {
        const chaseDist = 34
        const chaseHeight = 19
        this.camera.position.set(sx - fwdX * chaseDist + shakeX, chaseHeight + shakeY, sz - fwdZ * chaseDist)
        const lookDist = 48
        this.camera.lookAt(sx + fwdX * lookDist, 8 + Math.sin(params.localPitch) * 20, sz + fwdZ * lookDist)
        this.fpRig.visible = false
      }
    } else {
      this.fpRig.visible = false
      const focusX = selfEntry ? selfEntry.visX - HALF_WORLD : 0
      const focusZ = selfEntry ? selfEntry.visY - HALF_WORLD : 0
      this.camera.position.set(focusX * 0.5, 155, focusZ * 0.5 + 135)
      this.camera.lookAt(focusX * 0.5, 0, focusZ * 0.5)
    }

    this.renderer.render(this.scene, this.camera)
  }

  public resize(width: number, height: number) {
    if (this.disposed || width <= 0 || height <= 0) return
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  public dispose() {
    this.disposed = true
    this.renderer.dispose()
    this.brickGeo.dispose()
    this.steelGeo.dispose()
    this.fortGeo.dispose()
    this.waterGeo.dispose()
    this.treeGeo.dispose()
    this.particleGeo.dispose()
    this.smokeGeo.dispose()
    this.shockGeo.dispose()
    this.brickMat.dispose()
    this.steelMat.dispose()
    this.fortBlueMat.dispose()
    this.fortRedMat.dispose()
    this.waterMat.dispose()
    this.treeMat.dispose()
    this.waterTex.dispose()
    for (const entry of this.tankMeshes.values()) entry.labelTex.dispose()
  }
}
