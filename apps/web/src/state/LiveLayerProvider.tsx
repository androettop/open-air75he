import { useEffect, useRef, type ReactNode } from 'react'
import { useKeyboardSelect } from './keyboardContext'
import { LiveLayerContext, NO_LAYER_STATE } from './liveLayerContext'
import { usePoll } from './live'

/**
 * Polls the keyboard's layer and mode state for the whole app. When the mode changes (the
 * switch moved), reloads that mode's configuration.
 */
export function LiveLayerProvider({ children }: { children: ReactNode }) {
  const custom = useKeyboardSelect((k) => k.kind === 'custom' && !k.outdated)
  const syncMode = useKeyboardSelect((k) => k.syncMode)
  const refreshMode = useKeyboardSelect((k) => k.refreshMode)
  const live = usePoll((api) => api.getLayerState(), 250, NO_LAYER_STATE, custom)
  const lastRev = useRef<number | null>(null)
  const refreshShared = useKeyboardSelect((k) => k.refreshShared)
  const wasAvailable = useRef(live.dataAvailable)

  useEffect(() => {
    void syncMode(live.mode)
  }, [live.mode, syncMode])

  // Macros became usable (passphrase typed, or wiped): show their names.
  useEffect(() => {
    if (live.dataAvailable && !wasAvailable.current && custom) void refreshShared().catch(() => undefined)
    wasAvailable.current = live.dataAvailable
  }, [live.dataAvailable, custom, refreshShared])

  // A key changed a setting (lighting, performance, game mode…): show the keyboard's values.
  useEffect(() => {
    if (!custom) {
      lastRev.current = null
      return
    }
    const seen = lastRev.current
    lastRev.current = live.configRev
    if (seen !== null && seen !== live.configRev) void refreshMode().catch(() => undefined)
  }, [custom, live.configRev, refreshMode])

  return <LiveLayerContext.Provider value={live}>{children}</LiveLayerContext.Provider>
}
