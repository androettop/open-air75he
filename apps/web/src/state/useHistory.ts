import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'
import { useKeyboardSelect } from './keyboardContext'

/** Whether there is something to undo or redo. */
export function useHistoryState(): { canUndo: boolean; canRedo: boolean } {
  const history = useKeyboardSelect((k) => k.history)
  return useSyncExternalStore(history.subscribe, history.get)
}

/** Typing in a field keeps the browser's own undo. */
function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'color', 'file'].includes(target.type)
}

/**
 * Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z and Ctrl+Y redo. Also on pages with `KeyCapture`: there the
 * Air75's own keystrokes are muted by the firmware, so shortcuts can only come from another keyboard
 * (KeyCapture's preventDefault doesn't stop this listener); the header buttons always work.
 */
export function useHistoryShortcuts(onUndo: () => void, onRedo: () => void) {
  const handle = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextField(e.target)) return
    const key = e.key.toLowerCase()
    const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.shiftKey)
    const isUndo = key === 'z' && !e.shiftKey
    if (!isUndo && !isRedo) return
    e.preventDefault()
    if (isRedo) onRedo()
    else onUndo()
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handle(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
