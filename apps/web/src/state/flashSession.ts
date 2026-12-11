import { useSyncExternalStore } from 'react'
import { PRODUCT_ID_IAP, VENDOR_ID, deviceKind, flashImage, requestBootloader, type DeviceKind, type FlashProgress, type ImageCheck } from '@open-air75he/protocol'
import { armBackup, dropBackup } from './configBackup'

/**
 * Firmware flashing session. Lives outside React and the connection: entering update mode makes the
 * keyboard disconnect and reappear as a different device, and flashing (and the Firmware page) must
 * survive that switch.
 */

export interface ChosenImage {
  name: string
  bytes: Uint8Array
  check: ImageCheck
}

/**
 * `ready`: the update wizard is open, not started. `backup`: reading the configuration to keep.
 * `authorize`: the browser needs permission (a user click) for the keyboard in update mode.
 * `done`: written; the keyboard restarts with the new firmware and is connected again from the
 * wizard.
 */
type FlashPhase = 'idle' | 'ready' | 'backup' | 'entering' | 'authorize' | 'flashing' | 'done' | 'error'

export interface FlashState {
  phase: FlashPhase
  progress: FlashProgress | null
  image: ChosenImage | null
  error: string | null
}

const IDLE: FlashState = { phase: 'idle', progress: null, image: null, error: null }

let state: FlashState = IDLE
const listeners = new Set<() => void>()

function set(patch: Partial<FlashState>) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Current state (outside React). */
export const flashSnapshot = (): FlashState => state

export function useFlashSession(): FlashState {
  return useSyncExternalStore(subscribe, () => state)
}

/** A flash is in progress: the UI must stay on the Firmware page until it ends. */
export const isFlashActive = (s: FlashState) => s.phase === 'backup' || s.phase === 'entering' || s.phase === 'authorize' || s.phase === 'flashing'

/** Opens the update wizard for `image` (nothing happens until it is started). */
export function openUpdate(image: ChosenImage) {
  if (image.check.ok && !isFlashActive(state)) set({ ...IDLE, phase: 'ready', image })
}

/** Closes the wizard. A backup not yet used is forgotten. */
export function resetFlash() {
  if (state.phase !== 'done') dropBackup()
  set(IDLE)
}

/** The update did not happen: there is nothing to write back afterwards. */
function fail(e: unknown) {
  dropBackup()
  set({ phase: 'error', error: e instanceof Error ? e.message : String(e) })
}

async function waitForBootloader(timeoutMs: number): Promise<HIDDevice | null> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const iap = (await navigator.hid.getDevices()).find((d) => deviceKind(d) === 'bootloader')
    if (iap) return iap
    await new Promise((r) => setTimeout(r, 300))
  }
  return null
}

async function flashTo(iap: HIDDevice) {
  const image = state.image
  if (!image) return
  set({ phase: 'flashing', progress: null })
  try {
    await flashImage(iap, image.bytes, (progress) => set({ progress }))
    armBackup()
    set({ phase: 'done' })
  } catch (e) {
    fail(e)
  }
}

/**
 * Flashes the wizard's image. If the keyboard is in normal mode, `prepare` runs first (the
 * backup), then it switches the keyboard to update mode (`release` drops the current connection)
 * and waits for the bootloader to appear.
 */
export async function startFlash(device: HIDDevice, kind: DeviceKind | null, release: () => Promise<void>, prepare: () => Promise<void>) {
  if (state.phase !== 'ready' || !state.image?.check.ok) return
  if (kind === 'bootloader') return flashTo(device)
  try {
    set({ phase: 'backup' })
    await prepare()
    set({ phase: 'entering' })
    await requestBootloader(device)
    await release()
  } catch (e) {
    fail(e)
    return
  }
  const iap = await waitForBootloader(8000)
  if (iap) return flashTo(iap)
  set({ phase: 'authorize' })
}

/** Requests bootloader permission (must be called from a click) and continues flashing. */
export async function authorizeFlash() {
  const [iap] = await navigator.hid.requestDevice({ filters: [{ vendorId: VENDOR_ID, productId: PRODUCT_ID_IAP }] })
  if (iap) await flashTo(iap)
}
