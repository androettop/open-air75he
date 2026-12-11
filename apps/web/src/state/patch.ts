import { EMPTY_DKS, EMPTY_MOD_TAP, type Air75Device, type ColorMode, type DeviceInfo, type Dks, type ModTap, type KeySettings, type Lighting, type SocdPair } from '@open-air75he/protocol'
import type { ModeFile } from '../app/modeFile'
import type { KeyboardState, ModeOptions } from './keyboardContext'

type RGB3 = readonly [number, number, number]

/**
 * A change to the active mode, as the new values of the fields it touches. Every edit is expressed
 * as a patch, so the history can store the values before (undo) and after (redo) of each one.
 */
export interface Patch {
  /** Keycodes by `layer:index`. */
  keymap?: ReadonlyMap<string, number>
  keySettings?: ReadonlyMap<number, KeySettings>
  customColors?: ReadonlyMap<number, RGB3>
  socd?: readonly SocdPair[]
  /** Dynamic keystrokes by slot. */
  dks?: ReadonlyMap<number, Dks>
  /** Mod taps and toggle keys (keycodes) by slot. */
  modTaps?: ReadonlyMap<number, ModTap>
  toggleKeys?: ReadonlyMap<number, number>
  lighting?: Lighting
  colorMode?: ColorMode
  options?: Required<ModeOptions>
}

export const keyId = (layer: number, index: number) => `${layer}:${index}`

const parseKeyId = (id: string) => id.split(':').map(Number) as [number, number]

/** Values `patch` would overwrite, read from `s` (the inverse patch). */
export function capture(s: KeyboardState, patch: Patch): Patch {
  const out: Patch = {}
  if (patch.keymap) {
    out.keymap = new Map(
      [...patch.keymap.keys()].map((id) => {
        const [layer, index] = parseKeyId(id)
        return [id, s.keymaps[layer]?.[index] ?? 0]
      }),
    )
  }
  if (patch.keySettings) out.keySettings = new Map([...patch.keySettings.keys()].map((i) => [i, s.keySettings[i]]))
  if (patch.customColors) out.customColors = new Map([...patch.customColors.keys()].map((i) => [i, s.customColors[i] ?? [0, 0, 0]]))
  if (patch.socd) out.socd = s.socd
  if (patch.dks) out.dks = new Map([...patch.dks.keys()].flatMap((i) => (s.dks[i] ? [[i, s.dks[i]] as const] : [])))
  if (patch.modTaps) out.modTaps = new Map([...patch.modTaps.keys()].flatMap((i) => (s.modTaps[i] ? [[i, s.modTaps[i]] as const] : [])))
  if (patch.toggleKeys) out.toggleKeys = new Map([...patch.toggleKeys.keys()].flatMap((i) => (s.toggleKeys[i] !== undefined ? [[i, s.toggleKeys[i]] as const] : [])))
  if (patch.lighting && s.lighting) out.lighting = s.lighting
  if (patch.colorMode && s.colorMode) out.colorMode = s.colorMode
  if (patch.options && s.mode) out.options = { gameMode: s.mode.gameMode, snapTap: s.mode.snapTap, brightness: s.mode.brightness, name: s.mode.name }
  return out
}

/** The patch applied to the state (the optimistic update). */
export function applyPatch(s: KeyboardState, p: Patch): KeyboardState {
  const next = { ...s }
  if (p.keymap) {
    const keymap = p.keymap
    next.keymaps = s.keymaps.map((codes, layer) => codes.map((c, i) => keymap.get(keyId(layer, i)) ?? c))
  }
  if (p.keySettings) {
    const ks = p.keySettings
    next.keySettings = s.keySettings.map((k, i) => ks.get(i) ?? k)
  }
  if (p.customColors) {
    const cc = p.customColors
    next.customColors = s.customColors.map((c, i) => {
      const v = cc.get(i)
      return v ? [v[0], v[1], v[2]] : c
    })
  }
  if (p.socd) next.socd = [...p.socd]
  if (p.dks) {
    const dks = p.dks
    next.dks = s.dks.map((d, i) => dks.get(i) ?? d)
  }
  if (p.modTaps) {
    const taps = p.modTaps
    next.modTaps = s.modTaps.map((d, i) => taps.get(i) ?? d)
  }
  if (p.toggleKeys) {
    const toggles = p.toggleKeys
    next.toggleKeys = s.toggleKeys.map((d, i) => toggles.get(i) ?? d)
  }
  if (p.lighting) next.lighting = p.lighting
  if (p.colorMode) next.colorMode = p.colorMode
  if (p.options && s.mode) next.mode = { ...s.mode, ...p.options }
  return next
}

