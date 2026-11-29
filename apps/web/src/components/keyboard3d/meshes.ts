import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CylinderGeometry, ExtrudeGeometry, Shape, SRGBColorSpace } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U } from '@open-air75he/protocol'
import { CAP_BOTTOM, CAP_FOOT_R, CAP_GAP, CAP_H, CAP_LIP, CAP_TOP, CAP_WALL, STEM_Z, FRAME_H, FRAME_TOP, FRAME_W, LED_Z, MM, OX, OZ, PLATE_Y, SWITCH_H, WELL_MARGIN } from './model'

/** The keycap's round stem socket (radius, height below the top) and the switch's cross (arm length, thickness). */
const STEM_BOSS_R = 2.9 * MM
const STEM_BOSS_H = 3 * MM
const STEM_CROSS = 4.1 * MM
const STEM_CROSS_T = 1.1 * MM

/** Points of a rounded rectangle (x0..x1, z0..z1, corner radius r); angles run from +x towards +z. */
function rect(x0: number, x1: number, z0: number, z1: number, r: number, seg: number): [number, number][] {
  const out: [number, number][] = []
  const centres: [number, number][] = [
    [x1 - r, z1 - r],
    [x0 + r, z1 - r],
    [x0 + r, z0 + r],
    [x1 - r, z0 + r],
  ]
  centres.forEach(([x, z], q) => {
    for (let s = 0; s <= seg; s++) {
      const a = ((q + s / seg) * Math.PI) / 2
      out.push([x + r * Math.cos(a), z + r * Math.sin(a)])
    }
  })
  return out
}

interface Section {
  x: number
  z0: number
  z1: number
  r: number
  y: number
  top: number
}

const lerpSection = (a: Section, b: Section, t: number, y: number): Section => ({
  x: a.x + (b.x - a.x) * t,
  z0: a.z0 + (b.z0 - a.z0) * t,
  z1: a.z1 + (b.z1 - a.z1) * t,
  r: a.r + (b.r - a.r) * t,
  y,
  top: 0,
})

/**
 * A 1 u NuPhy low-profile keycap (skirt base at y = 0), lofted between rounded-rectangle
 * sections: small-radius footprint with a short vertical lip, flat tapered walls (the front one
 * longest, the top shifted back), a small fillet and a flat top with larger corners. Wider keys
 * keep this exact profile: the vertex shader moves each half sideways (x ± (w - 1) / 2). `aTop`
 * marks the top face, which has its own vertices (flat normals, crisp edge).
 *
 * `hollow` (translucent caps): a real shell — the inner surface is the outer one offset by the
 * wall thickness, open at the bottom — with the round stem socket hanging from the underside of
 * the top. Socket vertices have `aTop` = 2: the shader doesn't stretch them (one stem per key) and
 * draws them denser.
 */
