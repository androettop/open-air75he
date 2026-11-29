import { useEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react'
import { Tooltip as ChakraTooltip, Portal, Stack, Text } from '@chakra-ui/react'

type Placement = NonNullable<ChakraTooltip.RootProps['positioning']>['placement']

export interface TooltipScopeOptions {
  openDelay?: number
  placement?: Placement
}

interface Shown {
  el: HTMLElement
  open: boolean
  /** Remounts the tooltip for each element, so it is positioned on it. */
  seq: number
}

const SCOPE = 'data-tip-scope'

/** Tooltip text of an element: `data-tip`, with an optional bold `data-tip-title` above it. */
function content(el: HTMLElement): ReactNode {
  const { tip, tipTitle } = el.dataset
  if (!tipTitle) return tip
  return (
    <Stack gap="0.5" maxW="60">
      <Text fontWeight="600">{tipTitle}</Text>
      <Text>{tip}</Text>
    </Stack>
  )
}

/**
 * One tooltip shared by every element marked with `data-tip` inside a container (spread `props` on
 * it and render `tooltip`). Large grids then mount a single tooltip instead of one per element.
 * Opens after `openDelay` on hover, right away on keyboard focus or when moving between elements;
 * closes on leave, blur, pointerdown and Escape.
 */
export function useTooltipScope({ openDelay = 300, placement = 'top' }: TooltipScopeOptions = {}) {
  const [shown, setShown] = useState<Shown | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Element clicked: stays closed until the pointer leaves it. */
  const muted = useRef<HTMLElement | null>(null)

  const open = (el: HTMLElement) => setShown((s) => (s?.el === el && s.open ? s : { el, open: true, seq: (s?.seq ?? 0) + 1 }))
  const close = () => {
    clearTimeout(timer.current)
    setShown((s) => (s?.open ? { ...s, open: false } : s))
  }

  /** The `data-tip` element under `target` that belongs to this scope (not to a nested one). */
  const tipOf = (target: EventTarget | null, scope: HTMLElement) => {
    const el = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null
    return el && el.closest(`[${SCOPE}]`) === scope ? el : null
  }

  useEffect(() => {
    if (!shown?.open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown?.open])

  useEffect(() => () => clearTimeout(timer.current), [])

  const props = {
    [SCOPE]: '',
    onPointerOver(e: PointerEvent<HTMLElement>) {
      if (e.pointerType === 'touch') return
      const el = tipOf(e.target, e.currentTarget)
      if (!el || el === muted.current || (shown?.open && shown.el === el)) return
      clearTimeout(timer.current)
      // Moving from one element to the next keeps the tooltip open.
      if (shown?.open) open(el)
      else timer.current = setTimeout(() => open(el), openDelay)
    },
    onPointerOut(e: PointerEvent<HTMLElement>) {
      const from = tipOf(e.target, e.currentTarget)
      const to = tipOf(e.relatedTarget, e.currentTarget)
      if (from === to) return
      if (from === muted.current) muted.current = null
      if (!to) close()
    },
    onPointerDown(e: PointerEvent<HTMLElement>) {
      muted.current = tipOf(e.target, e.currentTarget)
      close()
    },
    onFocus(e: FocusEvent<HTMLElement>) {
      const el = tipOf(e.target, e.currentTarget)
      if (el?.matches(':focus-visible')) {
        clearTimeout(timer.current)
        open(el)
      }
    },
    onBlur: close,
  }

  const tooltip = shown && (
    <ChakraTooltip.Root
      key={shown.seq}
      open={shown.open}
      lazyMount
      unmountOnExit
      positioning={{ placement, getAnchorElement: () => shown.el }}
      onOpenChange={(d) => !d.open && close()}
    >
      <Portal>
        <ChakraTooltip.Positioner>
          <ChakraTooltip.Content>{content(shown.el)}</ChakraTooltip.Content>
        </ChakraTooltip.Positioner>
      </Portal>
    </ChakraTooltip.Root>
  )

  return { props, tooltip }
}