/** Above this many keys in one layer, the whole layer is sent in one request. */
const LAYER_BATCH = 6

/** Sends the patch to the keyboard. `keymaps`: every layer with the patch applied. */
export async function sendPatch(api: Air75Device, p: Patch, { info, keymaps }: Pick<KeyboardState, 'info' | 'keymaps'>): Promise<void> {
  const jobs: Promise<void>[] = []
  if (p.keymap) {
    const byLayer = new Map<number, number[]>()
    for (const id of p.keymap.keys()) {
      const [layer, index] = parseKeyId(id)
      byLayer.set(layer, [...(byLayer.get(layer) ?? []), index])
    }
    for (const [layer, indices] of byLayer) {
      const codes = keymaps[layer] ?? []
      if (indices.length > LAYER_BATCH) jobs.push(api.setKeymap(layer, codes))
      else for (const i of indices) jobs.push(api.setKey(layer, i, codes[i] ?? 0))
    }
  }
  // The HID channel queues requests, so they are sent one at a time, in this order.
  if (p.keySettings) jobs.push(api.setKeySettings(p.keySettings))
  if (p.customColors) jobs.push(api.setCustomColors(p.customColors))
  if (p.socd) jobs.push(api.setSocd(p.socd, info?.pairModes ?? false))
  if (p.dks) for (const [slot, d] of p.dks) if (slot < (info?.dksSlots ?? 0)) jobs.push(api.setDks(slot, d))
  if (p.modTaps) for (const [slot, m] of p.modTaps) if (slot < (info?.modTapSlots ?? 0)) jobs.push(api.setModTap(slot, m))
  if (p.toggleKeys) for (const [slot, c] of p.toggleKeys) if (slot < (info?.toggleKeySlots ?? 0)) jobs.push(api.setToggleKey(slot, c))
  if (p.lighting) jobs.push(api.setLighting(p.lighting))
  if (p.colorMode) jobs.push(api.setColorMode(p.colorMode))
  if (p.options) jobs.push(api.setOptions(p.options))
  await Promise.all(jobs)
}

/** Changed sub-fields of an object, e.g. `key.hue,key.saturation`. */
function changedFields(a: object | undefined, b: object | undefined, prefix = ''): string[] {
  if (!a || !b) return [prefix || '*']
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  return Object.keys(rb).flatMap((k) => {
    const va = ra[k]
    const vb = rb[k]
    if (typeof vb === 'object' && vb !== null && !Array.isArray(vb)) return changedFields(va as object, vb, `${prefix}${k}.`)
    return va === vb ? [] : [`${prefix}${k}`]
  })
}

const short = (keys: Iterable<string | number>) => [...keys].sort().join(',')

/**
 * Send lane (see `LatestQueue`): sends to the same target replace each other while pending, so
 * changes to different keys never drop one another.
 */
export function laneOf(p: Patch): string {
  const parts: string[] = []
  if (p.keymap) parts.push(`km:${short(p.keymap.keys())}`)
  if (p.keySettings) parts.push(`ks:${short(p.keySettings.keys())}`)
  if (p.customColors) parts.push(`cc:${short(p.customColors.keys())}`)
  if (p.socd) parts.push('socd')
  if (p.dks) parts.push(`dks:${short(p.dks.keys())}`)
  if (p.modTaps) parts.push(`mt:${short(p.modTaps.keys())}`)
  if (p.toggleKeys) parts.push(`tk:${short(p.toggleKeys.keys())}`)
  if (p.lighting) parts.push('lighting')
  if (p.colorMode) parts.push('color')
  if (p.options) parts.push('options')
  return parts.join('|')
}

