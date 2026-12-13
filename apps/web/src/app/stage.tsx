import { useCallback, useLayoutEffect, type ReactNode } from 'react'
import { Box } from '@chakra-ui/react'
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
export function KeyboardStage({ ariaLabel, visuals, leds, live, onKeyGesture, drag, switchState }: KeyboardViewProps) {
  useLayoutEffect(() => {
    stageStore.set({ ariaLabel, visuals, leds, live, onKeyGesture, drag, switchState })
  }, [ariaLabel, visuals, leds, live, onKeyGesture, drag, switchState])
  useLayoutEffect(() => () => stageStore.reset(), [])
  return null
}

/** Uses the whole stage area for `children` (e.g. an editor) instead of the keyboard. */
export function StageContent({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    stageStore.set({ ariaLabel: '', content: children })
  }, [children])
  useLayoutEffect(() => () => stageStore.reset(), [])
  return null
}

/**
 * The layout's stage: the keyboard (sized to `width`), or a view's full-area content. Forwards key
 * gestures to the active view.
 */
export function StageHost({ width }: { width: string }) {
  const { ariaLabel, visuals, leds, live, onKeyGesture, drag, switchState, content } = useStageProps()
  // In Direct mode (OpenRGB, SignalRGB) the host's colours are shown without the global brightness.
  const brightness = useKeyboardSelect((k) => (k.lighting?.key.mode === 0xff ? 255 : (k.mode?.brightness ?? 255)))
  const interactive = onKeyGesture !== undefined
  // Stable callback: the view's latest handler is read at event time.
  const forward = useCallback((g: KeyGesture) => stageStore.get().onKeyGesture?.(g), [])
  if (content) {
    return (
      <Box position="absolute" inset="0">
        {content}
      </Box>
    )
  }
  return (
    <Box position="relative" style={{ width }}>
    <KeyboardView
      ariaLabel={ariaLabel}
      visuals={visuals}
      leds={leds}
      live={live}
      brightness={brightness}
      onKeyGesture={interactive ? forward : undefined}
      drag={drag}
      switchState={switchState}
    />
    </Box>
  )
}
