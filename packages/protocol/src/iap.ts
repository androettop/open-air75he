/**
 * Firmware update through NuPhy's IAP bootloader (19f5:6f10), same as `tools/flasher`.
 * Protocol and bootloader rules: docs/BOOTLOADER.md.
 */

import { HidChannel } from './hid'

export const APP_BASE = 0x0800_5000
/** Maximum app size (assuming 256 KB of flash; the last sector holds the bootloader's marker). */
export const APP_MAX = 0x0803_f800 - APP_BASE
/** Identity block the bootloader requires before jumping to the app. */
export const ID_OFFSET = 0x0802_0000 - APP_BASE
export const ID_BLOCK = [0xf5, 0x19, 0x20, 0x61, 0x10, 0x01, 0xf5, 0x08]
/** Config byte read by the bootloader: bit0 = 1 → stay in update mode. */
export const CFG_OFFSET = 0x0802_0800 - APP_BASE

const CMD_PROM = 0x80
const CMD_ERASE = 0x81
const CMD_VERIFY = 0x82
const CMD_END = 0x83
const CMD_SUCC = 0x84
const CHUNK = 32

export type ImageIssue =
  | 'tooSmall'
  | 'tooLarge'
  | 'badStackPointer'
  | 'badResetVector'
  | 'missingConfigBlock'
  | 'updateFlagSet'
  | 'missingIdentityBlock'

export interface ImageCheck {
  ok: boolean
  errors: ImageIssue[]
  size: number
  stackPointer: number
  resetVector: number
}

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

/** Validates an app image before sending it (same rules as `tools/flasher`). */
export function checkImage(image: Uint8Array): ImageCheck {
  const errors: ImageIssue[] = []
  const sp = image.length >= 8 ? u32(image, 0) : 0
  const rv = image.length >= 8 ? u32(image, 4) : 0
  if (image.length < 8) errors.push('tooSmall')
  if (image.length > APP_MAX) errors.push('tooLarge')
  if (image.length >= 8) {
    if (sp < 0x2000_0000 || sp > 0x2010_0000) errors.push('badStackPointer')
    if ((rv & 1) === 0 || rv < APP_BASE || rv >= APP_BASE + image.length) errors.push('badResetVector')
  }
  if (image.length <= CFG_OFFSET) {
    errors.push('missingConfigBlock')
  } else {
    if ((image[CFG_OFFSET] & 1) !== 0) errors.push('updateFlagSet')
    const id = image.slice(ID_OFFSET, ID_OFFSET + ID_BLOCK.length)
    if (!ID_BLOCK.every((b, i) => id[i] === b)) errors.push('missingIdentityBlock')
  }
  return { ok: errors.length === 0, errors, size: image.length, stackPointer: sp, resetVector: rv }
}

export type FlashStage = 'erase' | 'write' | 'verify' | 'finish' | 'done'

export interface FlashProgress {
  stage: FlashStage
  /** 0..1 within the stage. */
  progress: number
}

export class FlashError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FlashError'
  }
}

const ok = (r: Uint8Array) => r[0] === 0 && r[1] === 0

/**
 * Writes `image` to a keyboard in update mode (`device` = 19f5:6f10). Finishes with `SUCC`, which
 * makes the keyboard reboot into the new firmware.
 */
export async function flashImage(
  device: HIDDevice,
  image: Uint8Array,
  onProgress: (p: FlashProgress) => void,
): Promise<void> {
  const check = checkImage(image)
  if (!check.ok) throw new FlashError(`Invalid firmware image: ${check.errors.join(', ')}`)
  // Pad to a multiple of 4 bytes.
  const padded = new Uint8Array(Math.ceil(image.length / 4) * 4)
  padded.set(image)

  const ch = new HidChannel(device)
  await ch.open()
  // Bootloader responses don't echo the command, so any first byte is accepted.
  const req = (payload: number[], timeout = 2000) => ch.request(payload, timeout, 'any')
  try {
    onProgress({ stage: 'erase', progress: 0 })
    const erase = await req([CMD_ERASE, 0x07, 0, 0, 0, 0, 0], 10_000)
    if (!ok(erase)) throw new FlashError('The bootloader could not erase the flash.')
    onProgress({ stage: 'erase', progress: 1 })

    const chunks = Math.ceil(padded.length / CHUNK)
    for (const [stage, cmd] of [
      ['write', CMD_PROM],
      ['verify', CMD_VERIFY],
    ] as const) {
      for (let i = 0; i < chunks; i++) {
        const off = i * CHUNK
        const data = padded.subarray(off, off + CHUNK)
        const pkt = [cmd, data.length, off & 0xff, (off >> 8) & 0xff, (off >> 16) & 0xff, (off >>> 24) & 0xff, ...data]
        const r = await req(pkt)
        if (!ok(r)) throw new FlashError(`${stage === 'write' ? 'Write' : 'Verify'} failed at 0x${off.toString(16)}.`)
        if (i % 64 === 0 || i === chunks - 1) onProgress({ stage, progress: (i + 1) / chunks })
      }
    }

    onProgress({ stage: 'finish', progress: 0 })
    await req([CMD_END, 2, 0, 0])
    await ch.send([CMD_SUCC, 1, 1])
    onProgress({ stage: 'done', progress: 1 })
  } finally {
    await ch.close().catch(() => undefined)
  }
}
