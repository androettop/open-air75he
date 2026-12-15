import { KEY_LAYOUT } from '@open-air75he/protocol'
import { keyRect } from '../../keyboard/geometry'
import type { MagnetParams } from './engine'
import { effectColor, effectPulse } from './lights'
import type { Effect } from './sounds'

/** Size (CSS px) of a cell of the interpolated field; drawn smoothed, so it looks continuous. */
const CELL = 7
/** Reach of each sensor in the interpolation, in key heights (Gaussian sigma). */
const SIGMA = 0.55

let buffer: HTMLCanvasElement | null = null

/**
 * The magnet over the keys, as in the magnetic field view (the sensors' readings blended across
 * the keyboard) but drawn as the sound it makes: in the colour of the effect of the face over the
 * keys, white-hot where it is strongest, with rings that ripple out at the effect's pace.
 */
export function paintMagnet(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  field: readonly number[],
  threshold: number,
  full: number,
  effects: { plus: Effect; minus: Effect },
  params: MagnetParams,
  now: number,
) {
  if (!field.some((v) => v !== 0)) return
  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  if (!cols || !rows) return
  const keyH = keyRect(KEY_LAYOUT[0], w, h).h
  const inv = 1 / (2 * (SIGMA * keyH) ** 2)
  const reach2 = (3 * SIGMA * keyH) ** 2
  const sensors = KEY_LAYOUT.map((k) => {
    const r = keyRect(k, w, h)
    return { x: r.x + r.w / 2, y: r.y + r.h / 2, f: field[k.index] ?? 0, index: k.index }
  }).filter((s) => s.f !== 0)
  if (!sensors.length) return
  // Each face's colour and pulse, once per frame.
  const faces = {
    plus: { c: effectColor(effects.plus, now, params, 0.5), p: effectPulse(effects.plus, now, params, 40) },
    minus: { c: effectColor(effects.minus, now, params, 0.5), p: effectPulse(effects.minus, now, params, 40) },
  }
  // Rings travel outward faster with a faster effect.
  const speed = 4 + Math.min(12, (params.wobble > 0 ? params.wobbleRate : params.gate > 0 ? params.gateRate : 1.5) * 2)
  const image = new ImageData(cols, rows)
  const px = image.data
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * CELL
    for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * CELL
      let sw = 0
      let swf = 0
      for (const s of sensors) {
        const d2 = (s.x - x) ** 2 + (s.y - y) ** 2
        if (d2 > reach2) continue
        const wgt = Math.exp(-d2 * inv)
        sw += wgt
        swf += wgt * s.f
      }
      if (sw < 0.02) continue
      // Normalized only where several sensors overlap, so it fades into the keyboard's edges.
      const v = swf / Math.max(sw, 0.6)
      const level = Math.min(1, Math.max(0, (Math.abs(v) - threshold * 0.6) / (full - threshold * 0.6)))
      if (level <= 0) continue
      const face = v > 0 ? faces.plus : faces.minus
      const ring = 0.72 + 0.28 * Math.sin(level * 22 - now * speed)
      const hot = level ** 2.5
      const o = 4 * (row * cols + col)
      px[o] = face.c[0] + (255 - face.c[0]) * hot
      px[o + 1] = face.c[1] + (255 - face.c[1]) * hot
      px[o + 2] = face.c[2] + (255 - face.c[2]) * hot
      px[o + 3] = Math.round(235 * level ** 0.6 * ring * (0.55 + 0.45 * face.p))
    }
  }
  buffer ??= document.createElement('canvas')
  buffer.width = cols
  buffer.height = rows
  buffer.getContext('2d')?.putImageData(image, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  // A soft glow under it, then the field itself.
  ctx.save()
  ctx.filter = `blur(${Math.round(keyH * 0.35)}px)`
  ctx.globalAlpha = 0.8
  ctx.drawImage(buffer, 0, 0, cols * CELL, rows * CELL)
  ctx.restore()
  ctx.drawImage(buffer, 0, 0, cols * CELL, rows * CELL)
}
