import { useEffect, type ReactNode } from 'react'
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
  const live = usePoll((api) => api.getLayerState(), 250, NO_LAYER_STATE, custom)

  useEffect(() => {
    void syncMode(live.mode)
  }, [live.mode, syncMode])

  return <LiveLayerContext.Provider value={live}>{children}</LiveLayerContext.Provider>
}