export function keycapGeometry(hollow = false): BufferGeometry {
  const seg = 6
  const n = 4 * (seg + 1)
  const b = (1 - CAP_GAP) / 2
  const foot: Section = { x: b, z0: -b, z1: b, r: CAP_FOOT_R, y: 0, top: 0 }
  const lip: Section = { ...foot, y: CAP_LIP }
  const top: Section = { x: CAP_TOP.half, z0: CAP_TOP.back, z1: CAP_TOP.front, r: CAP_TOP.r, y: CAP_H, top: 0 }
  const fillet = 0.6 * MM
  const wallEnd = lerpSection(lip, top, 1 - fillet / (CAP_H - CAP_LIP), CAP_H - fillet)
  // Tiny bevel at the lip, the flat wall, then the fillet onto the top edge.
  const lipBevel = lerpSection(lip, top, 0.03, CAP_LIP + 0.15 * MM)
  const filletMid: Section = { ...lerpSection(wallEnd, top, 0.7, CAP_H - fillet * 0.25), r: (wallEnd.r + top.r) / 2 }
  const sides: Section[] = [foot, lip, lipBevel, wallEnd, filletMid, top]
  const faces: Section[] = [
    { ...top, top: 1 },
    ...[0.66, 0.33].map((k) => ({ x: top.x * k, z0: (top.z0 - (top.z0 + top.z1) / 2) * k + (top.z0 + top.z1) / 2, z1: (top.z1 - (top.z0 + top.z1) / 2) * k + (top.z0 + top.z1) / 2, r: top.r * k + 0.005, y: CAP_H, top: 1 })),
  ]
  const positions: number[] = []
  const tops: number[] = []
  const index: number[] = []
  const loft = (sections: Section[], flip = false) => {
    const start = positions.length / 3
    for (const s of sections) {
      for (const [x, z] of rect(-s.x, s.x, s.z0, s.z1, s.r, seg)) {
        positions.push(x, s.y, z)
        tops.push(s.top)
      }
    }
    for (let k = 0; k < sections.length - 1; k++) {
      for (let i = 0; i < n; i++) {
        const a = start + k * n + i
        const a1 = start + k * n + ((i + 1) % n)
        if (flip) index.push(a, a1, a + n, a1, a1 + n, a + n)
        else index.push(a, a + n, a1, a1, a + n, a1 + n)
      }
    }
    return start + (sections.length - 1) * n
  }
  const fan = (ringStart: number, x: number, y: number, z: number, top: number, flip: boolean) => {
    const centre = positions.length / 3
    positions.push(x, y, z)
    tops.push(top)
    for (let i = 0; i < n; i++) {
      const a = ringStart + i
      const a1 = ringStart + ((i + 1) % n)
      if (flip) index.push(centre, a, a1)
      else index.push(centre, a1, a)
    }
  }
  loft(sides)
  fan(loft(faces), 0, CAP_H, (top.z0 + top.z1) / 2, 1, false)
  if (hollow) {
    const t = CAP_WALL
    // Inner surfaces have `aTop` = -1 (they stretch, and the shader keeps them faint).
    const inset = (s: Section, y = s.y): Section => ({ x: s.x - t, z0: s.z0 + t, z1: s.z1 - t, r: Math.max(0.01, s.r - t * 0.6), y, top: -1 })
    const innerFoot = inset(foot)
    const innerTop = inset(top, CAP_H - t)
    // Inner walls (facing the hollow), the inner ceiling, and the bottom rim of the wall.
    const innerWalls = [innerFoot, inset(lip), lerpSection(innerFoot, innerTop, 0.92, CAP_H - t - 0.4 * MM), innerTop]
    const ceiling = loft(innerWalls, true)
    fan(ceiling, 0, CAP_H - t, (top.z0 + top.z1) / 2, -1, true)
    loft([innerFoot, foot])
    // Stem socket (part of the cap, so the same clear plastic, denser): a solid round boss under the
    // top; the switch's cross goes up into it. Its triangles go first in the index: the cap is drawn
    // without depth writes, in index order, so the top face (and its print) is blended over it.
    const socket: number[] = []
    const addStemPart = (g: BufferGeometry) => {
      const base = positions.length / 3
      const p = g.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        positions.push(p.getX(i), p.getY(i), p.getZ(i))
        tops.push(2)
      }
      const gi = g.getIndex()
      if (gi) for (let i = 0; i < gi.count; i++) socket.push(base + gi.getX(i))
      g.dispose()
    }
    const boss = new CylinderGeometry(STEM_BOSS_R, STEM_BOSS_R, STEM_BOSS_H, 24)
    boss.translate(0, CAP_H - t - STEM_BOSS_H / 2, STEM_Z)
    addStemPart(boss)
    index.unshift(...socket)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('aTop', new BufferAttribute(new Float32Array(tops), 1))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function roundedRect(shape: Shape, x0: number, y0: number, x1: number, y1: number, r: number) {
  shape.moveTo(x0 + r, y0)
  shape.lineTo(x1 - r, y0)
  shape.quadraticCurveTo(x1, y0, x1, y0 + r)
  shape.lineTo(x1, y1 - r)
  shape.quadraticCurveTo(x1, y1, x1 - r, y1)
  shape.lineTo(x0 + r, y1)
  shape.quadraticCurveTo(x0, y1, x0, y1 - r)
  shape.lineTo(x0, y0 + r)
  shape.quadraticCurveTo(x0, y0, x0 + r, y0)
  return shape
}

/**
 * The raised homing bar of F and J (keycap coordinates: skirt base at y = 0): a small flattened
 * capsule on the top face, near its front edge. `aTop` = 0 so the keycap shader shades it like
 * the cap's own plastic (no print).
 */
export function homingBarGeometry(): BufferGeometry {
  const r = 0.018
  const g = new CapsuleGeometry(r, 0.12, 4, 12)
  g.rotateZ(Math.PI / 2)
  g.scale(1, 0.55, 1)
  g.translate(0, CAP_H, CAP_TOP.front - 0.07)
  g.setAttribute('aTop', new BufferAttribute(new Float32Array(g.getAttribute('position').count), 1))
  return g
}

/** Key well (local coordinates), where the plate sits. */
export const WELL = {
  x0: OX - WELL_MARGIN,
  x1: OX + KEYBOARD_WIDTH_U + WELL_MARGIN,
  z0: OZ - WELL_MARGIN,
  z1: OZ + KEYBOARD_ROWS + WELL_MARGIN,
} as const

/** Aluminium frame: a rounded slab with the key well cut out, bevelled edges. */
export function frameGeometry(): BufferGeometry {
  const bevel = 0.05
  const w = FRAME_W / 2 - bevel
  const h = FRAME_H / 2 - bevel
  const outer = roundedRect(new Shape(), -w, -h, w, h, 0.36)
  // The shape's y is -z (it is extruded along +z, then laid flat).
  outer.holes.push(roundedRect(new Shape(), WELL.x0 - bevel, -(WELL.z1 + bevel), WELL.x1 + bevel, -(WELL.z0 - bevel), 0.16))
  const g = new ExtrudeGeometry(outer, { depth: FRAME_TOP - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 })
  g.rotateX(-Math.PI / 2)
  g.translate(0, bevel, 0)
  return g
}

/** Paints a part: vertex colour and LED-window mask. */
function part(g: BufferGeometry, color: [number, number, number], glow = 0): BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g
  const count = geo.getAttribute('position').count
  const c = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) c.set(color, i * 3)
  geo.setAttribute('color', new BufferAttribute(c, 3))
  geo.setAttribute('aGlow', new BufferAttribute(new Float32Array(count).fill(glow), 1))
  geo.deleteAttribute('uv')
  return geo
}

