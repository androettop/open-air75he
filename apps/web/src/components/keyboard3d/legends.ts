import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U, type KeyPosition } from '@open-air75he/protocol'
import type { KeyVisual } from '../keyboard/KeyboardView'
import { drawCapArt, type CapArtName } from './capArt'
import { ICONS, type IconName } from './icons'
import { CAP_TOP } from './model'

/** Legend texture: the whole key area in layout space, at this many pixels per key unit. */
const LEGEND_PX = 128
export const LEGEND_W = KEYBOARD_WIDTH_U * LEGEND_PX
export const LEGEND_H = KEYBOARD_ROWS * LEGEND_PX

const LEGEND = 'rgb(240 240 244 / 0.94)'
const DIM = 'rgb(240 240 244 / 0.3)'
const SELECTED = '#d5ceff'
const SUBLEGEND = 'rgb(200 200 208 / 0.85)'
/** Inset of the print from the edge of the top face (u). */
const PAD = 0.14
/** Extra inset of the alpha/number legends (≈ 20 % of the top face from its corner). */
const INSET = 0.03
/** Margin of the translucent caps' art from the edge of the top face (u). */
const ART_MARGIN = 0.1

/** How the stock keycap is printed. */
type Print =
  | { kind: 'text'; label: string }
  | { kind: 'pair'; top: string; bottom: string }
  /** Icon on top, small label under it (F-row). */
  | { kind: 'icon'; icon: IconName; label: string }
  /** Icon top-left (optional), label bottom-left (modifiers). */
  | { kind: 'mod'; icon?: IconName; label: string }
  | { kind: 'arrow'; icon: IconName }
  /** Centred label (right Shift). */
  | { kind: 'center'; label: string }
  /** Printed art (translucent caps), see capArt.ts. */
  | { kind: 'art'; art: CapArtName }

const F_ICONS: IconName[] = ['sunDim', 'sun', 'taskView', 'search', 'mic', 'moon', 'prev', 'playPause', 'next', 'mute', 'volDown', 'volUp']
const PAIRS: Record<string, string> = {
  '`': '~',
  '1': '!',
  '2': '@',
  '3': '#',
  '4': '$',
  '5': '%',
  '6': '^',
  '7': '&',
  '8': '*',
  '9': '(',
  '0': ')',
  '-': '_',
  '=': '+',
  '[': '{',
  ']': '}',
  ';': ':',
  "'": '"',
  ',': '<',
  '.': '>',
  '/': '?',
}

const PRINTS: Record<string, Print> = {
  ...Object.fromEntries(F_ICONS.map((icon, i) => [`F${i + 1}`, { kind: 'icon', icon, label: `F${i + 1}` }])),
  ...Object.fromEntries(Object.entries(PAIRS).map(([k, top]) => [k, { kind: 'pair', top, bottom: k }])),
  Esc: { kind: 'mod', icon: 'esc', label: 'ESC' },
  Tab: { kind: 'mod', icon: 'tab', label: 'Tab' },
  CapsLock: { kind: 'mod', icon: 'caps', label: 'Caps Lock' },
  'Left Shift': { kind: 'mod', icon: 'shift', label: 'Shift' },
  'Right Shift': { kind: 'center', label: 'SHIFT' },
  Enter: { kind: 'mod', icon: 'enter', label: 'Enter' },
  'Left Ctrl': { kind: 'mod', icon: 'ctrl', label: 'CTRL' },
  'Right Ctrl': { kind: 'mod', icon: 'ctrl', label: 'CTRL' },
  'Left Win': { kind: 'mod', icon: 'win', label: 'Win' },
  'Left Alt': { kind: 'mod', icon: 'alt', label: 'Alt' },
  'Right Alt': { kind: 'mod', icon: 'alt', label: 'Alt' },
  Fn: { kind: 'mod', icon: 'fn', label: 'Fn' },
  'Up Arrow': { kind: 'arrow', icon: 'up' },
  'Down Arrow': { kind: 'arrow', icon: 'down' },
  'Left Arrow': { kind: 'arrow', icon: 'left' },
  'Right Arrow': { kind: 'arrow', icon: 'right' },
  PrintScreen: { kind: 'art', art: 'starburst' },
  Insert: { kind: 'art', art: 'spring' },
  Delete: { kind: 'art', art: 'rings' },
  Backspace: { kind: 'art', art: 'backspace' },
  PageUp: { kind: 'art', art: 'streams' },
  '\\': { kind: 'art', art: 'travel' },
  PageDown: { kind: 'art', art: 'radar' },
  Home: { kind: 'art', art: 'wormhole' },
  End: { kind: 'art', art: 'atom' },
}

