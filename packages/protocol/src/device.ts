/** Keyboard client in normal mode: open-air75he (configuration + OpenRGB) or NuPhy's stock firmware. */

import { HidChannel, hasUsagePage, PRODUCT_ID_APP, PRODUCT_ID_IAP, VENDOR_ID } from './hid'

/** Usage page of open-air75he's interface 1 (the one OpenRGB expects). */
export const CUSTOM_USAGE_PAGE = 0xff60
/** Interface 1 of the stock firmware uses usage page Generic Desktop / usage 0. */
export const STOCK_USAGE_PAGE = 0x0001
/** NuPhy bootloader interface. */
export const IAP_USAGE_PAGE = 0xff00

export type DeviceKind = 'custom' | 'stock' | 'bootloader' | 'unknown'

/** `navigator.hid.requestDevice` filters covering the keyboard's three modes. */
export const HID_FILTERS: HIDDeviceFilter[] = [
  { vendorId: VENDOR_ID, productId: PRODUCT_ID_APP, usagePage: CUSTOM_USAGE_PAGE, usage: 0x61 },
  { vendorId: VENDOR_ID, productId: PRODUCT_ID_APP, usagePage: STOCK_USAGE_PAGE, usage: 0x00 },
  { vendorId: VENDOR_ID, productId: PRODUCT_ID_IAP },
]

export function deviceKind(device: HIDDevice): DeviceKind {
  if (device.vendorId !== VENDOR_ID) return 'unknown'
  if (device.productId === PRODUCT_ID_IAP) return 'bootloader'
  if (device.productId !== PRODUCT_ID_APP) return 'unknown'
  if (hasUsagePage(device, CUSTOM_USAGE_PAGE)) return 'custom'
  if (device.collections.some((c) => c.usagePage === STOCK_USAGE_PAGE && c.usage === 0x00)) return 'stock'
  return 'unknown'
}

/** Configuration protocol version this client speaks. */
export const PROTOCOL_VERSION = 2

export interface DeviceInfo {
  protocol: number
  firmwareVersion: string
  keys: number
  layers: number
  leds: number
  modes: number
  socdPairs: number
}

/** Firmware depth scale: 0 = at rest, 250 = bottomed out. */
export const DEPTH_FULL = 250
/** Total switch travel (the Air75 HE's magnetic Gateron switches). */
export const TRAVEL_MM = 3.5

export const unitsToMm = (units: number): number => (units / DEPTH_FULL) * TRAVEL_MM
export const mmToUnits = (mm: number): number => Math.round((mm / TRAVEL_MM) * DEPTH_FULL)

export const KEY_FLAG_RAPID_TRIGGER = 1 << 0
export const KEY_FLAG_RT_CONTINUOUS = 1 << 1

/** Analog settings of a key (in 0..250 units). */
export interface KeySettings {
  actuation: number
  rapidTrigger: boolean
  /** Continuous RT: re-arms at any depth, not only past the actuation point. */
  continuous: boolean
  rtPress: number
  rtRelease: number
}

export const DEFAULT_KEY_SETTINGS: KeySettings = {
  actuation: 100,
  rapidTrigger: false,
  continuous: false,
  rtPress: 15,
  rtRelease: 15,
}

/** Snap Tap pair (key indices). */
export type SocdPair = readonly [number, number]

export interface ModeState {
  index: number
  name: string
  gameMode: boolean
  /** Global lighting brightness, 0..255. */
  brightness: number
}

export interface LayerState {
  /** Default layer (0 or the one set with `DF`). */
  defaultLayer: number
  /** Bitmap of active layers. */
  mask: number
  /** 3-position switch position (0 left, 1 middle, 2 right). */
  switchPosition: number
  /** Active mode (the switch's, unless another was picked from the web or a key). */
  mode: number
}

export interface CalibrationState {
  active: boolean
  /** Keys that have bottomed out during calibration. */
  done: boolean[]
}

/** Color mode: `precise` = gamma + calibrated white balance; `bright` = no correction. */
export type ColorMode = 'precise' | 'bright'

/** Key lighting effect. */
export interface KeyLighting {
  mode: number
  hue: number
  saturation: number
  /** Effect brightness (global brightness lives in the mode). */
  value: number
  speed: number
  /** Reversed direction (directional effects). */
  reverse: boolean
  /** Multicolor instead of the chosen color. */
  rainbow: boolean
}

/** Side bar lighting effect. */
export interface SideLighting {
  mode: number
  hue: number
  saturation: number
  /** Brightness of the bars' color (0 = off). */
  value: number
  speed: number
  /** Multicolor instead of the chosen color. */
  rainbow: boolean
}

export interface Lighting {
  key: KeyLighting
  side: SideLighting
}