const srgb = (hex: number): [number, number, number] => {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return [f((hex >> 16) & 255), f((hex >> 8) & 255), f(hex & 255)]
}

/**
 * The fixed part of a magnetic low-profile switch (origin: key centre on the plate): white
 * housing, mint top with the round stem collar, and the clear LED window at the south edge.
 */
export function switchGeometry(): BufferGeometry {
  const white = srgb(0xe9ebee)
  const shade = srgb(0xc4c7cc)
  const mint = srgb(0x86dcc4)
  // Stepped white housing: a wide base and a narrower upper body (so it reads as a 3D part).
  const base = new BoxGeometry(0.74, SWITCH_H * 0.62, 0.74)
  base.translate(0, (SWITCH_H * 0.62) / 2, 0)
  const body = new BoxGeometry(0.64, SWITCH_H * 0.38, 0.62)
  body.translate(0, SWITCH_H * 0.62 + (SWITCH_H * 0.38) / 2, 0.02)
  // Mint top with its round stem collar.
  const top = new BoxGeometry(0.5, 0.035, 0.38)
  top.translate(0, SWITCH_H + 0.0175, STEM_Z)
  const collar = new CylinderGeometry(0.15, 0.16, 0.07, 18, 1, true)
  collar.translate(0, SWITCH_H + 0.035, STEM_Z)
  return mergeGeometries([part(base, shade), part(body, white), part(top, mint), part(collar, mint)])
}

/** The switch's clear LED window at its south edge (origin: key centre on the plate), lit by its LED. */
export function ledWindowGeometry(): BufferGeometry {
  const g = new BoxGeometry(0.22, 0.012, 0.07)
  g.translate(0, SWITCH_H + 0.006, LED_Z)
  return g
}

/** Stem spacing of a 2 u plate-mounted stabilizer (23.8 mm between stems). */
export const STAB_SPACING = 23.8 * MM

/**
 * The pair of stabilizers of a 2 u key (origin: key centre on the plate): an open, dark grey
 * housing on each side of the switch with a lilac cross stem rising into the keycap.
 */