/** Keycap print font (rounded terminals, like the stock caps); loaded by the 3D chunk. */
export const LEGEND_FONT = "'Nunito Variable', 'Nunito', sans-serif"

const iconPaths = new Map<IconName, Path2D[]>()

/** A Lucide icon (24 × 24 stroke paths) at `size` pixels. */
function drawIcon(ctx: CanvasRenderingContext2D, icon: IconName, x: number, y: number, size: number) {
  let paths = iconPaths.get(icon)
  if (!paths) {
    paths = ICONS[icon].map((d) => new Path2D(d))
    iconPaths.set(icon, paths)
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 24, size / 24)
  ctx.lineWidth = 2.7
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const p of paths) ctx.stroke(p)
  ctx.restore()
}

/** Text fitted to `max` pixels (shrinks the font, then lets the clip cut it). */
function setFont(ctx: CanvasRenderingContext2D, text: string, size: number, family: string, weight: string, max: number) {
  let s = size
  ctx.font = `${weight} ${s}px ${family}`
  while (s > size * 0.6 && ctx.measureText(text).width > max) {
    s -= 1
    ctx.font = `${weight} ${s}px ${family}`
  }
}

interface Face {
  left: number
  top: number
  right: number
  bottom: number
}

function drawPrint(ctx: CanvasRenderingContext2D, print: Print, f: Face, body: string) {
  const u = LEGEND_PX
  const width = f.right - f.left
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const text = (s: string, size: number, x: number, y: number, weight = '700') => {
    setFont(ctx, s, size * u, body, weight, f.right - x)
    ctx.fillText(s, x, y)
  }
  switch (print.kind) {
    case 'text':
      text(print.label, 0.3, f.left + INSET * u, f.top + INSET * u - 0.05 * u, '800')
      break
    case 'pair':
      text(print.top, 0.26, f.left + INSET * u, f.top + INSET * u - 0.07 * u, '800')
      text(print.bottom, 0.26, f.left + INSET * u, f.top + INSET * u + 0.2 * u, '800')
      break
    case 'icon':
      drawIcon(ctx, print.icon, f.left - 0.01 * u, f.top - 0.03 * u, 0.22 * u)
      text(print.label, 0.17, f.left, f.bottom - 0.18 * u, '800')
      break
    case 'mod':
      if (print.icon) drawIcon(ctx, print.icon, f.left - 0.01 * u, f.top - 0.03 * u, 0.25 * u)
      text(print.label, 0.19, f.left, f.bottom - 0.21 * u, '800')
      break
    case 'arrow':
      drawIcon(ctx, print.icon, f.left + width / 2 - 0.13 * u, (f.top + f.bottom) / 2 - 0.13 * u, 0.26 * u)
      break
    case 'center':
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `800 ${0.16 * u}px ${body}`
      ctx.fillText(print.label, f.left + width / 2, (f.top + f.bottom) / 2)
      break
    case 'art': {
      // Laid out inside the top face (margins included in `f`), centred; thin strokes.
      ctx.lineWidth = 0.016 * u
      // Centred in the top face with a 0.1 u margin (a little less than the small legends').
      // The captioned wide caps lay out their own margins over (almost) the whole face.
      const wide = print.art === 'backspace' || print.art === 'travel'
      const grow = (PAD - (wide ? 0.03 : ART_MARGIN)) * u
      const fw = width + 2 * grow
      const h = f.bottom - f.top + 2 * grow
      const bw = wide ? fw : Math.min(fw, h)
      const bh = wide ? h : bw
      drawCapArt(ctx, print.art, f.left - grow + (fw - bw) / 2, f.top - grow + (h - bh) / 2, bw, bh, body)
      break
    }
  }
}

const WASD: Record<string, number> = { W: -Math.PI / 2, A: Math.PI, S: Math.PI / 2, D: 0 }
const WASD_COLOR = '#f5a524'

