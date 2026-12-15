// A keyboard simulated in the page, for trying the configurator without one. It keeps the whole
// configuration in memory (factory defaults, lost on reload), takes key presses from the
// computer's keyboard, and draws the lighting with `ledFrame`.

import {
  Air75Device,
  DeviceError,
  PROTOCOL_VERSION,
  ROUTINE_SLOTS,
  gamepadLayout,
  type CalibrationState,
  type ConfirmPurpose,
  type DeviceInfo,
  DKS_SLOTS,
  MOD_TAP_SLOTS,
  TOGGLE_KEY_SLOTS,
  type Dks,
  type ModTap,
  type EnrollState,
  type GamepadSettings,
  type GamepadStatus,
  type KeySettings,
  type LayerState,
  type Lighting,
  type Macro,
  type MacroStep,
  type MacroSummary,
  type ModeState,
  type Routine,
  type RoutineStatus,
  type RoutineSummary,
  type SecurityStatus,
  type SocdPair,
  type SwitchState,
  type TouchSlider,
  DEFAULT_SWITCH_KEYS,
  consumer,
  KEY_LAYOUT,
  KEY_MODE_DIRECT,
} from '@open-air75he/protocol'
import { keyOf } from '../app/physicalKeys'
import { KEYS, LAYERS, LEDS, MACRO_SLOTS, MACRO_STEPS, MODES, SOCD_PAIRS, factoryMode, type ModeConfig, type Rgb } from './defaults'
import { Effects } from './effects'
import { fieldScene } from './fieldScene'
import { securityOverlay } from './overlay'
import { songField } from './synthSong'

/** Version the simulated keyboard reports (same as the web). */
const DEMO_VERSION = '1.4.0'
/** Time a key takes to travel all the way down or up (ms). */
const TRAVEL_MS = 70
const PASSPHRASE_MIN = 8
const ATTEMPTS = 3
const CONFIRM_MS = 30_000
const KDF_MS = 1100

const clone = <T>(v: T): T => structuredClone(v)

/** A stand-in `HIDDevice`: the demo never sends reports. */
function fakeHid(onClose: () => void): HIDDevice {
  const noop = () => undefined
  return {
    opened: true,
    vendorId: 0x19f5,
    productId: 0x6120,
    productName: 'Air75 HE (demo)',
    collections: [{ usagePage: 0xff60, usage: 0x61 }],
    open: () => Promise.resolve(),
    close: () => {
      onClose()
      return Promise.resolve()
    },
    forget: () => Promise.resolve(),
    sendReport: () => Promise.reject(new DeviceError('Demo keyboard')),
    sendFeatureReport: () => Promise.reject(new DeviceError('Demo keyboard')),
    receiveFeatureReport: () => Promise.reject(new DeviceError('Demo keyboard')),
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: () => false,
    oninputreport: null,
  } as unknown as HIDDevice
}

interface Key {
  down: boolean
  /** When it last went down or up. */
  at: number
}

type Capture = 'none' | 'unlock' | 'enroll1' | 'enroll2'

export class DemoDevice extends Air75Device {
  private modes: ModeConfig[] = Array.from({ length: MODES }, (_, i) => factoryMode(i))
  private modeIndex = 0
  private switchKeys: [number, number, number] = [...DEFAULT_SWITCH_KEYS]
  /** Example: volume on the number row (2 steps per key), screen brightness on the F keys. */
  private sliders: (TouchSlider | null)[] = [
    { first: 17, last: 26, forward: consumer(0xe9), back: consumer(0xea), spacing: 8 },
    { first: 1, last: 12, forward: consumer(0x6f), back: consumer(0x70), spacing: 16 },
    null,
    null,
  ]
  /** Key gains, precise mode, side bar gains. */
  private colorCal = [255, 255, 255, 1, 255, 255, 255]
  private travel = Array<number>(KEYS).fill(1400)
  private gamepad: GamepadSettings = { enabled: false, xinput: false, withKeyboard: true, exclusive: true, circular: false }
  private usbLayout = gamepadLayout(this.gamepad)
  private gamepadOn = false
  private macros: (Macro | null)[] = Array.from({ length: MACRO_SLOTS }, () => null)
  private routines: (Routine | null)[] = Array.from({ length: ROUTINE_SLOTS }, () => null)
  private running = 0
  private configRev = 0

