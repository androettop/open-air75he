import { useCallback, useEffect, useRef, useState } from 'react'
import { emptyRoutine, fromRoutine, toRoutine, type EdRoutine } from '../app/routineModel'
import { useKeyboardSelect } from './keyboardContext'
import type { SaveStatus } from './useMacroDraft'

/** Delay after the last edit before writing the routine to the keyboard. */
const SAVE_MS = 900

/**
 * The routine being edited: loaded when the slot changes, autosaved shortly after each edit
 * (`onSaved` gets the slot), and saved before switching slot or leaving the page.
 */
export function useRoutineDraft(slot: number, onSaved: (slot: number) => void) {
  const api = useKeyboardSelect((k) => k.api)
  const [draft, setDraft] = useState<{ slot: number; routine: EdRoutine; stored: boolean } | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const pending = useRef<{ slot: number; routine: EdRoutine } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const saved = useRef(onSaved)
  useEffect(() => {
    saved.current = onSaved
  }, [onSaved])

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const p = pending.current
    if (!p || !api) return
    pending.current = null
    setStatus('saving')
    try {
      await api.setRoutine(p.slot, toRoutine(p.routine))
      setStatus('saved')
      setError(null)
      saved.current(p.slot)
    } catch (e) {
      setStatus('error')
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [api])

  useEffect(() => {
    if (!api) return
    let cancelled = false
    void (async () => {
      await flush()
      const r = await api.getRoutine(slot).catch(() => null)
      if (!cancelled) {
        setDraft({ slot, routine: r ? fromRoutine(r) : emptyRoutine(), stored: r !== null })
        setStatus('idle')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api, slot, flush])

  useEffect(() => () => void flush(), [flush])

  const update = useCallback(
    (next: EdRoutine) => {
      setDraft({ slot, routine: next, stored: true })
      pending.current = { slot, routine: next }
      setStatus('idle')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), SAVE_MS)
    },
    [slot, flush],
  )

  /**
   * Shows `next` without saving it (drops a pending save): after deleting the routine, or after
   * writing one straight to the keyboard (`stored`).
   */
  const replace = useCallback(
    (next: EdRoutine, stored = false) => {
      clearTimeout(timer.current)
      pending.current = null
      setDraft({ slot, routine: next, stored })
      setStatus('idle')
    },
    [slot],
  )

  const current = draft?.slot === slot ? draft : null
  return { routine: current?.routine ?? null, stored: current?.stored ?? false, update, replace, flush, status, error }
}
