import { useEffect, useEffectEvent, type RefObject } from 'react'
import { usePageActive } from '../../state/pageActive'

export type Subscribe = (listener: () => void) => () => void

export type Paint = (ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, extra: CanvasRenderingContext2D | null) => void

/** Sizes a canvas to its CSS box at the device pixel ratio and clears it. */
function prepare(el: HTMLCanvasElement, w: number, h: number, dpr: number): CanvasRenderingContext2D | null {
  const pw = Math.round(w * dpr)
  const ph = Math.round(h * dpr)
  if (el.width !== pw || el.height !== ph) {
    el.width = pw
    el.height = ph
  }
  const ctx = el.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  return ctx
}

/**
 * Paints `canvas` (and `extra`, same size) once per animation frame, only after `subscribe`
 * notifies, the size or theme changes, or `redrawOn` changes. No React renders; nothing runs while
 * the page is inactive.
 */
export function useCanvasPaint(
  canvas: RefObject<HTMLCanvasElement | null>,
  extra: RefObject<HTMLCanvasElement | null> | null,
  subscribe: Subscribe | undefined,
  paint: Paint,
  redrawOn: unknown,
) {
  const active = usePageActive()
  const draw = useEffectEvent(() => {
    const el = canvas.current
    if (!el) return
    const w = el.clientWidth
    const h = el.clientHeight
    if (w === 0 || h === 0) return
    const dpr = window.devicePixelRatio || 1
    const ctx = prepare(el, w, h, dpr)
    const second = extra?.current ? prepare(extra.current, w, h, dpr) : null
    if (ctx) paint(ctx, w, h, dpr, second)
  })

  useEffect(() => {
    const el = canvas.current
    if (!active || !el) return
    let frame = 0
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0
          draw()
        })
      }
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(el)
    // Theme switches change the colors read from CSS variables.
    const theme = new MutationObserver(schedule)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
    const unsubscribe = subscribe?.(schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      theme.disconnect()
      unsubscribe?.()
    }
  }, [active, canvas, subscribe, redrawOn])
}
