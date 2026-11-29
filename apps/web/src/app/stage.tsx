import { useCallback, useLayoutEffect } from 'react'
import { KeyboardView, type KeyGesture, type KeyboardViewProps } from '../components/keyboard/KeyboardView'
import { useKeyboardSelect } from '../state/keyboardContext'
import { stageStore, useStageProps } from './stageStore'

/**
 * Declares what the top keyboard shows in this view. Renders nothing itself: there is a single
 * keyboard in the layout, so it isn't recreated (and doesn't jump) when switching views.
 *
 * Interaction: pass `onKeyGesture` to make keys interactive (selection starts on pointerdown) and
 * `drag` to also get `enter` events while the pointer is dragged across keys. High-rate data
 * (`leds`, `live`) are feeds drawn on canvas: keep their identity stable.
 */
export function KeyboardStage({ ariaLabel, visuals, leds, live, onKeyGesture, drag }: KeyboardViewProps) {
  useLayoutEffect(() => {
    stageStore.set({ ariaLabel, visuals, leds, live, onKeyGesture, drag })
  }, [ariaLabel, visuals, leds, live, onKeyGesture, drag])
  useLayoutEffect(() => () => stageStore.reset(), [])
  return null
}

/** The layout's keyboard: reads the store and forwards key gestures to the active view. */
export function StageHost() {
  const { ariaLabel, visuals, leds, live, onKeyGesture, drag } = useStageProps()
  const brightness = useKeyboardSelect((k) => k.mode?.brightness ?? 255)
  const interactive = onKeyGesture !== undefined
  // Stable callback: the view's latest handler is read at event time.
  const forward = useCallback((g: KeyGesture) => stageStore.get().onKeyGesture?.(g), [])
  return (
    <KeyboardView
      ariaLabel={ariaLabel}
      visuals={visuals}
      leds={leds}
      live={live}
      brightness={brightness}
      onKeyGesture={interactive ? forward : undefined}
      drag={drag}
    />
  )
}