  private keys: Key[] = Array.from({ length: KEYS }, () => ({ down: false, at: 0 }))
  private readonly codes = new Map<string, number>()
  /** When keys went down in the last minute (typing speed). */
  private presses: number[] = []
  private listening = false

  private recording: MacroStep[] | null = null
  private recordAt = 0
  private calibrating: boolean[] | null = null

  // Encryption (the passphrase is typed on the computer's keyboard).
  private passphrase: string | null = null
  private capture: Capture = 'none'
  private typed = ''
  private first = ''
  private enroll: EnrollState = 'idle'
  private attempts = ATTEMPTS
  private lockedOut = false
  private unlocked = true
  private readGranted = false
  private workingUntil = 0
  /** The key being derived is a new one (turning encryption on): not encrypted until it ends. */
  private enabling = false
  /** The keyboard's green (right) or red (wrong) flash, from `from` until `until`. */
  private flash: { from: number; until: number; rgb: Rgb } | null = null
  private confirming: { purpose: ConfirmPurpose; until: number } | null = null

  private readonly start = performance.now()

  constructor() {
    let self: DemoDevice | null = null
    super(fakeHid(() => self?.stopListening()))
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    self = this
  }

  // Connection

  override open(): Promise<void> {
    this.startListening()
    return Promise.resolve()
  }

  override close(): Promise<void> {
    this.stopListening()
    return Promise.resolve()
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return
    if (this.capture !== 'none' || this.confirming) {
      this.captureKey(e)
      return
    }
    const key = keyOf(e.code)
    if (!key || this.codes.has(e.code)) return
    this.codes.set(e.code, key.index)
    this.press(key.index, true)
  }

  private readonly onKeyUp = (e: KeyboardEvent) => {
    const index = this.codes.get(e.code)
    if (index === undefined) return
    this.codes.delete(e.code)
    this.press(index, false)
  }

  private readonly onBlur = () => {
    for (const index of this.codes.values()) this.press(index, false)
    this.codes.clear()
  }

  private startListening() {
    if (this.listening) return
    this.listening = true
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
  }

  private stopListening() {
    if (!this.listening) return
    this.listening = false
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    this.onBlur()
  }

  private press(index: number, down: boolean) {
    const now = performance.now()
    this.keys[index] = { down, at: now }
    if (down) this.presses = [...this.presses.filter((t) => now - t < 60_000), now]
    if (down && this.calibrating) this.calibrating[index] = true
    if (this.recording && this.recording.length < MACRO_STEPS - 1) {
      const code = this.mode.keymaps[0][index] ?? 0
      if (code >= 0x04 && code <= 0xe7) {
        const wait = Math.round(now - this.recordAt)
        if (this.recording.length > 0 && wait > 0) this.recording.push({ kind: 'wait', ms: wait })
        this.recording.push({ kind: down ? 'down' : 'up', code })
        this.recordAt = now
      }
    }
  }

  /** Depth of key `i`, 0..1. */
  private depth(i: number, now: number): number {
    const k = this.keys[i]
    const p = Math.min(1, (now - k.at) / TRAVEL_MS)
    return k.down ? p : 1 - p
  }

  private get mode(): ModeConfig {
    return this.modes[this.modeIndex]
  }

  // Passphrase and confirmations

  private captureKey(e: KeyboardEvent) {
    e.preventDefault()
    if (this.confirming) {
      if (e.key === 'Enter') {
        this.confirmed(this.confirming.purpose)
        this.flashAt(performance.now(), 400, [0, 255, 80])
      }
      if (e.key === 'Enter' || e.key === 'Escape') this.confirming = null
      return
    }
    if (e.key === 'Escape') {
      if (this.capture === 'unlock') this.lockedOut = true
      else this.enroll = 'idle'
      this.capture = 'none'
      this.typed = ''
      return
    }
    if (e.key === 'Backspace') {
      this.typed = this.typed.slice(0, -1)
      return
    }
    if (e.key === 'Enter') {
      this.submit()
      return
    }
    if (e.key.length === 1 && this.typed.length < 64) this.typed += e.key
  }

  private flashAt(from: number, ms: number, rgb: Rgb) {
    this.flash = { from, until: from + ms, rgb }
  }

