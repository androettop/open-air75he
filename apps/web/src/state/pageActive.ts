import { useSyncExternalStore } from 'react'

/** The page is visible and focused (otherwise the keyboard is left alone). */
const isActive = () => document.visibilityState === 'visible' && document.hasFocus()

const subscribe = (cb: () => void) => {
  window.addEventListener('focus', cb)
  window.addEventListener('blur', cb)
  document.addEventListener('visibilitychange', cb)
  return () => {
    window.removeEventListener('focus', cb)
    window.removeEventListener('blur', cb)
    document.removeEventListener('visibilitychange', cb)
  }
}

export function usePageActive(): boolean {
  return useSyncExternalStore(subscribe, isActive, () => true)
}
