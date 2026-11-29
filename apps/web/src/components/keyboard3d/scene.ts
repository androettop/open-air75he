import {
  CapsuleGeometry,
  CanvasTexture,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NeutralToneMapping,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  RGBAFormat,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type BufferGeometry,
  type MagnificationTextureFilter,
  type Material,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U } from '@open-air75he/protocol'
import type { KeyVisual, RGB } from '../keyboard/KeyboardView'
import { drawLegends, LEGEND_H, LEGEND_W } from './legends'
import { fillLight, LIGHT_H, LIGHT_W, TO_LINEAR } from './light'
import { barMaterial, frameMaterial, haloMaterial, keycapMaterial, ledWindowMaterial, plateMaterial, stemMaterial, switchMaterial, type Shared } from './materials'
import { frameGeometry, homingBarGeometry, keycapGeometry, ledWindowGeometry, plateAoTexture, shadowTexture, stabilizerGeometry, stemGeometry, switchGeometry } from './meshes'
import { BAR, CAP_BOTTOM, CAP_H, CAP_KINDS, FRAME_H, FRAME_TOP, FRAME_W, KEY_TRAVEL, KEYS_BY_KIND, LED_TEX, LEFT_BAR_LED, OX, OZ, PLATE_Y, RIGHT_BAR_LED, WELL_MARGIN } from './model'

const DEG = Math.PI / 180
/** Camera elevation over the desk and field of view. */
const ELEVATION = 70 * DEG
const FOV = 22
/** Mouse-follow tilt (max) and its damping rate (1/s). */
const TILT_PITCH = 6 * DEG
const TILT_ROLL = 6.5 * DEG
const TILT_YAW = 4.5 * DEG
const TILT_RATE = 7
/** Key stroke speed (1/s): down when pressed, back up when released. */
const PRESS_RATE = 55
const RELEASE_RATE = 32
const MAX_DPR = 1.5
/** How bright LEDs are as emitters (tone mapped). */
const LED_GAIN = 2.2

/* ------------------------------------------------------------------- scene */

/** An instanced mesh with one instance per key (in `keys` order), at `base` height. */
interface KeyInstances {
  mesh: InstancedMesh
  keys: readonly number[]
  base: number
  /** Moves down with its key when pressed (caps, homing bars, switch stems). */
  moves: boolean
}

/**
 * The Air75 HE in three.js, imperatively: built once, then fed LED frames, depths, legends and
 * accents. Renders on demand (one frame per change, more only while the tilt settles).
 */
export class KeyboardScene {
  readonly canvas: HTMLCanvasElement
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(FOV, 2, 1, 200)
  private readonly board = new Group()
  private readonly shared: Shared
  private readonly instanced: KeyInstances[] = []
  private readonly legendCanvas: HTMLCanvasElement
  private readonly ledData = new Uint8Array(LED_TEX * 4)
  private readonly accentData = new Uint8Array(LED_TEX * 4)
  private readonly lightData = new Uint8Array(LIGHT_W * LIGHT_H * 4)
  private readonly keyLinear = new Float32Array(KEY_LAYOUT.length * 3)
  private readonly disposables: { dispose: () => void }[] = []
  private readonly tilt = new Vector2()
  private readonly tiltTarget = new Vector2()
  /** Per key: how far down it is (0 rest … 1 bottomed out) and whether it is held. */
  private readonly depth = new Float32Array(KEY_LAYOUT.length)
  private readonly held = new Uint8Array(KEY_LAYOUT.length)
  private frame = 0
  private last = 0
  private active = true
  private ready = false
  private width = 0
  private height = 0

