import { useCallback, useEffect, useRef, useState } from 'react'
import type { Macro } from '@open-air75he/protocol'
import { EMPTY_MACRO } from '../app/macroFile'
import { useKeyboardSelect } from './keyboardContext'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/** Delay after the last edit before writing the macro to the keyboard. */
const SAVE_MS = 900

/**
 * The macro being edited: loaded from the keyboard when the slot changes, autosaved shortly after
 * each edit, and saved right away before switching slot or leaving the page.
 */
export function useMacroDraft(slot: number) {
  const api = useKeyboardSelect((k) => k.api)
  const saveMacro = useKeyboardSelect((k) => k.saveMacro)
  const [draft, setDraft] = useState<{ slot: number; macro: Macro } | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  /** Unsaved edit (slot and macro), kept outside React so a flush always sees the latest. */
  const pending = useRef<{ slot: number; macro: Macro } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const p = pending.current
    if (!p) return
    pending.current = null
    setStatus('saving')
    try {
      await saveMacro(p.slot, p.macro)
      setStatus('saved')
      setError(null)
    } catch (e) {
      setStatus('error')
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [saveMacro])

  // Load the slot (after saving the previous one).
  useEffect(() => {
    if (!api) return
    let cancelled = false
    void (async () => {
      await flush()
      const m = await api.getMacro(slot).catch(() => null)
      if (!cancelled) {
        setDraft({ slot, macro: m ?? EMPTY_MACRO })
        setStatus('idle')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api, slot, flush])

  // Leaving the page saves what is pending.
  useEffect(() => () => void flush(), [flush])

  const update = useCallback(
    (next: Macro) => {
      setDraft({ slot, macro: next })
      pending.current = { slot, macro: next }
      setStatus('idle')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), SAVE_MS)
    },
    [slot, flush],
  )

  /** Shows `next` without saving it (and drops a pending save), e.g. after deleting the macro. */
  const replace = useCallback(
    (next: Macro) => {
      clearTimeout(timer.current)
      pending.current = null
      setDraft({ slot, macro: next })
      setStatus('idle')
    },
    [slot],
  )

  const macro = draft?.slot === slot ? draft.macro : null
  return { macro, update, replace, flush, status, error }
}