  private submit() {
    const typed = this.typed
    const now = performance.now()
    this.typed = ''
    if (this.capture === 'enroll1') {
      if (typed.length < PASSPHRASE_MIN) {
        this.enroll = 'tooShort'
        this.flashAt(now, 500, [255, 0, 0])
        return
      }
      this.first = typed
      this.enroll = 'confirm'
      this.capture = 'enroll2'
    } else if (this.capture === 'enroll2') {
      const same = typed === this.first
      this.capture = same ? 'none' : 'enroll1'
      this.enroll = same ? 'match' : 'mismatch'
      this.flashAt(now, same ? 500 : 600, same ? [0, 255, 80] : [255, 0, 0])
    } else if (this.capture === 'unlock') {
      this.workingUntil = now + KDF_MS
      this.enabling = false
      const right = typed === this.passphrase
      // The result shows when the key has been derived.
      this.flashAt(this.workingUntil, right ? 500 : 700, right ? [0, 255, 80] : [255, 0, 0])
      if (right) {
        this.capture = 'none'
        this.unlocked = true
        this.attempts = ATTEMPTS
      } else if (--this.attempts <= 0) {
        this.capture = 'none'
        this.lockedOut = true
      }
    }
  }

  private confirmed(purpose: ConfirmPurpose) {
    if (purpose === 'read') this.readGranted = true
    if (purpose === 'disable' || purpose === 'wipe') {
      this.passphrase = null
      this.unlocked = true
      this.lockedOut = false
      this.readGranted = false
    }
    if (purpose === 'wipe') {
      this.macros.fill(null)
      this.routines.fill(null)
    }
  }

  private get available(): boolean {
    return this.passphrase === null || this.unlocked
  }

  private get dataOpen(): boolean {
    return this.available && (this.passphrase === null || this.readGranted)
  }

  private requireData() {
    if (!this.dataOpen) throw new DeviceError('Macros and routines are locked')
  }

  private expireConfirm() {
    if (this.confirming && performance.now() > this.confirming.until) this.confirming = null
  }

  // Device API

  override getInfo(): Promise<DeviceInfo> {
    return Promise.resolve({
      protocol: PROTOCOL_VERSION,
      firmwareVersion: DEMO_VERSION,
      keys: KEYS,
      layers: LAYERS,
      leds: LEDS,
      modes: MODES,
      socdPairs: SOCD_PAIRS,
      safeMode: false,
      macros: MACRO_SLOTS,
      macroSteps: MACRO_STEPS,
      usbLayout: this.usbLayout,
      encrypted: this.passphrase !== null,
      dataLocked: !this.available,
      dksSlots: DKS_SLOTS,
      modTapSlots: MOD_TAP_SLOTS,
      toggleKeySlots: TOGGLE_KEY_SLOTS,
      pairModes: true,
      travel: true,
      sliders: this.sliders.length,
      midi: true,
      field: true,
      rest: true,
    })
  }

  override getKeymap(layer: number, keys: number): Promise<number[]> {
    return Promise.resolve([...(this.mode.keymaps[layer] ?? [])].slice(0, keys))
  }

  override setKeymap(layer: number, codes: readonly number[]): Promise<void> {
    codes.forEach((c, i) => (this.mode.keymaps[layer][i] = c))
    return Promise.resolve()
  }

  override setKey(layer: number, index: number, code: number): Promise<void> {
    this.mode.keymaps[layer][index] = code
    return Promise.resolve()
  }

  override getPressed(keys: number): Promise<boolean[]> {
    const now = performance.now()
    return Promise.resolve(Array.from({ length: keys }, (_, i) => this.depth(i, now) * 250 >= (this.mode.keySettings[i]?.actuation ?? 100)))
  }

  /**
   * A magnet circling over the keyboard: strong under it, a faint opposite ring around. With the
   * synthesizer's demo song on, the song instead; keys pressed on the computer read as pressed.
   */
  override getField(keys: number): Promise<number[]> {
    const now = performance.now()
    if (fieldScene.song) {
      const song = songField(now - fieldScene.song.since, keys)
      return Promise.resolve(song.map((f, i) => Math.round(f - 1400 * this.depth(i, now))))
    }
    const t = now / 1000
    const [mx, my] = [7.5 + 5 * Math.cos(t * 0.6), 2.5 + 1.8 * Math.sin(t * 1.1)]
    return Promise.resolve(
      Array.from({ length: keys }, (_, i) => {
        const k = KEY_LAYOUT[i]
        if (!k) return 0
        const d2 = (k.x + k.w / 2 - mx) ** 2 + (k.row + 0.5 - my) ** 2
        return Math.round(-900 * Math.exp(-d2 / 1.2) + 120 * Math.exp(-d2 / 6) + (Math.random() - 0.5) * 4)
      }),
    )
  }

