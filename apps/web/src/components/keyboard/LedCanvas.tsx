import { useRef } from 'react'
import { chakra } from '@chakra-ui/react'
import { KEY_LAYOUT } from '@open-air75he/protocol'
import type { LiveFeed } from '../../state/live'
import { RENDER, keyRect } from './geometry'
import { useCanvasPaint } from './canvas'
import type { RGB } from './KeyboardView'

const BAR_LEDS = 6
const LEFT_BAR = 84
const RIGHT_BAR = 90

const lit = (c: RGB | undefined): c is RGB => !!c && Math.max(c[0], c[1], c[2]) > 0

/**
 * An LED as light rather than paint: its colour normalised to the brightest channel, with that
 * channel as alpha. Dim LEDs fade into what's behind instead of darkening it; off is transparent.
 */
function ledCss([r, g, b]: RGB, alpha = true): string {
  const m = Math.max(r, g, b)
  if (m === 0) return 'rgb(0 0 0 / 0)'
  const k = 255 / m
  return `rgb(${Math.round(r * k)} ${Math.round(g * k)} ${Math.round(b * k)} / ${alpha ? (m / 255).toFixed(3) : 0})`
}

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, raw: readonly RGB[], brightness: number) {
  // The keyboard reports colors before global brightness is applied.
  const f = brightness / 255
  const leds = raw.map(([r, g, b]): RGB => [Math.round(r * f), Math.round(g * f), Math.round(b * f)])
  const { bar } = RENDER
  const radius = w * 0.006
  ctx.lineWidth = Math.max(1.5, w * 0.0016)
  const inset = ctx.lineWidth / 2
  for (const pos of KEY_LAYOUT) {
    const c = leds[pos.index]
    if (!lit(c)) continue
    const k = keyRect(pos, w, h)
    ctx.strokeStyle = ledCss(c)
    ctx.beginPath()
    ctx.roundRect(k.x + inset, k.y + inset, k.w - 2 * inset, k.h - 2 * inset, radius)
    ctx.stroke()
  }
  // Side bars: one bar per side with a gradient through its 6 LEDs, as the diffuser blends them.
  // Unlit LEDs stay transparent so the base bar shows through.
  const bw = bar.width * w
  const top = bar.top * h
  const bh = bar.height * h
  for (const [start, left] of [
    [LEFT_BAR, bar.inset * w],
    [RIGHT_BAR, w - bar.inset * w - bw],
  ] as const) {
    const colors = Array.from({ length: BAR_LEDS }, (_, j) => leds[start + j])
    if (!colors.some(lit)) continue
    const grad = ctx.createLinearGradient(0, top, 0, top + bh)
    colors.forEach((c, j) => {
      const at = (j + 0.5) / BAR_LEDS
      // An off LED takes the nearest lit one's hue at zero alpha, so the fade has no dark fringe.
      const near = lit(c) ? c : [1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((d) => colors[j + d]).find(lit)
      grad.addColorStop(at, near ? ledCss(near, lit(c)) : 'rgb(0 0 0 / 0)')
    })
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.roundRect(left, top, bw, bh, bw / 2)
    ctx.fill()
  }
}

/**
 * Live lighting drawn on a canvas over the keyboard: one draw per new reading, on the next frame,
 * without React renders or touching the 84 key DOM nodes (which handle legends and clicks).
 * No interpolation: blending between readings distorts effects (grey tones, flashes).
 */
export function LedCanvas({ feed, brightness }: { feed: LiveFeed<readonly RGB[]>; brightness: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useCanvasPaint(canvasRef, null, feed.subscribe, (ctx, w, h) => draw(ctx, w, h, feed.get(), brightness), brightness)
  return <chakra.canvas ref={canvasRef} aria-hidden position="absolute" inset="0" w="full" h="full" pointerEvents="none" />
}
