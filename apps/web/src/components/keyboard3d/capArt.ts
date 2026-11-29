/**
 * Art printed on the translucent lilac keycaps, drawn as vector strokes into the legend atlas.
 *
 * Each glyph draws inside the keycap's top face `(x, y, w, h)` (pixels) with the caller's
 * stroke/fill colour.
 */
export type CapArtName = 'starburst' | 'spring' | 'rings' | 'backspace' | 'streams' | 'travel' | 'radar' | 'wormhole' | 'atom'

const TAU = Math.PI * 2

interface Box {
  x: number
  y: number
  w: number
  h: number
  font: string
}

function stroke(ctx: CanvasRenderingContext2D, path: (ctx: CanvasRenderingContext2D) => void) {
  ctx.beginPath()
  path(ctx)
  ctx.stroke()
}

function fillCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}

function ringDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  stroke(ctx, (c) => c.arc(x, y, r, 0, TAU))
}

/** Erases what is under a shape (so a band can sit "in front of" strokes). */
function erase(ctx: CanvasRenderingContext2D, path: (ctx: CanvasRenderingContext2D) => void) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  path(ctx)
  ctx.fill()
  ctx.restore()
}

function orbits(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) stroke(ctx, (c) => c.ellipse(cx, cy, s * 0.47, s * 0.17, a, 0, TAU))
}

