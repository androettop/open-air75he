import { useSyncExternalStore } from 'react'
import { ROUTINE_SLOTS, type Air75Device, type DeviceInfo, type GamepadSettings, type Macro, type Routine, type SwitchState, type TouchSlider } from '@open-air75he/protocol'
import { modeFileOf, type ModeFile } from '../app/modeFile'
import { readMode } from './keyboardData'
import { modePatch, sendPatch } from './patch'

/**
 * The configuration carried across a firmware update. A new firmware may store it in another
 * format, and what it cannot read goes back to factory settings; so it is read before flashing
 * and written back when the keyboard returns.
 *
 * - Modes and the settings shared by all of them are written back as soon as the keyboard
 *   connects.
 * - Macros and routines are written back only where the keyboard lost them, once they can be
 *   reached: encrypted, that takes the passphrase and a confirmation on the keyboard.
 *
 * Nothing is written back until the new firmware is in (`armBackup`): the keyboard that was read
 * is still connected meanwhile, on its way to update mode.
 */
interface Settings {
  modes: ModeFile[]
  switchKeys: SwitchState['keys']
  gamepad: GamepadSettings
  colorCal: number[]
  /** Calibrated travel of the keys; null on firmware that cannot read it. */
  travel: number[] | null
  /** Touch sliders; null on firmware without them. */
  sliders: (TouchSlider | null)[] | null
}

interface Shared {
  macros: (Macro | null)[]
  routines: (Routine | null)[]
}

let settings: Settings | null = null
let shared: Shared | null = null
/** The keyboard lost some of `shared`, and writing them back needs a confirmation on it. */
let waiting = false
/** The update was written: the backup is for the keyboard that comes back. */
let armed = false
const listeners = new Set<() => void>()

function setShared(next: Shared | null, wait = false) {
  shared = next
  waiting = wait
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/**
 * Macros and routines from before an update: none kept, `pending` a check against the keyboard,
 * or `waiting` for a confirmation on it to write back the ones it lost.
 */
export function useSharedBackup(): 'none' | 'pending' | 'waiting' {
  return useSyncExternalStore(subscribe, () => (!shared || !armed ? 'none' : waiting ? 'waiting' : 'pending'))
}

/** Runs `each` with every mode active, one after another, then goes back to the one that was. */
async function forEachMode(api: Air75Device, count: number, each: (index: number) => Promise<void>) {
  const { index: active } = await api.getMode()
  const visit = (i: number) => api.setMode(i).then(() => each(i))
  try {
    await Array.from({ length: count }, (_, i) => i).reduce((done, i) => done.then(() => visit(i)), Promise.resolve())
  } finally {
    await api.setMode(active)
  }
}

const slots = <T,>(count: number, read: (slot: number) => Promise<T>) => Promise.all(Array.from({ length: count }, (_, i) => read(i)))

/**
 * Reads the configuration and keeps it for after the update. `withShared`: macros and routines
 * can be read now. Without a backup, the update still goes on.
 */
export async function backupConfig(api: Air75Device, info: DeviceInfo, withShared: boolean): Promise<void> {
  dropBackup()
  try {
    const modes: ModeFile[] = []
    await forEachMode(api, info.modes, async () => {
      modes.push(modeFileOf(await readMode(api, info)))
    })
    const [{ keys: switchKeys }, { settings: gamepad }, colorCal, travel, sliders] = await Promise.all([
      api.getSwitch(),
      api.getGamepad(),
      api.getColorCal(),
      info.travel ? api.getTravel(info.keys) : null,
      info.sliders > 0 ? api.getSliders() : null,
    ])
    settings = { modes, switchKeys, gamepad, colorCal, travel, sliders }
    if (withShared) setShared({ macros: await slots(info.macros, (i) => api.getMacro(i)), routines: await slots(ROUTINE_SLOTS, (i) => api.getRoutine(i)) })
  } catch {
    // Whatever could not be read is not restored: the new firmware keeps what it can.
  }
}

/** Forgets the backup (the update did not happen). */
export function dropBackup() {
  settings = null
  armed = false
  setShared(null)
}

/** The new firmware is written: what was read is written back when the keyboard returns. */
export function armBackup() {
  armed = true
  setShared(shared, waiting)
}

/**
 * Writes back the modes and shared settings read before the update, if any, and saves them. True
 * if there were.
 */
export async function restoreSettings(api: Air75Device, info: DeviceInfo): Promise<boolean> {
  const kept = settings
  if (!kept || !armed) return false
  settings = null
  const { modes, switchKeys, gamepad, colorCal, travel, sliders } = kept
  await forEachMode(api, Math.min(modes.length, info.modes), async (i) => {
    await sendPatch(api, modePatch(modes[i], info), { info, keymaps: modes[i].keymaps })
    await api.save()
  })
  await Promise.all([
    api.setSwitch(switchKeys),
    api.setGamepad(gamepad),
    api.setColorCal(colorCal),
    travel && info.travel ? api.setTravel(travel) : null,
    sliders && info.sliders > 0 ? api.setSliders(sliders) : null,
  ])
  // The colour calibration is stored by a save.
  await api.save()
  return true
}

/**
 * Writes back the macros and routines the keyboard no longer has as they were. They must be
 * available (not locked); `open`: they can be written too. Returns what happened: nothing was
 * missing, the missing ones were restored, or they are still waiting for `open`.
 */
export async function restoreShared(api: Air75Device, info: DeviceInfo, open: boolean): Promise<'intact' | 'restored' | 'waiting'> {
  const kept = shared
  if (!kept || !armed) return 'intact'
  const [macros, routines] = await Promise.all([api.getMacroSummaries(info.macros), api.getRoutineSummaries(ROUTINE_SLOTS)])
  const lostMacros = kept.macros.flatMap((m, i) => {
    const now = macros[i]
    return m && !(now && now.name === m.name && now.stepCount === m.steps.length && now.repeat === m.repeat && now.fixedDelay === m.fixedDelay) ? [[i, m] as const] : []
  })
  const lostRoutines = kept.routines.flatMap((r, i) => {
    const now = routines[i]
    return r && !(now && now.name === r.name && now.nodeCount === r.nodes.length && now.enabled === r.enabled) ? [[i, r] as const] : []
  })
  if (lostMacros.length + lostRoutines.length > 0) {
    if (!open) {
      setShared(kept, true)
      return 'waiting'
    }
    // One at a time: the keyboard stages a single macro (and a single routine) until it is written.
    const writes = [...lostMacros.map(([i, m]) => () => api.setMacro(i, m, info.macroSteps)), ...lostRoutines.map(([i, r]) => () => api.setRoutine(i, r))]
    await writes.reduce<Promise<void>>((done, write) => done.then(write), Promise.resolve())
  }
  setShared(null)
  return lostMacros.length + lostRoutines.length > 0 ? 'restored' : 'intact'
}
