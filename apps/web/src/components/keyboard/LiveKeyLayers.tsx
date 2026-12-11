import { useRef, type ReactNode } from 'react'
import { chakra } from '@chakra-ui/react'
import { KEY_LAYOUT } from '@open-air75he/protocol'
import { keyRect } from './geometry'
import { useCanvasPaint, type Subscribe } from './canvas'

/** What a key shows live (depth, pressed state), drawn on canvas each frame. */
interface LiveKeyLook {
  /** Soft fill from the bottom, 0..1. */
  fill?: number
  fillColor?: string
  /** Outline over the key's border; `currentColor` is the theme's strong ink (a pressed key). */
  outline?: string
  /** Faint whole-key wash (e.g. a key already tested). */
  wash?: string
  /** Text at the bottom right (e.g. the live depth). */
  sublegend?: string
  sublegendColor?: string
}

/**
 * Live per-key state: `subscribe` notifies when something changed (a new reading) and `look` is
 * read for every key on the next frame. Pages keep the latest readings outside React.
 */
export interface LiveKeys {
  subscribe: Subscribe
  look: (index: number) => LiveKeyLook | null | undefined
  /** Drawn over the whole keyboard first, on each frame (e.g. a field across the keys). */
  overlay?: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
}

// Keycap recipe measures (cqw = 1% of the keyboard width), see theme/system.ts.
const BORDER_CQ = 0.09
const RADIUS_CQ = 0.6
const OUTLINE_CQ = 0.16
const PAD_END_CQ = 0.95
const PAD_BOTTOM_CQ = 1.05
const SUBLEGEND_CQ = 0.85
const WASH_ALPHA = 0.14
const FILL_ALPHA = 0.22

function paint(under: CanvasRenderingContext2D, over: CanvasRenderingContext2D | null, w: number, h: number, dpr: number, el: HTMLCanvasElement, live: LiveKeys) {
  const cq = w / 100
  // Borders snap to device pixels like the DOM ones.
  const snap = (v: number) => Math.max(1, Math.floor(v * dpr)) / dpr
  const border = snap(BORDER_CQ * cq)
  const radius = RADIUS_CQ * cq
  const outline = snap(OUTLINE_CQ * cq)
  const fontSize = SUBLEGEND_CQ * cq
  let css: CSSStyleDeclaration | null = null
  const token = (name: string) => (css ??= getComputedStyle(el)).getPropertyValue(name).trim()

  if (over && live.overlay) {
    over.save()
    live.overlay(over, w, h)
    over.restore()
  }
  for (const pos of KEY_LAYOUT) {
    const look = live.look(pos.index)
    if (!look) continue
    const k = keyRect(pos, w, h)
    const fill = Math.min(1, look.fill ?? 0)
    if (look.wash || fill > 0) {
      // Inside the border, clipped to the key's rounded corners (as `overflow: hidden` does).
      const ix = k.x + border
      const iy = k.y + border
      const iw = k.w - 2 * border
      const ih = k.h - 2 * border
      under.save()
      under.beginPath()
      under.roundRect(ix, iy, iw, ih, Math.max(0, radius - border))
      under.clip()
      if (look.wash) {
        under.globalAlpha = WASH_ALPHA
        under.fillStyle = look.wash
        under.fillRect(ix, iy, iw, ih)
      }
      if (fill > 0) {
        under.globalAlpha = FILL_ALPHA
        under.fillStyle = look.fillColor ?? token('--chakra-colors-ink-muted')
        under.fillRect(ix, iy + ih * (1 - fill), iw, ih * fill)
      }
      under.restore()
    }
    if (!over) continue
    if (look.outline) {
      over.lineWidth = outline
      over.strokeStyle = look.outline === 'currentColor' ? token('--chakra-colors-ink-strong') : look.outline
      over.beginPath()
      over.roundRect(k.x + outline / 2, k.y + outline / 2, k.w - outline, k.h - outline, Math.max(0, radius - outline / 2))
      over.stroke()
    }
    if (look.sublegend) {
      over.font = `${fontSize}px ${token('--chakra-fonts-mono')}`
      over.textAlign = 'right'
      over.textBaseline = 'alphabetic'
      over.fillStyle = look.sublegendColor ?? token('--chakra-colors-ink-muted')
      // Same box as the DOM sublegend: line-height 1, at the bottom right of the padding.
      const m = over.measureText(look.sublegend)
      const bottom = k.y + k.h - border - PAD_BOTTOM_CQ * cq
      const baseline = bottom - (fontSize - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 - m.fontBoundingBoxDescent
      over.fillText(look.sublegend, k.x + k.w - border - PAD_END_CQ * cq, baseline)
    }
  }
}

/**
 * Live key state on two canvases around the key DOM (`children`): fills and washes under the
 * legends, outlines and live text over the borders. Redrawn once per frame after `live` notifies,
 * so depth readings never re-render the 84 keys.
 */
export function LiveKeyLayers({ live, children }: { live: LiveKeys | undefined; children: ReactNode }) {
  const under = useRef<HTMLCanvasElement>(null)
  const over = useRef<HTMLCanvasElement>(null)
  useCanvasPaint(
    under,
    over,
    live?.subscribe,
    (ctx, w, h, dpr, extra) => {
      if (live && under.current) paint(ctx, extra, w, h, dpr, under.current, live)
    },
    live,
  )
  return (
    <>
      {live && <chakra.canvas ref={under} aria-hidden position="absolute" inset="0" w="full" h="full" pointerEvents="none" />}
      {children}
      {live && <chakra.canvas ref={over} aria-hidden position="absolute" inset="0" w="full" h="full" pointerEvents="none" />}
    </>
  )
}