/** Which settings each effect supports. */
export interface EffectInfo<Id extends string> {
  id: Id
  mode: number
  color: boolean
  speed: boolean
  direction: boolean
}

const fx = <Id extends string>(id: Id, mode: number, color: boolean, speed: boolean, direction = false): EffectInfo<Id> => ({ id, mode, color, speed, direction })

/** Key effects, in display order. */
export const KEY_EFFECTS = [
  fx('spectrum', 1, false, true, true),
  fx('staircase', 2, true, false),
  fx('static', 3, true, false),
  fx('breathing', 4, true, true),
  fx('hundredFlowers', 5, false, true),
  fx('custom', 0, false, false),
  fx('wave', 6, true, true, true),
  fx('upDownWave', 7, true, true, true),
  fx('fountain', 8, true, true, true),
  fx('galaxy', 9, true, true),
  fx('rotation', 10, true, true, true),
  fx('tide', 11, true, true),
  fx('seaWave', 12, true, true),
  fx('ripple', 13, true, true),
  fx('constantRipple', 14, true, true),
  fx('singlePoint', 15, true, true),
  fx('grid', 16, true, true),
  fx('piano', 17, true, true),
  fx('flowingLight', 18, true, true),
  fx('fallingRain', 19, true, true),
  fx('waveBand', 22, true, true),
  fx('starry', 20, true, true),
  fx('firework', 21, true, true),
] as const

export type KeyEffectId = (typeof KEY_EFFECTS)[number]['id']

/** OpenRGB sends colors LED by LED. */
export const KEY_MODE_DIRECT = 0xff
export const KEY_MODE_CUSTOM = 0

/** Side bar effects. */
export const SIDE_EFFECTS = [fx('flowingLight', 0, true, true), fx('neon', 1, false, true), fx('static', 2, true, false), fx('breathe', 3, true, true), fx('off', 4, false, false)] as const

export type SideEffectId = (typeof SIDE_EFFECTS)[number]['id']

const CMD = {
  getInfo: 0x40,
  getKeymap: 0x41,
  setKeymap: 0x42,
  getPressed: 0x43,
  getDepth: 0x44,
  getKeySettings: 0x45,
  setKeySettings: 0x46,
  save: 0x47,
  resetDefaults: 0x48,
  getSocd: 0x49,
  setSocd: 0x4a,
  getMode: 0x4b,
  setMode: 0x4c,
  setOptions: 0x4d,
  calibration: 0x4e,
  getLayerState: 0x4f,
  setHidMute: 0x50,
  colorCal: 0x51,
  lighting: 0x52,
  customColors: 0x53,
  ledFrame: 0x55,
} as const

const KEYMAP_CHUNK = 29
const DEPTH_CHUNK = 30
const SETTINGS_CHUNK = 15
const NAME_LEN = 12
const CUSTOM_CHUNK = 19
const LED_FRAME_CHUNK = 20

function parseLighting(r: Uint8Array): Lighting {
  return {
    key: { mode: r[1], hue: r[2], saturation: r[3], value: r[4], speed: r[5], reverse: (r[6] & 1) !== 0, rainbow: (r[6] & 2) !== 0 },
    side: { mode: r[7], hue: r[8], saturation: r[9], value: r[12], speed: r[10], rainbow: r[11] !== 0 },
  }
}

export class DeviceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeviceError'
  }
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function encodeSettings(s: KeySettings): number[] {
  const flags = (s.rapidTrigger ? KEY_FLAG_RAPID_TRIGGER : 0) | (s.continuous ? KEY_FLAG_RT_CONTINUOUS : 0)
  return [s.actuation, flags, s.rtPress, s.rtRelease]
}

/** Keyboard running open-air75he. */
export class Air75Device {
  readonly channel: HidChannel

  constructor(device: HIDDevice) {
    this.channel = new HidChannel(device)
  }

  get hid(): HIDDevice {
    return this.channel.device
  }

  open(): Promise<void> {
    return this.channel.open()
  }

  close(): Promise<void> {
    return this.channel.close()
  }

  async getInfo(): Promise<DeviceInfo> {
    const r = await this.channel.request([CMD.getInfo])
    return {
      protocol: r[1],
      firmwareVersion: `${r[2]}.${r[3]}.${r[4]}`,
      keys: r[5],
      layers: r[6],
      leds: r[7],
      modes: r[8],
      socdPairs: r[9],
    }
  }

  async getKeymap(layer: number, keys: number): Promise<number[]> {
    const codes: number[] = []
    for (let start = 0; start < keys; start += KEYMAP_CHUNK) {
      const r = await this.channel.request([CMD.getKeymap, layer, start, Math.min(KEYMAP_CHUNK, keys - start)])
      const count = r[3]
      for (let k = 0; k < count; k++) codes.push(r[4 + 2 * k] | (r[5 + 2 * k] << 8))
    }
    return codes
  }