  constructor() {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.canvas = this.renderer.domElement
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR))
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.setClearColor(0x000000, 0)

    const tex = (data: Uint8Array, w: number, h: number, filter: MagnificationTextureFilter) => {
      const t = new DataTexture(data, w, h, RGBAFormat)
      t.colorSpace = SRGBColorSpace
      t.minFilter = filter
      t.magFilter = filter
      t.needsUpdate = true
      this.disposables.push(t)
      return t
    }
    this.legendCanvas = document.createElement('canvas')
    this.legendCanvas.width = LEGEND_W
    this.legendCanvas.height = LEGEND_H
    const legend = new CanvasTexture(this.legendCanvas)
    legend.colorSpace = SRGBColorSpace
    legend.flipY = false
    legend.minFilter = LinearMipmapLinearFilter
    legend.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    this.disposables.push(legend)
    this.shared = {
      uLed: { value: tex(this.ledData, LED_TEX, 1, LinearFilter) },
      uAccent: { value: tex(this.accentData, LED_TEX, 1, NearestFilter) },
      uLight: { value: tex(this.lightData, LIGHT_W, LIGHT_H, LinearFilter) },
      uLegend: { value: legend },
      uLightRect: { value: new Vector4(OX - WELL_MARGIN, OZ - WELL_MARGIN, 1 / (KEYBOARD_WIDTH_U + 2 * WELL_MARGIN), 1 / (KEYBOARD_ROWS + 2 * WELL_MARGIN)) },
      uLedGain: { value: LED_GAIN },
    }

    const pmrem = new PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04).texture
    room.dispose()
    pmrem.dispose()
    this.disposables.push(env)
    this.scene.environment = env
    this.scene.environmentIntensity = 0.6
    // Soft studio lighting: key light (front left, warm), fill (right, cool) and a rim from behind.
    this.scene.add(new HemisphereLight(0xffffff, 0x2c2c34, 0.35))
    for (const [color, intensity, x, y, z] of [
      [0xfff3e6, 1.5, -6, 10, 8],
      [0xdfe8ff, 0.45, 9, 5, 5],
      [0xffffff, 1.1, 1, 6, -12],
    ] as const) {
      const light = new DirectionalLight(color, intensity)
      light.position.set(x, y, z)
      this.scene.add(light)
    }

    this.build()
    this.scene.add(this.board)
    this.drawLegends(undefined)
    // Compiles the shaders off the main thread where supported (KHR_parallel_shader_compile), so
    // the first frame doesn't stall the page (and the keyboard polling) for a moment.
    const ready = () => {
      this.ready = true
      this.invalidate()
    }
    this.renderer.compileAsync(this.scene, this.camera).then(ready, ready)
  }

  private track<T extends { dispose: () => void }>(x: T): T {
    this.disposables.push(x)
    return x
  }

  private build() {
    const { shared } = this
    // Case.
    this.board.add(new Mesh(this.track(frameGeometry()), this.track(frameMaterial(shared))))
    // Plate in the key well: dark, lit only by the LEDs (the light texture as emissive map).
    const plateGeo = this.track(new PlaneGeometry(KEYBOARD_WIDTH_U + 2 * WELL_MARGIN, KEYBOARD_ROWS + 2 * WELL_MARGIN))
    const uv = plateGeo.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    plateGeo.rotateX(-Math.PI / 2)
    const plate = new Mesh(plateGeo, this.track(plateMaterial(shared, this.track(plateAoTexture()))))
    plate.position.set(OX + KEYBOARD_WIDTH_U / 2, PLATE_Y, OZ + KEYBOARD_ROWS / 2)
    this.board.add(plate)
    // Contact shadow.
    const shadow = new Mesh(
      this.track(new PlaneGeometry(FRAME_W * 1.25, FRAME_H * 1.35)),
      this.track(new MeshBasicMaterial({ map: this.track(shadowTexture()), transparent: true, opacity: 1, depthWrite: false })),
    )
    shadow.rotateX(-Math.PI / 2)
    shadow.position.set(0, -0.01, 0.15)
    this.board.add(shadow)
    // Per-key instance data: layout centre, width and index.
    const keyAttr = (keys: readonly (typeof KEY_LAYOUT)[number][]) => {
      const a = new Float32Array(keys.length * 4)
      keys.forEach((p, i) => a.set([p.x + p.w / 2, p.row + 0.5, p.w, p.index], i * 4))
      return new InstancedBufferAttribute(a, 4)
    }
    const instanced = (geometry: BufferGeometry, material: Material, keys: readonly (typeof KEY_LAYOUT)[number][], base: number, moves = false) => {
      const geo = this.track(geometry.clone())
      geo.setAttribute('aKey', keyAttr(keys))
      const mesh = new InstancedMesh(geo, this.track(material), keys.length)
      mesh.frustumCulled = false
      this.board.add(mesh)
      this.instanced.push({ mesh, keys: keys.map((p) => p.index), base, moves })
      return mesh
    }
    // Switches (fixed part and moving stem) only under the clear caps: hidden under the solid ones.
    instanced(this.track(switchGeometry()), switchMaterial(shared, 0.75), KEYS_BY_KIND.clear, PLATE_Y)
    instanced(this.track(stemGeometry()), stemMaterial(), KEYS_BY_KIND.clear, 0, true)
    // LED windows: after the clear caps, so they shine through at full strength.
    instanced(this.track(ledWindowGeometry()), ledWindowMaterial(shared), KEYS_BY_KIND.clear, PLATE_Y).renderOrder = 3
    // Stabilizers on each side of the Backspace switch.
    instanced(this.track(stabilizerGeometry()), switchMaterial(shared, 0.75), KEY_LAYOUT.filter((p) => p.name === 'Backspace'), PLATE_Y)
    // Keycaps: one instanced mesh per colour.
    // Solid caps, and a hollow shell (with its stem collar) for the translucent ones.
    const capGeo = this.track(keycapGeometry())
    const hollowGeo = this.track(keycapGeometry(true))
    for (const kind of CAP_KINDS) {
      const mesh = instanced(kind === 'clear' ? hollowGeo : capGeo, keycapMaterial(kind, shared), KEYS_BY_KIND[kind], CAP_BOTTOM, true)
      if (kind === 'clear') mesh.renderOrder = 2
    }
    // Raised homing bars on F and J, in the same plastic as their caps.
    instanced(this.track(homingBarGeometry()), keycapMaterial('alpha', shared), KEY_LAYOUT.filter((p) => p.name === 'F' || p.name === 'J'), CAP_BOTTOM, true)
    this.placeKeys()
    // Light bars: a slit in the frame with the diffuser, and their glow on the frame.
    const barGeo = this.track(new CapsuleGeometry(BAR.radius, BAR.length - 2 * BAR.radius, 4, 8))
    barGeo.rotateX(Math.PI / 2)
    const haloGeo = this.track(new PlaneGeometry(0.55, BAR.length + 0.5))
    haloGeo.rotateX(-Math.PI / 2)
    for (const [start, side] of [
      [LEFT_BAR_LED, -1],
      [RIGHT_BAR_LED, 1],
    ] as const) {
      const x = side * -BAR.x
      // The slit and the diffuser share the material: black when off, filled with light when lit.
      const material = this.track(barMaterial(start, shared))
      const slot = new Mesh(barGeo, material)
      slot.position.set(x, FRAME_TOP - 0.004, BAR.z0 + BAR.length / 2)
      slot.scale.set(1.45, 0.25, 1.04)
      this.board.add(slot)
      const bar = new Mesh(barGeo, material)
      bar.position.set(x, FRAME_TOP - BAR.radius * 0.35, BAR.z0 + BAR.length / 2)
      bar.scale.set(1, 0.6, 1)
      this.board.add(bar)
      const halo = new Mesh(haloGeo, this.track(haloMaterial(start, shared)))
      halo.position.set(x, FRAME_TOP + 0.004, BAR.z0 + BAR.length / 2)
      halo.renderOrder = 3
      this.board.add(halo)
    }
  }

  /* ---- inputs */

  /** A new LED frame (colours before global brightness, as the keyboard reports them). */
  setLeds(leds: readonly RGB[], brightness: number) {
    const f = brightness / 255
    const d = this.ledData
    d.fill(0)
    leds.forEach(([r, g, b], i) => {
      if (i >= LED_TEX) return
      d[i * 4] = Math.round(r * f)
      d[i * 4 + 1] = Math.round(g * f)
      d[i * 4 + 2] = Math.round(b * f)
      d[i * 4 + 3] = 255
    })
    for (let i = 0; i < KEY_LAYOUT.length; i++) {
      this.keyLinear[i * 3] = TO_LINEAR[d[i * 4]]
      this.keyLinear[i * 3 + 1] = TO_LINEAR[d[i * 4 + 1]]
      this.keyLinear[i * 3 + 2] = TO_LINEAR[d[i * 4 + 2]]
    }
    fillLight(this.keyLinear, this.lightData)
    this.shared.uLed.value.needsUpdate = true
    this.shared.uLight.value.needsUpdate = true
    this.invalidate()
  }

  /** Puts every instance at its key; caps and stems go down with their key's depth. */
  private placeKeys(movingOnly = false) {
    for (const { mesh, keys, base, moves } of this.instanced) {
      if (movingOnly && !moves) continue
      const m = mesh.instanceMatrix.array
      keys.forEach((index, i) => {
        const p = KEY_LAYOUT[index]
        const o = i * 16
        m.fill(0, o, o + 16)
        m[o] = 1
        m[o + 5] = 1
        m[o + 10] = 1
        m[o + 15] = 1
        m[o + 12] = OX + p.x + p.w / 2
        m[o + 13] = base - (moves ? this.depth[index] * KEY_TRAVEL : 0)
        m[o + 14] = OZ + p.row + 0.5
      })
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  /** Redraws the legend texture (visuals changed). */
  drawLegends(visuals: readonly (KeyVisual | undefined)[] | undefined) {
    const ctx = this.legendCanvas.getContext('2d')
    if (!ctx) return
    drawLegends(ctx, visuals)
    this.shared.uLegend.value.needsUpdate = true
    this.invalidate()
  }

  /** Presses or releases a key (layout index): it travels down, or springs back up. */
  setPressed(index: number, pressed: boolean) {
    if (index < 0 || index >= KEY_LAYOUT.length || this.held[index] === Number(pressed)) return
    this.held[index] = Number(pressed)
    this.invalidate()
  }

  /**
   * The key under a point of the page (client coordinates), or -1: the ray from the camera is
   * taken into the board's frame (it may be tilted) and meets the plane of the key tops.
   */
  keyAt(clientX: number, clientY: number): number {
    const r = this.canvas.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return -1
    const ndc = new Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    const ray = new Raycaster()
    ray.setFromCamera(ndc, this.camera)
    this.board.updateMatrixWorld()
    ray.ray.applyMatrix4(new Matrix4().copy(this.board.matrixWorld).invert())
    const hit = ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -(CAP_BOTTOM + CAP_H)), new Vector3())
    if (!hit) return -1
    const x = hit.x - OX
    const row = Math.floor(hit.z - OZ)
    return KEY_LAYOUT.find((p) => p.row === row && x >= p.x && x < p.x + p.w)?.index ?? -1
  }

  /** Releases every held key (the page lost focus: no keyup will come). */
  releaseAll() {
    this.held.fill(0)
    this.invalidate()
  }

  /** Moves the keys towards their targets; true while any is still travelling. */
  private stepKeys(dt: number): boolean {
    let moving = false
    let changed = false
    for (let i = 0; i < this.depth.length; i++) {
      const target = this.held[i]
      const d = this.depth[i]
      if (d === target) continue
      changed = true
      // Fast stroke down, a slightly slower spring back up.
      const next = d + (target - d) * (1 - Math.exp(-dt * (target ? PRESS_RATE : RELEASE_RATE)))
      if (Math.abs(next - target) < 0.01) this.depth[i] = target
      else {
        this.depth[i] = next
        moving = true
      }
    }
    if (changed) this.placeKeys(true)
    return moving
  }

  /** Pointer position over the canvas in -1..1 (null: rest). */
  setPointer(nx: number | null, ny = 0) {
    if (nx === null) this.tiltTarget.set(0, 0)
    else this.tiltTarget.set(Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, ny)))
    this.invalidate()
  }

  setActive(active: boolean) {
    this.active = active
    if (!active) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    } else this.invalidate()
  }

  resize(w: number, h: number) {
    if (w === 0 || h === 0 || (w === this.width && h === this.height)) return
    this.width = w
    this.height = h
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.fit()
    this.invalidate()
  }

  /** Camera distance (and vertical offset) so the whole board fits with a small margin. */
  private fit() {
    const cam = this.camera
    const dir = new Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION))
    const corners: Vector3[] = []
    for (const x of [-FRAME_W / 2, FRAME_W / 2]) for (const y of [0, CAP_BOTTOM + CAP_H]) for (const z of [-FRAME_H / 2, FRAME_H / 2]) corners.push(new Vector3(x, y, z))
    const p = new Vector3()
    const measure = (d: number) => {
      cam.position.copy(dir).multiplyScalar(d)
      cam.lookAt(0, 0, 0)
      cam.updateMatrixWorld()
      cam.updateProjectionMatrix()
      let xr = 0
      let y0 = Infinity
      let y1 = -Infinity
      for (const c of corners) {
        p.copy(c).project(cam)
        xr = Math.max(xr, Math.abs(p.x))
        y0 = Math.min(y0, p.y)
        y1 = Math.max(y1, p.y)
      }
      return { xr, yr: (y1 - y0) / 2, cy: (y1 + y0) / 2 }
    }
    // Margin around the board: room for the tilt and for the shadow to fade out inside the canvas.
    const limit = 1 / 1.12
    let lo = 5
    let hi = 300
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      const { xr, yr } = measure(mid)
      if (xr > limit || yr > limit) lo = mid
      else hi = mid
    }
    const { cy } = measure(hi)
    // Centre vertically: shift the projection (clip y += cy · z_view).
    cam.projectionMatrix.elements[9] += cy
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
  }

  /* ---- rendering */

  invalidate() {
    if (this.frame !== 0 || !this.active || !this.ready || this.width === 0) return
    this.frame = requestAnimationFrame(this.render)
  }

  private readonly render = (now: number) => {
    this.frame = 0
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60
    this.last = now
    const k = 1 - Math.exp(-dt * TILT_RATE)
    this.tilt.lerp(this.tiltTarget, k)
    const tilted = this.tilt.distanceTo(this.tiltTarget) < 0.002
    if (tilted) this.tilt.copy(this.tiltTarget)
    const settled = !this.stepKeys(dt) && tilted
    this.board.rotation.set(this.tilt.y * TILT_PITCH, this.tilt.x * TILT_YAW, -this.tilt.x * TILT_ROLL)
    this.renderer.render(this.scene, this.camera)
    if (settled) this.last = 0
    else this.invalidate()
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    for (const { mesh } of this.instanced) mesh.dispose()
    for (const d of this.disposables) d.dispose()
    this.scene.traverse((o) => {
      if (o instanceof Mesh) (o.material as Material).dispose()
    })
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
