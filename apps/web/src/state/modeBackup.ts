import type { Air75Device, DeviceInfo } from '@open-air75he/protocol'
import { modeFileOf, type ModeFile } from '../app/modeFile'
import { readMode } from './keyboardData'
import { modePatch, sendPatch } from './patch'

/**
 * Modes carried across a firmware update. A new firmware may store them in another format, and
 * what it cannot read goes back to factory settings; so the modes are read before flashing, in
 * the format of mode files, and written back the next time the keyboard connects.
 *
 * Macros, routines and calibration are not included: they have their own storage, which updates
 * leave alone.
 */
let pending: ModeFile[] | null = null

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

/** Reads every mode and keeps it for `restoreModes`. Without a backup, the update still goes on. */
export async function backupModes(api: Air75Device, info: DeviceInfo): Promise<void> {
  pending = null
  const modes: ModeFile[] = []
  try {
    await forEachMode(api, info.modes, async () => {
      modes.push(modeFileOf(await readMode(api, info)))
    })
    pending = modes
  } catch {
    // Nothing to restore: the new firmware keeps what it can read.
  }
}

/** Forgets the backup (the update did not happen). */
export function dropBackup() {
  pending = null
}

/**
 * Writes back the modes read before the update, if any, and saves them. Returns whether there
 * were modes to restore; throws if the keyboard rejected them.
 */
export async function restoreModes(api: Air75Device, info: DeviceInfo): Promise<boolean> {
  const modes = pending
  pending = null
  if (!modes) return false
  await forEachMode(api, Math.min(modes.length, info.modes), async (i) => {
    await sendPatch(api, modePatch(modes[i], info), { info, keymaps: modes[i].keymaps })
    await api.save()
  })
  return true
}