  async setKeymap(layer: number, codes: readonly number[]): Promise<void> {
    for (let start = 0; start < codes.length; start += KEYMAP_CHUNK) {
      const chunk = codes.slice(start, start + KEYMAP_CHUNK)
      const payload = [CMD.setKeymap, layer, start, chunk.length]
      for (const c of chunk) payload.push(c & 0xff, (c >> 8) & 0xff)
      const r = await this.channel.request(payload)
      if (r[1] !== 0) throw new DeviceError(`The keyboard rejected the keymap (layer ${layer}, from ${start})`)
    }
  }

  async setKey(layer: number, index: number, code: number): Promise<void> {
    const r = await this.channel.request([CMD.setKeymap, layer, index, 1, code & 0xff, (code >> 8) & 0xff])
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected key ${index}`)
  }

  async getPressed(keys: number): Promise<boolean[]> {
    const r = await this.channel.request([CMD.getPressed])
    return Array.from({ length: keys }, (_, i) => (r[1 + (i >> 3)] & (1 << (i & 7))) !== 0)
  }

  /** Depth of each key in thousandths of full travel (0..1000). */
  async getDepths(keys: number): Promise<number[]> {
    const depths: number[] = []
    for (let start = 0; start < keys; start += DEPTH_CHUNK) {
      const r = await this.channel.request([CMD.getDepth, start, Math.min(DEPTH_CHUNK, keys - start)], 300)
      const count = r[2]
      for (let k = 0; k < count; k++) depths.push(r[3 + 2 * k] | (r[4 + 2 * k] << 8))
    }
    return depths
  }

  async getKeySettings(keys: number): Promise<KeySettings[]> {
    const out: KeySettings[] = []
    for (let start = 0; start < keys; start += SETTINGS_CHUNK) {
      const r = await this.channel.request([CMD.getKeySettings, start, Math.min(SETTINGS_CHUNK, keys - start)])
      const count = r[2]
      for (let k = 0; k < count; k++) {
        const o = 3 + 4 * k
        out.push({
          actuation: r[o],
          rapidTrigger: (r[o + 1] & KEY_FLAG_RAPID_TRIGGER) !== 0,
          continuous: (r[o + 1] & KEY_FLAG_RT_CONTINUOUS) !== 0,
          rtPress: r[o + 2],
          rtRelease: r[o + 3],
        })
      }
    }
    return out
  }

  /** Updates the given keys' settings (index → settings), batching consecutive keys. */
  async setKeySettings(changes: ReadonlyMap<number, KeySettings>): Promise<void> {
    const indices = [...changes.keys()].sort((a, b) => a - b)
    let i = 0
    while (i < indices.length) {
      const start = indices[i]
      const run: KeySettings[] = []
      while (i < indices.length && indices[i] === start + run.length && run.length < SETTINGS_CHUNK) {
        run.push(changes.get(indices[i]) as KeySettings)
        i++
      }
      const r = await this.channel.request([CMD.setKeySettings, start, run.length, ...run.flatMap(encodeSettings)])
      if (r[1] !== 0) throw new DeviceError(`The keyboard rejected the key settings (from key ${start})`)
    }
  }

  async getSocd(): Promise<SocdPair[]> {
    const r = await this.channel.request([CMD.getSocd])
    const pairs: SocdPair[] = []
    for (let k = 0; k < r[1]; k++) {
      const a = r[2 + 2 * k]
      const b = r[3 + 2 * k]
      if (a !== 0xff && b !== 0xff) pairs.push([a, b])
    }
    return pairs
  }

  async setSocd(pairs: readonly SocdPair[]): Promise<void> {
    const r = await this.channel.request([CMD.setSocd, pairs.length, ...pairs.flat()])
    if (r[1] !== 0) throw new DeviceError('The keyboard rejected the Snap Tap pairs')
  }

  async getMode(): Promise<ModeState> {
    const r = await this.channel.request([CMD.getMode])
    const nameBytes = r.slice(4, 4 + NAME_LEN)
    const end = nameBytes.indexOf(0)
    return {
      index: r[1],
      gameMode: r[2] !== 0,
      brightness: r[3],
      name: decoder.decode(end >= 0 ? nameBytes.slice(0, end) : nameBytes),
    }
  }

  /** Activates a mode until the switch is moved. */
  async setMode(index: number): Promise<void> {
    const r = await this.channel.request([CMD.setMode, index], 3000)
    if (r[1] !== 0) throw new DeviceError(`Invalid mode: ${index}`)
  }

  async setOptions(o: { gameMode: boolean; brightness: number; name?: string }): Promise<void> {
    const payload = [CMD.setOptions, o.gameMode ? 1 : 0, o.brightness]
    if (o.name !== undefined) {
      const name = new Uint8Array(NAME_LEN)
      name.set(encoder.encode(o.name.trim() || ' ').slice(0, NAME_LEN))
      payload.push(...name)
    }
    const r = await this.channel.request(payload)
    if (r[1] !== 0) throw new DeviceError('The keyboard rejected the options')
  }

  /** 0 = status, 1 = start, 2 = finish and save, 3 = factory reset. */
  async calibration(action: 0 | 1 | 2 | 3, keys: number): Promise<CalibrationState> {
    const r = await this.channel.request([CMD.calibration, action], 2000)
    return {
      active: r[1] !== 0,
      done: Array.from({ length: keys }, (_, i) => (r[2 + (i >> 3)] & (1 << (i & 7))) !== 0),
    }
  }

  async getLayerState(): Promise<LayerState> {
    const r = await this.channel.request([CMD.getLayerState], 300)
    return { defaultLayer: r[1], mask: r[2], switchPosition: r[3], mode: r[4] }
  }

  async getColorMode(): Promise<ColorMode> {
    const r = await this.channel.request([CMD.colorCal, 0])
    return r[4] !== 0 ? 'precise' : 'bright'
  }

  /** Changes the color mode (applies immediately; persisted by `save`), keeping the calibration. */
  async setColorMode(mode: ColorMode): Promise<void> {
    const r = await this.channel.request([CMD.colorCal, 0])
    await this.channel.request([CMD.colorCal, 1, r[1], r[2], r[3], mode === 'precise' ? 1 : 0, r[5], r[6], r[7]])
  }

  /** Stops sending keys to the host for 1.5 s; must be renewed while capturing keys. */
  async setHidMute(on: boolean): Promise<void> {
    await this.channel.request([CMD.setHidMute, on ? 1 : 0], 300)
  }

  async save(): Promise<void> {
    await this.channel.request([CMD.save], 2000)
  }

  async resetDefaults(): Promise<void> {
    await this.channel.request([CMD.resetDefaults], 2000)
  }

  async getLighting(): Promise<Lighting> {
    return parseLighting(await this.channel.request([CMD.lighting, 0]))
  }

  async setLighting(l: Lighting): Promise<void> {
    const k = l.key
    const s = l.side
    const dir = (k.reverse ? 1 : 0) | (k.rainbow ? 2 : 0)
    await this.channel.request([CMD.lighting, 1, k.mode, k.hue, k.saturation, k.value, k.speed, dir, s.mode, s.hue, s.saturation, s.speed, s.rainbow ? 1 : 0, s.value])
  }

  /** Per-key colors of the Custom effect (`[r, g, b]` per key). */
  async getCustomColors(keys: number): Promise<[number, number, number][]> {
    const out: [number, number, number][] = []
    for (let start = 0; start < keys; start += CUSTOM_CHUNK) {
      const r = await this.channel.request([CMD.customColors, 0, start, Math.min(CUSTOM_CHUNK, keys - start)])
      for (let k = 0; k < r[2]; k++) out.push([r[3 + 3 * k], r[4 + 3 * k], r[5 + 3 * k]])
    }
    return out
  }

  /** Updates the given keys' colors (index → color), batching consecutive keys. */
  async setCustomColors(changes: ReadonlyMap<number, readonly [number, number, number]>): Promise<void> {
    const indices = [...changes.keys()].sort((a, b) => a - b)
    let i = 0
    while (i < indices.length) {
      const start = indices[i]
      const run: number[] = []
      while (i < indices.length && indices[i] === start + run.length / 3 && run.length / 3 < CUSTOM_CHUNK) {
        run.push(...(changes.get(indices[i]) as readonly number[]))
        i++
      }
      await this.channel.request([CMD.customColors, 1, start, run.length / 3, ...run])
    }
  }

  /**
   * Colors of the last frame sent to the LEDs (for the live preview). If the chunks come from
   * different frames, retries once to avoid showing a torn frame.
   */
  async getLedColors(leds: number): Promise<[number, number, number][]> {
    for (let attempt = 0; ; attempt++) {
      const out: [number, number, number][] = []
      const frames = new Set<number>()
      for (let start = 0; start < leds; start += LED_FRAME_CHUNK) {
        const count = Math.min(LED_FRAME_CHUNK, leds - start)
        const r = await this.channel.request([CMD.ledFrame, start, count], 300)
        frames.add(r[3])
        for (let k = 0; k < r[2]; k++) out.push([r[4 + 3 * k], r[5 + 3 * k], r[6 + 3 * k]])
      }
      if (frames.size === 1 || attempt >= 1) return out
    }
  }
}

/** Asks the keyboard (open-air75he or stock firmware) to enter update mode. */
export async function requestBootloader(device: HIDDevice): Promise<void> {
  const channel = new HidChannel(device)
  await channel.open()
  await channel.send([0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01])
  await channel.close().catch(() => undefined)
}