  override getDepths(keys: number): Promise<number[]> {
    const now = performance.now()
    return Promise.resolve(Array.from({ length: keys }, (_, i) => Math.round(this.depth(i, now) * 1000)))
  }

  override getKeySettings(keys: number): Promise<KeySettings[]> {
    return Promise.resolve(clone(this.mode.keySettings.slice(0, keys)))
  }

  override setKeySettings(changes: ReadonlyMap<number, KeySettings>): Promise<void> {
    for (const [i, s] of changes) this.mode.keySettings[i] = { ...s }
    return Promise.resolve()
  }

  override getSocd(): Promise<SocdPair[]> {
    return Promise.resolve(clone(this.mode.socd))
  }

  override setSocd(pairs: readonly SocdPair[]): Promise<void> {
    this.mode.socd = clone(pairs.slice(0, SOCD_PAIRS))
    return Promise.resolve()
  }

  override getModTaps(): Promise<ModTap[]> {
    return Promise.resolve(clone(this.mode.modTaps))
  }

  override setModTap(slot: number, m: ModTap): Promise<void> {
    if (slot < MOD_TAP_SLOTS) this.mode.modTaps[slot] = clone(m)
    return Promise.resolve()
  }

  override getToggleKeys(): Promise<number[]> {
    return Promise.resolve([...this.mode.toggleKeys])
  }

  override setToggleKey(slot: number, code: number): Promise<void> {
    if (slot < TOGGLE_KEY_SLOTS) this.mode.toggleKeys[slot] = code
    return Promise.resolve()
  }

  override getDks(): Promise<Dks[]> {
    return Promise.resolve(clone(this.mode.dks))
  }

  override setDks(slot: number, dks: Dks): Promise<void> {
    if (slot < DKS_SLOTS) this.mode.dks[slot] = clone(dks)
    return Promise.resolve()
  }

  override getMode(): Promise<ModeState> {
    const m = this.mode
    return Promise.resolve({ index: this.modeIndex, name: m.name, gameMode: m.gameMode, snapTap: m.snapTap, brightness: m.brightness })
  }

  override getModeNames(): Promise<string[]> {
    return Promise.resolve(this.modes.map((m) => m.name))
  }

  override getSliders(): Promise<(TouchSlider | null)[]> {
    return Promise.resolve(this.sliders.map((s) => (s ? { ...s } : null)))
  }

  override setSliders(sliders: readonly (TouchSlider | null)[]): Promise<(TouchSlider | null)[]> {
    this.sliders = this.sliders.map((_, i) => (sliders[i] ? { ...sliders[i] } : null))
    return this.getSliders()
  }

  override getSwitch(): Promise<SwitchState> {
    return Promise.resolve({ position: this.modeIndex, keys: [...this.switchKeys] })
  }

  override setSwitch(keys: readonly [number, number, number]): Promise<SwitchState> {
    this.switchKeys = [keys[0], keys[1], keys[2]]
    return this.getSwitch()
  }

  override setMode(index: number): Promise<void> {
    if (index < 0 || index >= MODES) return Promise.reject(new DeviceError(`Invalid mode: ${index}`))
    this.modeIndex = index
    return Promise.resolve()
  }

  override setOptions(o: { gameMode: boolean; snapTap: boolean; brightness: number; name?: string }): Promise<void> {
    const m = this.mode
    m.gameMode = o.gameMode
    m.snapTap = o.snapTap
    m.brightness = o.brightness
    if (o.name !== undefined) m.name = o.name.trim().slice(0, 12) || ' '
    return Promise.resolve()
  }

  override calibration(action: 0 | 1 | 2 | 3 | 4, keys: number): Promise<CalibrationState> {
    if (action === 1) this.calibrating = Array<boolean>(KEYS).fill(false)
    if (action === 2 || action === 3) this.calibrating = null
    return Promise.resolve({ active: this.calibrating !== null, done: Array.from({ length: keys }, (_, i) => this.calibrating?.[i] ?? false), measuringRest: false, compensated: 0 })
  }