/** Small extras of the stock print: homing bars on F/J and the orange arrows on WASD. */
function drawExtras(ctx: CanvasRenderingContext2D, pos: KeyPosition, f: Face) {
  const u = LEGEND_PX
  const cx = (f.left + f.right) / 2
  if (pos.name === 'F' || pos.name === 'J') ctx.fillRect(cx - 0.07 * u, f.bottom - 0.01 * u, 0.14 * u, 0.022 * u)
  const dir = WASD[pos.name]
  if (dir === undefined) return
  // Dashed corner brackets (light grey) around a small solid orange triangle, bottom-right.
  const s = 0.16 * u
  const x = f.right - s * 1.2
  const y = f.bottom - s * 0.8
  const h = s / 2
  const arm = s * 0.28
  ctx.save()
  ctx.strokeStyle = 'rgb(215 215 222 / 0.85)'
  ctx.lineWidth = 0.013 * u
  ctx.beginPath()
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    ctx.moveTo(x + sx * h, y + sy * (h - arm))
    ctx.lineTo(x + sx * h, y + sy * h)
    ctx.lineTo(x + sx * (h - arm), y + sy * h)
  }
  ctx.stroke()
  ctx.fillStyle = WASD_COLOR
  ctx.translate(x, y)
  ctx.rotate(dir)
  ctx.beginPath()
  ctx.moveTo(s * 0.24, 0)
  ctx.lineTo(-s * 0.16, -s * 0.24)
  ctx.lineTo(-s * 0.16, s * 0.24)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** The key's printed legend unless the view shows something else (another layer's assignment…). */
const printOf = (pos: KeyPosition, legend: string | undefined): Print | null => (legend === undefined || legend === pos.label ? (PRINTS[pos.name] ?? null) : null)

/**
 * Draws every key's legends onto `ctx` (LEGEND_W × LEGEND_H): the stock print (small sans legends
 * top-left, symbol pairs, icons on the F-row and modifiers, line art on the translucent caps) or
 * the view's own legend, plus sublegends bottom-right. Keycaps sample it at their top face.
 */
export function drawLegends(ctx: CanvasRenderingContext2D, visuals: readonly (KeyVisual | undefined)[] | undefined) {
  const body = LEGEND_FONT
  ctx.clearRect(0, 0, LEGEND_W, LEGEND_H)
  for (const pos of KEY_LAYOUT) {
    const v = visuals?.[pos.index]
    const half = CAP_TOP.half + (pos.w - 1) / 2
    const cx = (pos.x + pos.w / 2) * LEGEND_PX
    const face: Face = {
      left: cx - (half - PAD) * LEGEND_PX,
      right: cx + (half - PAD) * LEGEND_PX,
      top: (pos.row + 0.5 + CAP_TOP.back + PAD) * LEGEND_PX,
      bottom: (pos.row + 0.5 + CAP_TOP.front - PAD) * LEGEND_PX,
    }
    const color = v?.state === 'selected' ? SELECTED : v?.state === 'dim' ? DIM : (v?.tint ?? LEGEND)
    ctx.fillStyle = color
    ctx.strokeStyle = color
    ctx.save()
    ctx.beginPath()
    // Everything stays on the top face.
    const m = PAD * LEGEND_PX - 2
    ctx.rect(face.left - m, face.top - m, face.right - face.left + 2 * m, face.bottom - face.top + 2 * m)
    ctx.clip()
    const print = printOf(pos, v?.legend)
    const legend = v?.legend ?? pos.label
    if (print || legend === pos.label) drawExtras(ctx, pos, face)
    if (print) drawPrint(ctx, print, face, body)
    else if (legend) {
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      setFont(ctx, legend, 0.24 * LEGEND_PX, body, '800', face.right - face.left)
      ctx.fillText(legend, face.left, face.top)
    }
    if (v?.sublegend) {
      ctx.fillStyle = v.state === 'dim' ? DIM : SUBLEGEND
      ctx.textAlign = 'right'
      ctx.textBaseline = 'bottom'
      setFont(ctx, v.sublegend, 0.14 * LEGEND_PX, body, '600', face.right - face.left)
      ctx.fillText(v.sublegend, face.right, face.bottom)
    }
    ctx.restore()
  }
}
