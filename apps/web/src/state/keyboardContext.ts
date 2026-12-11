import { createContext, useContext, useSyncExternalStore } from 'react'
import type { ModeFile } from '../app/modeFile'
import type { History } from './history'
import type { Patch } from './patch'
import type { Air75Device, ColorMode, DeviceInfo, DeviceKind, Dks, ModTap, GamepadSettings, GamepadStatus, KeySettings, Lighting, Macro, MacroSummary, ModeState, SocdPair } from '@open-air75he/protocol'

type ConnectionStatus = 'idle' | 'connecting' | 'ready' | 'error'

/** Everything a mode holds, as read from the keyboard. */
export type ModeData = { [K in 'mode' | 'lighting']: NonNullable<KeyboardState[K]> } & Pick<KeyboardState, 'keymaps' | 'keySettings' | 'socd' | 'dks' | 'modTaps' | 'toggleKeys' | 'customColors'>

export interface KeyboardState {
  status: ConnectionStatus
  error: string | null
  /** Selected HID device (any mode). */
  device: HIDDevice | null
  /** A keyboard simulated in the page (demo mode), not a real one. */
  demo: boolean
  kind: DeviceKind | null
  /** open-air75he client (only when `kind === 'custom'`). */
  api: Air75Device | null
  info: DeviceInfo | null
  mode: ModeState | null
  /** Keymap per layer (key index → keycode). */
  keymaps: number[][]
  /** Per-key actuation and Rapid Trigger. */
  keySettings: KeySettings[]
  socd: SocdPair[]
  /** Dynamic keystroke keys. */
  /** Dynamic keystrokes of the mode, one per slot (none on firmware without them). */
  dks: Dks[]
  /** Mod taps and toggle keys (keycodes) of the mode, one per slot. */
  modTaps: ModTap[]
  toggleKeys: number[]
  lighting: Lighting | null
  /** Per-key colors of the Custom effect. */
  customColors: [number, number, number][]
  /** LED color mode (global, not per mode). */
  colorMode: ColorMode | null
  /** Changes not yet persisted to the keyboard's flash (autosaved after ~1 s). */
  unsaved: boolean
  /** The firmware speaks a different protocol version and needs updating. */
  outdated: boolean
  /** Macro slots (null = empty); shared by all modes. */
  macros: (MacroSummary | null)[]
  /** Gamepad settings (shared by all modes). */
  gamepad: GamepadStatus | null
  /** The keyboard is restarting (to change its USB interfaces) and will reconnect by itself. */
  restarting: boolean
}

export interface ModeOptions {
  gameMode: boolean
  snapTap: boolean
  brightness: number
  name?: string
}

export interface ChangeOptions {
  /**
   * History group. Changes with the same explicit group merge into one undo step regardless of
   * time (use one id per gesture, e.g. `paint:${stroke}`). Without it, consecutive changes to the
   * same target and fields merge when they are less than 600 ms apart (a dragged slider).
   */
  group?: string
}

interface KeyboardActions {
  connect: () => Promise<void>
  /** Connects to the keyboard with open-air75he the browser already allows (no click). */
  reconnect: () => Promise<boolean>
  /** Uses a simulated keyboard (no hardware, nothing is saved). */
  startDemo: () => Promise<void>
  disconnect: () => Promise<void>
  reload: () => Promise<void>
  setKey: (layer: number, index: number, code: number, opts?: ChangeOptions) => Promise<void>
  setLayer: (layer: number, codes: readonly number[], opts?: ChangeOptions) => Promise<void>
  setKeySettings: (changes: ReadonlyMap<number, KeySettings>, opts?: ChangeOptions) => Promise<void>
  setSocd: (pairs: readonly SocdPair[], opts?: ChangeOptions) => Promise<void>
  setLighting: (l: Lighting, opts?: ChangeOptions) => Promise<void>
  setCustomColors: (changes: ReadonlyMap<number, readonly [number, number, number]>, opts?: ChangeOptions) => Promise<void>
  setColorMode: (m: ColorMode, opts?: ChangeOptions) => Promise<void>
  /** Changes some of the mode options (the rest keep their value). */
  setOptions: (o: Partial<ModeOptions>, opts?: ChangeOptions) => Promise<void>
  switchMode: (index: number) => Promise<void>
  /** Re-reads the mode if the keyboard switched to another one (e.g. the switch moved). */
  syncMode: (index: number) => Promise<void>
  /** Saves now (normally unnecessary: changes autosave). */
  save: () => Promise<void>
  /** Applies a mode imported from a file. */
  importMode: (p: ModeFile) => Promise<void>
  resetDefaults: () => Promise<void>
  /** Re-reads the active mode (after a key changed a setting). */
  refreshMode: () => Promise<void>
  /** Stores a macro in a slot. */
  saveMacro: (slot: number, macro: Macro) => Promise<void>
  deleteMacro: (slot: number) => Promise<void>
  /** Applies and saves the gamepad settings (interface changes wait for `restartKeyboard`). */
  setGamepad: (s: GamepadSettings) => Promise<void>
  /** Re-reads macros (names) after they become available, e.g. unlocked. */
  refreshShared: () => Promise<void>
  /** Restarts the keyboard to apply new USB interfaces; reconnects when it comes back. */
  restartKeyboard: () => Promise<void>
  /** Drops the current device (e.g. when entering update mode). */
  release: () => Promise<void>
  /** Applies any combination of edits as one change (and one undo step). */
  change: (patch: Patch, opts?: ChangeOptions) => Promise<void>
  undo: () => Promise<void>
  redo: () => Promise<void>
  /** Undo/redo stacks (subscribe with `useHistoryState`). */
  history: History
}

export type KeyboardContextValue = KeyboardState & KeyboardActions

/**
 * The provider publishes its value through a store (the context itself never changes), so a
 * component re-renders only for what it reads: `useKeyboard()` for everything, or
 * `useKeyboardSelect()` for one value.
 */
export class KeyboardStore {
  private listeners = new Set<() => void>()

  private value: KeyboardContextValue

  constructor(value: KeyboardContextValue) {
    this.value = value
  }

  get = () => this.value

  set(value: KeyboardContextValue) {
    if (value === this.value) return
    this.value = value
    for (const l of this.listeners) l()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

export const KeyboardContext = createContext<KeyboardStore | null>(null)

function useStore(): KeyboardStore {
  const store = useContext(KeyboardContext)
  if (!store) throw new Error('useKeyboard() must be used within <KeyboardProvider>')
  return store
}

/** The whole keyboard state and actions (re-renders on every change). */
export function useKeyboard(): KeyboardContextValue {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, store.get)
}

/**
 * One value of the keyboard state; re-renders only when it changes. `select` must return a
 * primitive or a reference kept by the state (e.g. `k => k.api`), not a new object.
 */
export function useKeyboardSelect<T>(select: (k: KeyboardContextValue) => T): T {
  const store = useStore()
  return useSyncExternalStore(store.subscribe, () => select(store.get()))
}