  override getLayerState(): Promise<LayerState> {
    this.expireConfirm()
    let mask = 1
    this.keys.forEach((k, i) => {
      const code = this.mode.keymaps[0][i] ?? 0
      if (k.down && (code & 0xfff0) === 0x2000) mask |= 1 << (code & 0x0f)
    })
    return Promise.resolve({
      defaultLayer: 0,
      mask,
      switchPosition: this.modeIndex,
      mode: this.modeIndex,
      configRev: this.configRev,
      gamepadOn: this.gamepadOn,
      recording: this.recording !== null,
      playingMacro: null,
      encrypted: this.passphrase !== null,
      dataAvailable: this.available,
      readGranted: this.readGranted,
      keyboardBusy: this.capture !== 'none' || this.confirming !== null,
    })
  }

  override getSecurity(): Promise<SecurityStatus> {
    this.expireConfirm()
    const t = this.typed
    const working = performance.now() < this.workingUntil
    return Promise.resolve({
      encrypted: this.passphrase !== null && !(working && this.enabling),
      unlocked: this.passphrase !== null && this.unlocked,
      readGranted: this.readGranted,
      prompting: this.capture === 'unlock',
      enrolling: this.capture === 'enroll1' || this.capture === 'enroll2',
      working,
      lockedOut: this.lockedOut,
      available: this.available,
      attemptsLeft: this.attempts,
      enroll: this.enroll,
      length: t.length,
      classes: { lower: /[a-z]/.test(t), upper: /[A-Z]/.test(t), digit: /\d/.test(t), symbol: /[^a-zA-Z\d]/.test(t) },
      iterations: 60_000,
      confirming: this.confirming?.purpose ?? null,
    })
  }

  override startEnroll(): Promise<SecurityStatus> {
    if (this.passphrase === null) {
      this.capture = 'enroll1'
      this.enroll = 'first'
      this.typed = ''
    }
    return this.getSecurity()
  }

  override cancelEnroll(): Promise<SecurityStatus> {
    if (this.capture === 'enroll1' || this.capture === 'enroll2') this.capture = 'none'
    this.enroll = 'idle'
    this.typed = ''
    return this.getSecurity()
  }

  override enableEncryption(): Promise<void> {
    if (this.enroll !== 'match') return Promise.reject(new DeviceError('The keyboard could not start the encryption'))
    this.passphrase = this.first
    this.first = ''
    this.enroll = 'idle'
    this.unlocked = true
    // As the keyboard: whoever just chose the passphrase can keep reading.
    this.readGranted = true
    this.enabling = true
    this.workingUntil = performance.now() + KDF_MS
    this.flashAt(this.workingUntil, 500, [0, 255, 80])
    return Promise.resolve()
  }

  override requestConfirm(purpose: ConfirmPurpose): Promise<void> {
    if (this.passphrase === null || (purpose !== 'wipe' && !this.available)) return Promise.reject(new DeviceError('The keyboard refused the request'))
    this.confirming = { purpose, until: performance.now() + CONFIRM_MS }
    return Promise.resolve()
  }

  override cancelConfirm(): Promise<void> {
    this.confirming = null
    return Promise.resolve()
  }

  override lock(): Promise<void> {
    if (this.passphrase !== null) {
      this.unlocked = false
      this.readGranted = false
      this.lockedOut = false
      this.attempts = ATTEMPTS
      this.capture = 'unlock'
      this.typed = ''
      this.running = 0
    }
    return Promise.resolve()
  }

  // Macros

  private macroSummary(m: Macro | null): MacroSummary | null {
    return m && { name: m.name, repeat: m.repeat, fixedDelay: m.fixedDelay, stepCount: m.steps.length }
  }

  override getMacroSummary(slot: number): Promise<MacroSummary | null> {
    return Promise.resolve(this.available ? this.macroSummary(this.macros[slot] ?? null) : null)
  }

  override getMacro(slot: number): Promise<Macro | null> {
    this.requireData()
    return Promise.resolve(clone(this.macros[slot] ?? null))
  }

  override setMacro(slot: number, m: Macro, maxSteps: number): Promise<void> {
    this.requireData()
    this.macros[slot] = { ...clone(m), name: m.name.trim().slice(0, 12), steps: clone(m.steps.slice(0, maxSteps)) }
    return Promise.resolve()
  }

  override eraseMacro(slot: number): Promise<void> {
    this.requireData()
    this.macros[slot] = null
    return Promise.resolve()
  }