const ART: Record<CapArtName, (ctx: CanvasRenderingContext2D, b: Box) => void> = {
  atom(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    orbits(ctx, x + w / 2, y + h / 2, s)
    fillCircle(ctx, x + w / 2, y + h / 2, s * 0.075)
  },
  // A circle with a centre dot inside a spiky zigzag ring.
  starburst(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    const cx = x + w / 2
    const cy = y + h / 2
    const spikes = 14
    stroke(ctx, (c) => {
      for (let i = 0; i <= spikes * 2; i++) {
        const a = (i / (spikes * 2)) * TAU - Math.PI / 2
        const r = s * (i % 2 === 0 ? 0.48 : 0.34)
        if (i === 0) c.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
        else c.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
      }
    })
    stroke(ctx, (c) => c.arc(cx, cy, s * 0.27, 0, TAU))
    fillCircle(ctx, cx, cy, s * 0.1)
  },
  // A vertical spring around an axis with dotted ends.
  spring(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    const cx = x + w / 2
    const top = y + h * 0.16
    const bottom = y + h * 0.84
    const a = s * 0.24
    stroke(ctx, (c) => {
      c.moveTo(cx, y + h * 0.04)
      c.lineTo(cx, y + h * 0.96)
    })
    fillCircle(ctx, cx, y + h * 0.05, s * 0.05)
    fillCircle(ctx, cx, y + h * 0.95, s * 0.05)
    const zig = 6
    for (const phase of [0, 1]) {
      stroke(ctx, (c) => {
        for (let i = 0; i <= zig; i++) {
          const px = cx + ((i + phase) % 2 === 0 ? -a : a)
          const py = top + ((bottom - top) * i) / zig
          if (i === 0) c.moveTo(px, py)
          else c.lineTo(px, py)
        }
      })
    }
    // Curled ends.
    for (const [py, dir] of [
      [top, -1],
      [bottom, 1],
    ] as const) {
      for (const side of [-1, 1]) stroke(ctx, (c) => c.arc(cx + side * a, py + dir * s * 0.05, s * 0.05, side < 0 ? -Math.PI / 2 : -Math.PI / 2, side < 0 ? Math.PI / 2 : Math.PI / 2, side < 0))
    }
  },
  // Three overlapping loops behind a band with three windows.
  rings(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    const cx = x + w / 2
    const cy = y + h / 2
    for (const k of [-1, 0, 1]) stroke(ctx, (c) => c.ellipse(cx + k * s * 0.16, cy, s * 0.17, s * 0.46, 0, 0, TAU))
    const band = (c: CanvasRenderingContext2D) => {
      c.moveTo(cx - s * 0.46, cy - s * 0.1)
      c.lineTo(cx + s * 0.46, cy - s * 0.1)
      c.lineTo(cx + s * 0.4, cy + s * 0.08)
      c.lineTo(cx - s * 0.4, cy + s * 0.08)
      c.closePath()
    }
    erase(ctx, band)
    stroke(ctx, band)
    for (const k of [-1, 0, 1]) ctx.fillRect(cx + k * s * 0.2 - s * 0.045, cy - s * 0.055, s * 0.09, s * 0.09)
  },
  // "Backspace", the einstein–rosen caption and a globe in a dotted ring (sizes relative to the face).
  backspace(ctx, { x, y, w, h, font }) {
    // Globe on the right: dotted ring ≈ 68 % of the face height, vertically centred.
    const ring = h * 0.34
    const r = ring * 0.8
    const cx = x + w - w * 0.05 - ring
    const cy = y + h * 0.5
    // Title: cap height ≈ 24 % of the face height, fitted to the space left of the globe.
    const left = x + w * 0.06
    const room = cx - ring - left - w * 0.03
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    let size = h * 0.34
    ctx.font = `800 ${size}px ${font}`
    while (size > 4 && ctx.measureText('Backspace').width > room) {
      size -= 1
      ctx.font = `800 ${size}px ${font}`
    }
    ctx.fillText('Backspace', left, y + h * 0.18 + size * 0.72)
    const small = size * 0.45
    ctx.font = `700 ${small}px ${font}`
    for (const [i, t] of ['einstein', 'rosen bridge'].entries()) {
      const base = y + h * (0.66 + i * 0.16)
      ctx.fillRect(left, base - small * 0.36, small * 0.7, small * 0.14)
      ctx.fillText(t, left + small * 0.8, base)
    }
    stroke(ctx, (c) => c.arc(cx, cy, r, 0, TAU))
    ctx.save()
    ctx.setLineDash([0.1, h * 0.06])
    ctx.lineWidth *= 1.8
    stroke(ctx, (c) => c.arc(cx, cy, ring, 0, TAU))
    ctx.restore()
    // Continents: rough filled shapes clipped to the globe.
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, TAU)
    ctx.clip()
    const blob = (pts: [number, number][]) => {
      ctx.beginPath()
      pts.forEach(([px, py], i) => {
        const X = cx + px * r
        const Y = cy + py * r
        if (i === 0) ctx.moveTo(X, Y)
        else ctx.lineTo(X, Y)
      })
      ctx.closePath()
      ctx.fill()
    }
    blob([
      [-0.55, -0.75],
      [0.1, -0.85],
      [0.35, -0.55],
      [0.05, -0.35],
      [-0.25, -0.4],
      [-0.6, -0.3],
    ])
    blob([
      [-0.1, -0.2],
      [0.35, -0.25],
      [0.45, 0.1],
      [0.25, 0.45],
      [0.1, 0.75],
      [-0.05, 0.4],
      [-0.25, 0.05],
    ])
    blob([
      [0.6, -0.1],
      [1, -0.3],
      [1, 0.3],
      [0.75, 0.2],
    ])
    ctx.restore()
  },
  // Diagonal streams with arrows and ring-ended dots.
  streams(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    const x0 = x + w / 2 - s * 0.45
    const x1 = x + w / 2 + s * 0.45
    for (let i = 0; i < 5; i++) {
      const y0 = y + h * (0.22 + i * 0.17)
      const start = i === 0 ? x0 + s * 0.12 : x0
      const end = i === 4 ? x1 - s * 0.12 : x1
      stroke(ctx, (c) => {
        c.moveTo(start, y0)
        c.lineTo(end, y0 - (end - start) * 0.18)
      })
      if (i === 1 || i === 2) {
        const ax = x0 + s * 0.55
        const ay = y0 - s * 0.55 * 0.18
        stroke(ctx, (c) => {
          c.moveTo(ax - s * 0.06, ay - s * 0.06)
          c.lineTo(ax, ay)
          c.lineTo(ax - s * 0.06, ay + s * 0.05)
        })
      }
    }
    ringDot(ctx, x0 + s * 0.06, y + h * 0.22, s * 0.05)
    ringDot(ctx, x1 - s * 0.06, y + h * 0.9 - s * 0.14, s * 0.05)
  },
  // A sphere with dashed meridian and equator, a body on it, and the "Travel In The Universe … Destination" caption.
  travel(ctx, { x, y, w, h, font }) {
    // Sphere on the left (≈ 76 % of the face height), caption and bracket on the right.
    const r = h * 0.38
    const cx = x + w * 0.05 + r
    const cy = y + h * 0.5
    stroke(ctx, (c) => c.arc(cx, cy, r, 0, TAU))
    stroke(ctx, (c) => c.ellipse(cx, cy, r * 0.4, r, 0, -Math.PI / 2, Math.PI / 2))
    stroke(ctx, (c) => c.ellipse(cx, cy, r, r * 0.22, 0, 0, Math.PI))
    ctx.save()
    ctx.setLineDash([h * 0.05, h * 0.04])
    stroke(ctx, (c) => c.ellipse(cx, cy, r * 0.4, r, 0, Math.PI / 2, (3 * Math.PI) / 2))
    stroke(ctx, (c) => c.ellipse(cx, cy, r, r * 0.22, 0, Math.PI, TAU))
    ctx.restore()
    fillCircle(ctx, cx + r * 0.55, cy + r * 0.17, r * 0.16)
    const right = x + w * 0.95
    const text = right - h * 0.07
    const size = h * 0.14
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = `800 ${size}px ${font}`
    for (const [i, t] of ['Travel In', 'The', 'Universe'].entries()) ctx.fillText(t, text, y + h * 0.2 + size * 0.72 + i * size * 1.05)
    ctx.fillText('Destination', text, y + h * 0.82)
    stroke(ctx, (c) => {
      c.moveTo(right - h * 0.04, y + h * 0.3)
      c.lineTo(right, y + h * 0.3)
      c.lineTo(right, y + h * 0.78)
      c.lineTo(right - h * 0.04, y + h * 0.78)
    })
  },
  // Target rings with a wedge pointing at the centre.
  radar(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    const cx = x + w / 2
    const cy = y + h / 2
    // The wedge points at the centre from the lower right; the rings open around it.
    const gapFrom = Math.PI * 0.08
    const gapTo = Math.PI * 0.36
    for (const k of [0.1, 0.2, 0.31]) stroke(ctx, (c) => c.arc(cx, cy, s * k, gapTo, gapFrom + TAU))
    // Outer ring broken into four brackets.
    for (const a of [-0.75, -0.25, 0.25, 0.75]) stroke(ctx, (c) => c.arc(cx, cy, s * 0.46, Math.PI * (a - 0.17), Math.PI * (a + 0.17)))
    stroke(ctx, (c) => {
      c.moveTo(cx, cy)
      c.lineTo(cx + s * 0.4 * Math.cos(gapFrom), cy + s * 0.4 * Math.sin(gapFrom))
      c.arc(cx, cy, s * 0.4, gapFrom, gapTo)
      c.closePath()
    })
    fillCircle(ctx, cx, cy, s * 0.035)
  },
  // A wormhole throat: field lines pinched at a waist, between two plates.
  wormhole(ctx, { x, y, w, h }) {
    const s = Math.min(w, h)
    const cx = x + w / 2
    const top = y + h * 0.06
    const bottom = y + h * 0.94
    for (const py of [top, bottom]) {
      stroke(ctx, (c) => {
        c.moveTo(cx - s * 0.42, py)
        c.lineTo(cx + s * 0.42, py)
      })
    }
    for (const k of [-1, -0.62, -0.3, 0, 0.3, 0.62, 1]) {
      stroke(ctx, (c) => {
        for (let i = 0; i <= 30; i++) {
          const t = i / 30
          const u = t * 2 - 1
          const px = cx + k * s * 0.36 * (0.06 + 0.94 * u * u) + s * 0.02 * Math.sin(u * 3)
          const py = top + (bottom - top) * t
          if (i === 0) c.moveTo(px, py)
          else c.lineTo(px, py)
        }
      })
    }
  },
}

/** Draws the art `name` in the top face `(x, y, w, h)`; `font` is the legend font family. */
export function drawCapArt(ctx: CanvasRenderingContext2D, name: CapArtName, x: number, y: number, w: number, h: number, font: string) {
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ART[name](ctx, { x, y, w, h, font })
  ctx.restore()
}