/** Default history group: same target and same fields (a dragged slider is one group). */
export function groupOf(p: Patch, before: Patch): string {
  const parts = [laneOf(p)]
  if (p.lighting) parts.push(short(changedFields(before.lighting, p.lighting)))
  if (p.options) parts.push(short(changedFields(before.options, p.options)))
  return parts.join('#')
}

function mergeMap<K, V>(a: ReadonlyMap<K, V> | undefined, b: ReadonlyMap<K, V> | undefined, keepA: boolean) {
  if (!a) return b
  if (!b) return a
  return keepA ? new Map([...b, ...a]) : new Map([...a, ...b])
}

/**
 * Combines two patches. With `keepFirst`, values in `a` win (merging "before" patches: the oldest
 * value is the one to restore); otherwise `b` wins (merging "after" patches).
 */
export function mergePatch(a: Patch, b: Patch, keepFirst: boolean): Patch {
  const pick = <T>(x: T | undefined, y: T | undefined) => (keepFirst ? (x ?? y) : (y ?? x))
  return {
    keymap: mergeMap(a.keymap, b.keymap, keepFirst),
    keySettings: mergeMap(a.keySettings, b.keySettings, keepFirst),
    customColors: mergeMap(a.customColors, b.customColors, keepFirst),
    socd: pick(a.socd, b.socd),
    dks: mergeMap(a.dks, b.dks, keepFirst),
    modTaps: mergeMap(a.modTaps, b.modTaps, keepFirst),
    toggleKeys: mergeMap(a.toggleKeys, b.toggleKeys, keepFirst),
    lighting: pick(a.lighting, b.lighting),
    colorMode: pick(a.colorMode, b.colorMode),
    options: pick(a.options, b.options),
  }
}

const json = (p: Patch) =>
  JSON.stringify(p, (_, v: unknown) => (v instanceof Map ? [...(v as Map<unknown, unknown>).entries()].sort() : v))

export const samePatch = (a: Patch, b: Patch) => json(a) === json(b)

/** The whole mode as a patch (import, reset). */
export function fullPatch(s: KeyboardState): Patch {
  return {
    keymap: new Map(s.keymaps.flatMap((codes, layer) => codes.map((c, i) => [keyId(layer, i), c] as const))),
    keySettings: new Map(s.keySettings.map((k, i) => [i, k])),
    customColors: new Map(s.customColors.map((c, i) => [i, c])),
    socd: s.socd,
    dks: new Map(s.dks.map((d, i) => [i, d])),
    modTaps: new Map(s.modTaps.map((d, i) => [i, d])),
    toggleKeys: new Map(s.toggleKeys.map((d, i) => [i, d])),
    lighting: s.lighting ?? undefined,
    options: s.mode ? { gameMode: s.mode.gameMode, snapTap: s.mode.snapTap, brightness: s.mode.brightness, name: s.mode.name } : undefined,
  }
}

/** A mode from a file as a patch for a keyboard: whatever the file lacks goes back to empty. */
export function modePatch(f: ModeFile, info: DeviceInfo): Patch {
  const slots = <T,>(count: number, of: (i: number) => T) => new Map(Array.from({ length: count }, (_, i) => [i, of(i)] as const))
  return {
    keymap: new Map(f.keymaps.flatMap((codes, layer) => codes.map((c, i) => [keyId(layer, i), c] as const))),
    keySettings: new Map(f.keySettings.map((k, i) => [i, k])),
    customColors: new Map(f.customColors.map((c, i) => [i, c])),
    socd: f.socd.map(([a, b], i) => ({ a, b, mode: f.socdModes?.[i] ?? 'last' })),
    dks: slots(info.dksSlots, (i) => f.dks?.[i] ?? EMPTY_DKS),
    modTaps: slots(info.modTapSlots, (i) => f.modTaps?.[i] ?? EMPTY_MOD_TAP),
    toggleKeys: slots(info.toggleKeySlots, (i) => f.toggleKeys?.[i] ?? 0),
    lighting: f.lighting,
    options: { gameMode: f.gameMode, snapTap: f.snapTap ?? true, brightness: f.brightness, name: f.name },
  }
}