  override startRecording(): Promise<void> {
    this.recording = []
    this.recordAt = performance.now()
    return Promise.resolve()
  }

  override stopRecording(): Promise<void> {
    this.recordingDone = this.recording
    this.recording = null
    return Promise.resolve()
  }

  private recordingDone: MacroStep[] | null = null

  override getRecording(): Promise<{ recording: boolean; steps: MacroStep[] }> {
    return Promise.resolve({ recording: this.recording !== null, steps: clone(this.recording ?? this.recordingDone ?? []) })
  }

  override playMacro(): Promise<void> {
    return Promise.resolve()
  }

  // Gamepad

  private gamepadStatus(): GamepadStatus {
    return { settings: { ...this.gamepad }, on: this.gamepadOn, usbLayout: this.usbLayout }
  }

  override getGamepad(): Promise<GamepadStatus> {
    return Promise.resolve(this.gamepadStatus())
  }

  override setGamepad(s: GamepadSettings): Promise<GamepadStatus> {
    this.gamepad = { ...s }
    this.gamepadOn = s.enabled && this.usbLayout !== 'none'
    return Promise.resolve(this.gamepadStatus())
  }

  /** Applies the gamepad interface, as the real keyboard does when it restarts. */
  override restart(): Promise<void> {
    this.usbLayout = gamepadLayout(this.gamepad)
    this.gamepadOn = this.gamepad.enabled
    return Promise.resolve()
  }

  // Routines

  override getRoutineSummary(slot: number): Promise<RoutineSummary | null> {
    const r = this.available ? this.routines[slot] : null
    return Promise.resolve(r ? { name: r.name, enabled: r.enabled, nodeCount: r.nodes.length } : null)
  }

  override getRoutine(slot: number): Promise<Routine | null> {
    this.requireData()
    return Promise.resolve(clone(this.routines[slot] ?? null))
  }

  override setRoutine(slot: number, routine: Routine): Promise<void> {
    this.requireData()
    this.routines[slot] = clone({ ...routine, name: routine.name.trim().slice(0, 12) })
    this.running &= ~(1 << slot)
    return Promise.resolve()
  }

  override eraseRoutine(slot: number): Promise<void> {
    this.requireData()
    this.routines[slot] = null
    this.running &= ~(1 << slot)
    return Promise.resolve()
  }

  override getRoutineStatus(): Promise<RoutineStatus> {
    return Promise.resolve({ running: this.running, disabled: !this.available, vars: [0, 0, 0, 0, 0, 0, 0, 0] })
  }

  override getRoutineSensors(slot: number, count: number): Promise<number[]> {
    const nodes = this.routines[slot]?.nodes ?? []
    const now = performance.now()
    const lastPress = Math.max(this.start, ...this.keys.map((k) => k.at))
    const arg = (i: number, k: number, depth: number): number => {
      const a = nodes[i]?.args[k] ?? 0
      return typeof a === 'number' ? a : depth > 0 ? value(a.ref, depth - 1) : 0
    }
    const value = (i: number, depth: number): number => {
      const n = nodes[i]
      if (!n) return 0
      const key = () => Math.max(0, Math.min(KEYS - 1, arg(i, 0, depth)))
      switch (n.type) {
        case 96: // Key depth (%).
          return Math.round(this.depth(key(), now) * 100)
        case 97: // Key pressed.
          return this.keys[key()].down ? 1 : 0
        case 102: // Typing speed (keys per minute).
          return this.presses.filter((p) => now - p < 60_000).length
        case 99: // Mode (1..3).
          return this.modeIndex + 1
        case 100: // Uptime (s).
          return Math.floor((now - this.start) / 1000)
        case 101: // Time since typing (s).
          return Math.floor((now - lastPress) / 1000)
        case 104: // Brightness.
          return this.mode.brightness
        case 107: // Key effect.
          return this.mode.lighting.key.mode
        case 108: {
          const [x, y] = [arg(i, 0, depth), arg(i, 2, depth)]
          const ops = [x + y, x - y, x * y, y ? Math.trunc(x / y) : 0, y ? x % y : 0, Math.min(x, y), Math.max(x, y)]
          return ops[typeof n.args[1] === 'number' ? n.args[1] : 0] ?? Math.max(x, y)
        }
        default:
          return 0
      }
    }
    return Promise.resolve(Array.from({ length: count }, (_, i) => value(i, 4)))
  }