export function stabilizerGeometry(): BufferGeometry {
  const housing = srgb(0x5e5853)
  const lilac = srgb(0x8f7ad6)
  const w = 0.26
  const d = 0.52
  const t = 0.04
  const hh = SWITCH_H * 0.95
  const stemH = CAP_BOTTOM + 0.05 - PLATE_Y
  const parts: BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const x = (side * STAB_SPACING) / 2
    const box = (bw: number, bh: number, bd: number, px: number, py: number, pz: number, color: [number, number, number]) => {
      const b = new BoxGeometry(bw, bh, bd)
      b.translate(x + px, py, pz)
      parts.push(part(b, color))
    }
    // Open frame: two side rails, front and back bars, a low floor.
    box(t, hh, d, -(w - t) / 2, hh / 2, 0, housing)
    box(t, hh, d, (w - t) / 2, hh / 2, 0, housing)
    box(w, hh, t, 0, hh / 2, -(d - t) / 2, housing)
    box(w, hh, t, 0, hh / 2, (d - t) / 2, housing)
    box(w - 2 * t, 0.012, d - 2 * t, 0, 0.006, 0, housing)
    // Lilac slider and its cross stem up into the cap.
    box(0.15, hh * 0.8, 0.18, 0, hh * 0.4, STEM_Z, lilac)
    box(0.13, stemH, 0.04, 0, stemH / 2, STEM_Z, lilac)
    box(0.04, stemH, 0.13, 0, stemH / 2, STEM_Z, lilac)
  }
  return mergeGeometries(parts)
}

/**
 * The switch's moving stem (absolute coordinates): a round teal post with a light cross (+) on top
 * that goes up into the keycap's socket.
 */
export function stemGeometry(): BufferGeometry {
  const y0 = PLATE_Y + SWITCH_H
  const capInside = CAP_BOTTOM + CAP_H - CAP_WALL
  const y1 = capInside - STEM_BOSS_H - 0.015
  const y2 = capInside - 0.012
  const post = new CylinderGeometry(0.13, 0.13, y1 - y0, 24)
  post.translate(0, (y0 + y1) / 2, STEM_Z)
  const arm = (w: number, d: number) => {
    const g = new BoxGeometry(w, y2 - y1, d)
    g.translate(0, (y1 + y2) / 2, STEM_Z)
    return part(g, srgb(0xffffff))
  }
  return mergeGeometries([part(post, srgb(0x5fb3ad)), arm(STEM_CROSS, STEM_CROSS_T), arm(STEM_CROSS_T, STEM_CROSS)])
}

/**
 * Soft contact shadow under the case: a rounded-rectangle falloff computed per pixel, so it fades
 * to exactly zero well inside the texture (and the canvas): no visible box around the keyboard.
 * Board edges sit at ±0.8 (x) / ±0.74 (y) of the texture; alpha reaches 0 by ±0.88 / ±0.8.
 */
export function shadowTexture(): CanvasTexture {
  const W = 256
  const H = 128
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (ctx) {
    const img = ctx.createImageData(W, H)
    const bx = 0.78
    const by = 0.7
    const r = 0.12
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const px = Math.abs(((i + 0.5) / W) * 2 - 1)
        const py = Math.abs(((j + 0.5) / H) * 2 - 1)
        const qx = px - bx + r
        const qy = py - by + r
        const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
        const t = Math.min(1, Math.max(0, (d + 0.07) / 0.14))
        const a = 1 - t * t * (3 - 2 * t)
        img.data[(j * W + i) * 4 + 3] = Math.round(a * 255)
      }
    }
    ctx.putImageData(img, 0, 0)
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

/**
 * Baked ambient occlusion for the plate (as its colour map): dark under each key, a soft falloff
 * into the gaps and along the walls of the well.
 */
export function plateAoTexture(): CanvasTexture {
  const px = 32
  const c = document.createElement('canvas')
  c.width = Math.round((KEYBOARD_WIDTH_U + 2 * WELL_MARGIN) * px)
  c.height = Math.round((KEYBOARD_ROWS + 2 * WELL_MARGIN) * px)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.filter = 'blur(3.5px)'
    ctx.strokeStyle = 'rgba(0,0,0,0.95)'
    ctx.lineWidth = 6
    ctx.strokeRect(0, 0, c.width, c.height)
    ctx.fillStyle = 'rgba(0,0,0,1)'
    for (const p of KEY_LAYOUT) {
      ctx.beginPath()
      ctx.roundRect((p.x + WELL_MARGIN + 0.03) * px, (p.row + WELL_MARGIN + 0.03) * px, (p.w - 0.06) * px, 0.94 * px, 4)
      ctx.fill()
    }
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.flipY = false
  return t
}
