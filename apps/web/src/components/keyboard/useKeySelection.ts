import { useCallback, useRef, useState } from 'react'
import type { KeyGesture } from './KeyboardView'

export type KeySet = ReadonlySet<number>

/**
 * Multi-key selection driven by key gestures (use with `drag`): pointerdown toggles a key and
 * dragging applies the same action to every key crossed (starting on an unselected key selects,
 * on a selected one deselects).
 */
export function useKeySelection(onChange?: (next: KeySet, prev: KeySet) => void) {
  const [selection, setState] = useState<KeySet>(() => new Set())
  // Several gestures can arrive before a re-render: always build on the latest selection.
  const latest = useRef<KeySet>(selection)
  const adding = useRef(true)

  const setSelection = useCallback(
    (next: KeySet) => {
      const prev = latest.current
      latest.current = next
      setState(next)
      onChange?.(next, prev)
    },
    [onChange],
  )

  const onKeyGesture = useCallback(
    (g: KeyGesture) => {
      if (g.phase === 'end') return
      if (g.phase === 'start') adding.current = !latest.current.has(g.index)
      if (latest.current.has(g.index) === adding.current) return
      const next = new Set(latest.current)
      if (adding.current) next.add(g.index)
      else next.delete(g.index)
      setSelection(next)
    },
    [setSelection],
  )

  return { selection, setSelection, onKeyGesture }
}
