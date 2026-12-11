import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KC_NO, KC_TRNS, KEY_LAYOUT, isBindable } from '@open-air75he/protocol'
import { toaster } from '../components/ui/toaster-store'
import { useKeyboardSelect } from '../state/keyboardContext'
import { resolveKey } from './keys'

export const keyLabel = (i: number) => KEY_LAYOUT[i]?.label || KEY_LAYOUT[i]?.name || `#${i}`
export const isModifier = (code: number) => code >= 0xe0 && code <= 0xe7
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Reports a change the keyboard rejected. */
export function useSaveError() {
  const { t } = useTranslation()
  return (e: unknown) => {
    toaster.create({ type: 'error', title: t('advanced.saveError'), description: errorText(e) })
  }
}

/** A key of the layer that has an advanced function, and the slot it uses. */
export interface Entry {
  key: number
  slot: number
}

/**
 * Keys of `layer` whose keycode is one of a function's slots (`slotOf`), how many slots are in
 * use on any layer and the first free one.
 */
export function useLayerSlots(layer: number, slotOf: (code: number) => number | null, max: number) {
  const keymaps = useKeyboardSelect((k) => k.keymaps)
  const entries = useMemo<Entry[]>(
    () =>
      (keymaps[layer] ?? []).flatMap((code, key) => {
        const slot = slotOf(code)
        return slot !== null && slot < max ? [{ key, slot }] : []
      }),
    [keymaps, layer, max, slotOf],
  )
  const used = useMemo(() => new Set(keymaps.flatMap((codes) => codes.flatMap((c) => slotOf(c) ?? []))), [keymaps, slotOf])
  const free = Array.from({ length: max }, (_, i) => i).find((i) => !used.has(i))
  /** What the key sends now on this layer, if another key can send it (else 0). */
  const codeAt = (key: number) => {
    const code = resolveKey(keymaps, (2 << layer) - 1, key).code
    return isBindable(code) ? code : 0
  }
  return { entries, used: used.size, free, codeAt }
}

/** Keycode a key goes back to when its function is removed: what it sent, or nothing. */
export const restored = (code: number, layer: number) => code || (layer === 0 ? KC_NO : KC_TRNS)

/** Layer and selected key of a per-layer function page. */
export function useLayerSelection() {
  const [layer, setLayer] = useState(0)
  const [selectedKey, setSelectedKey] = useState<number | null>(null)
  const selectLayer = (l: number) => {
    setLayer(l)
    setSelectedKey(null)
  }
  return { layer, selectLayer, selectedKey, select: setSelectedKey }
}