  override runRoutine(slot: number | null): Promise<void> {
    if (slot === null) this.running = 0
    else if (this.routines[slot]) {
      this.running |= 1 << slot
      setTimeout(() => (this.running &= ~(1 << slot)), 1500)
    }
    return Promise.resolve()
  }

  // Lighting and saving

  override getColorCal(): Promise<number[]> {
    return Promise.resolve([...this.colorCal])
  }

  override setColorCal(cal: readonly number[]): Promise<void> {
    this.colorCal = cal.slice(0, 7)
    return Promise.resolve()
  }

  override getTravel(): Promise<number[]> {
    return Promise.resolve([...this.travel])
  }

  override setTravel(travel: readonly number[]): Promise<void> {
    this.travel = travel.slice(0, KEYS)
    return Promise.resolve()
  }

  override setHidMute(): Promise<void> {
    return Promise.resolve()
  }

  override save(): Promise<void> {
    return Promise.resolve()
  }

  override resetDefaults(): Promise<void> {
    this.modes = Array.from({ length: MODES }, (_, i) => factoryMode(i))
    return Promise.resolve()
  }

  override getLighting(): Promise<Lighting> {
    return Promise.resolve({ ...clone(this.mode.lighting), host: this.hostLeds !== null })
  }

  /** Direct mode (`KEY_MODE_DIRECT`) hands the LEDs to the page; any other effect gives them back. */
  override setLighting(l: Lighting): Promise<void> {
    if (l.key.mode === KEY_MODE_DIRECT) {
      this.hostLeds ??= Array.from({ length: LEDS }, (): [number, number, number] => [0, 0, 0])
      return Promise.resolve()
    }
    this.hostLeds = null
    this.mode.lighting = clone({ key: l.key, side: l.side })
    return Promise.resolve()
  }

  /** LED colors set by the page in Direct mode (null: the effects draw them). */
  private hostLeds: [number, number, number][] | null = null

  override setDirectLeds(colors: readonly (readonly [number, number, number])[]): Promise<void> {
    if (this.hostLeds) colors.forEach((c, i) => this.hostLeds && i < this.hostLeds.length && (this.hostLeds[i] = [c[0], c[1], c[2]]))
    return Promise.resolve()
  }

  override getCustomColors(keys: number): Promise<[number, number, number][]> {
    return Promise.resolve(clone(this.mode.customColors.slice(0, keys)))
  }

  override setCustomColors(changes: ReadonlyMap<number, readonly [number, number, number]>): Promise<void> {
    for (const [i, c] of changes) this.mode.customColors[i] = [c[0], c[1], c[2]] as Rgb
    return Promise.resolve()
  }

  private readonly effects = new Effects()
  private effectsMs = 0

  /** Runs the firmware's effects up to now, one call per millisecond like its main loop. */
  private renderEffects(now: number) {
    const m = this.mode
    const k = m.lighting.key
    const sd = m.lighting.side
    const light = {
      key: { mode: k.mode, hue: k.hue, sat: k.saturation, val: k.value, speed: k.speed, dir: (k.reverse ? 1 : 0) | (k.rainbow ? 2 : 0) },
      side: { mode: sd.mode, hue: sd.hue, sat: sd.saturation, val: sd.value, speed: sd.speed, rainbow: sd.rainbow },
      custom: m.customColors,
    }
    const ms = Math.floor(now)
    // After a long pause (another page), catch up only the last couple of seconds.
    let t = Math.max(this.effectsMs + 1, ms - 2000)
    this.effects.observe(this.keys.map((key) => key.down), light)
    for (; t <= ms; t++) this.effects.render(light, t)
    this.effectsMs = ms
  }

  override getLedColors(leds: number): Promise<[number, number, number][]> {
    if (this.hostLeds) return Promise.resolve(clone(this.hostLeds.slice(0, leds)))
    const now = performance.now()
    this.renderEffects(now)
    const working = this.workingUntil - now
    securityOverlay(this.effects.leds, {
      flash: this.flash,
      progress: working > 0 ? Math.floor((1 - working / KDF_MS) * 224) : null,
      capture: this.capture,
      confirm: this.confirming !== null,
      len: this.typed.length,
    }, now)
    return Promise.resolve(this.effects.leds.slice(0, leds).map((c): [number, number, number] => [c[0], c[1], c[2]]))
  }


}
