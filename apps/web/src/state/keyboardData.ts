import type { Air75Device, DeviceInfo } from '@open-air75he/protocol'
import type { KeyboardState } from './keyboardContext'

export const INITIAL: KeyboardState = {
  status: 'idle',
  error: null,
  device: null,
  demo: false,
  kind: null,
  api: null,
  info: null,
  mode: null,
  keymaps: [],
  keySettings: [],
  socd: [],
  dks: [],
  modTaps: [],
  toggleKeys: [],
  socdModes: [],
  lighting: null,
  customColors: [],
  colorMode: null,
  unsaved: false,
  outdated: false,
  macros: [],
  gamepad: null,
  restarting: false,
}

/** Delay after the last change before persisting to the keyboard's flash. */
export const AUTOSAVE_MS = 1200

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Reads the whole configuration of the active mode. */
export async function readMode(api: Air75Device, info: DeviceInfo) {
  const { keys, layers } = info
  // The HID channel queues requests, so they are sent one at a time in this order.
  const [mode, keySettings, socd, dks, modTaps, toggleKeys, socdModes, lighting, customColors, ...keymaps] = await Promise.all([
    api.getMode(),
    api.getKeySettings(keys),
    api.getSocd(),
    api.getDks(info.dksSlots),
    api.getModTaps(info.modTapSlots),
    api.getToggleKeys(info.toggleKeySlots),
    api.getSocdModes(info.socdPairs, info.pairModes),
    api.getLighting(),
    api.getCustomColors(keys),
    ...Array.from({ length: layers }, (_, layer) => api.getKeymap(layer, keys)),
  ])
  return { mode, keymaps: keymaps as number[][], keySettings, socd, dks, modTaps, toggleKeys, socdModes, lighting, customColors }
}

/** Reads what all modes share: macros and gamepad settings. */
export async function readShared(api: Air75Device, macroSlots: number) {
  const [macros, gamepad] = await Promise.all([api.getMacroSummaries(macroSlots), api.getGamepad()])
  return { macros, gamepad }
}

