import { useEffect, useRef } from 'react'
import { Box } from '@chakra-ui/react'
import '@fontsource-variable/nunito'
import { KEY_LAYOUT, KEYBOARD_WIDTH_U } from '@open-air75he/protocol'
import type { RGB } from '../keyboard/KeyboardView'
import { KeySounds } from './keySound'
import { LEGEND_FONT } from './legends'
import { BAR_LEDS, LEFT_BAR_LED, RIGHT_BAR_LED } from './model'
import { KeyboardScene } from './scene'

/** Wave colour (one violet hue; brightness travels across the columns). */
const VIOLET: RGB = [124, 64, 255]
const LEDS = 96
/** Columns per second the wave travels, its wavelength (key units) and the LED refresh (ms). */
const SPEED = 5
const WAVELENGTH = 9
const FRAME_MS = 33

/** Horizontal position (key units) of each LED: key centres, and the side bars just outside. */
const LED_X: readonly number[] = Array.from({ length: LEDS }, (_, i) => {
  const key = KEY_LAYOUT[i]
  if (key) return key.x + key.w / 2
  if (i >= LEFT_BAR_LED && i < LEFT_BAR_LED + BAR_LEDS) return -0.6
  if (i >= RIGHT_BAR_LED && i < RIGHT_BAR_LED + BAR_LEDS) return KEYBOARD_WIDTH_U + 0.6
  return 0
})

/** Layout key for each `KeyboardEvent.code` (the Fn key never reaches the browser). */
const CODE_KEY: Record<string, string> = {
  Escape: 'Esc', PrintScreen: 'PrintScreen', Insert: 'Insert', Delete: 'Delete', Backquote: '`', Minus: '-', Equal: '=',
  Backspace: 'Backspace', PageUp: 'PageUp', Tab: 'Tab', BracketLeft: '[', BracketRight: ']', Backslash: '\\', PageDown: 'PageDown',
  CapsLock: 'CapsLock', Semicolon: ';', Quote: "'", Enter: 'Enter', NumpadEnter: 'Enter', Home: 'Home', ShiftLeft: 'Left Shift',
  Comma: ',', Period: '.', Slash: '/', ShiftRight: 'Right Shift', ArrowUp: 'Up Arrow', End: 'End', ControlLeft: 'Left Ctrl',
  MetaLeft: 'Left Win', AltLeft: 'Left Alt', Space: 'Space', AltRight: 'Right Alt', ControlRight: 'Right Ctrl',
  ArrowLeft: 'Left Arrow', ArrowDown: 'Down Arrow', ArrowRight: 'Right Arrow',
}
for (let i = 1; i <= 12; i++) CODE_KEY[`F${i}`] = `F${i}`
for (let i = 0; i <= 9; i++) CODE_KEY[`Digit${i}`] = `${i}`
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') CODE_KEY[`Key${c}`] = c
const KEY_INDEX = new Map(KEY_LAYOUT.map((p) => [p.name, p.index]))
const keyOf = (code: string) => {
  const name = CODE_KEY[code]
  return name === undefined ? undefined : KEY_LAYOUT[KEY_INDEX.get(name) ?? -1]
}

/** One frame of the violet wave at time `t` (seconds), or a still, evenly lit frame for `null`. */
function waveFrame(t: number | null): RGB[] {
  return LED_X.map((x) => {
    const level = t === null ? 0.85 : 0.12 + 0.88 * (0.5 + 0.5 * Math.cos(((x - t * SPEED) / WAVELENGTH) * Math.PI * 2)) ** 2
    return [Math.round(VIOLET[0] * level), Math.round(VIOLET[1] * level), Math.round(VIOLET[2] * level)]
  })
}

/**
 * The Air75 HE in 3D as a showcase for the connect screen: no keyboard involved, the lighting is
 * a simulated violet wave (still with reduced motion). Fills its parent's box. Lazy-loaded with
 * three.js; renders only
 * while the page is visible and the wave or the gentle mouse tilt changes something.
 */
export default function Showcase3D({ onUnsupported }: { onUnsupported: () => void }) {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    let scene: KeyboardScene
    try {
      scene = new KeyboardScene()
    } catch {
      onUnsupported()
      return
    }
    const canvas = scene.canvas
    canvas.style.display = 'block'
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    el.append(canvas)
    const resize = new ResizeObserver(() => scene.resize(el.clientWidth, el.clientHeight))
    resize.observe(el)
    scene.resize(el.clientWidth, el.clientHeight)
    let alive = true
    // The legend font loads on first use: redraw the legends once it's there.
    void document.fonts
      .load(`700 24px ${LEGEND_FONT}`, 'Aa1!')
      .catch(() => undefined)
      .then(() => {
        if (alive) scene.drawLegends(undefined)
      })

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = -Infinity
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      if (now - last < FRAME_MS) return
      last = now
      scene.setLeds(waveFrame(now / 1000), 255)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    const start = () => {
      stop()
      if (document.hidden) return
      if (reduce.matches) scene.setLeds(waveFrame(null), 255)
      else frame = requestAnimationFrame(tick)
    }
    const onVisibility = () => {
      scene.setActive(!document.hidden)
      start()
    }
    // Gentle tilt towards the pointer (none with reduced motion); rests when it leaves the window.
    const move = (e: PointerEvent) => {
      if (reduce.matches || e.pointerType === 'touch') return
      const r = el.getBoundingClientRect()
      scene.setPointer(((e.clientX - (r.left + r.width / 2)) / window.innerWidth) * 1.4, ((e.clientY - (r.top + r.height / 2)) / window.innerHeight) * 1.4)
    }
    // Touch: dragging a finger over the keyboard tilts it, as far as the mouse does at the window
    // edges when the finger reaches the canvas edges; rests on release.
    const touch = (e: PointerEvent) => {
      if (reduce.matches || e.pointerType !== 'touch') return
      const r = el.getBoundingClientRect()
      const k = 0.75
      scene.setPointer(((e.clientX - (r.left + r.width / 2)) / (r.width / 2)) * k, ((e.clientY - (r.top + r.height / 2)) / (r.height / 2)) * k)
    }
    const rest = () => scene.setPointer(null)
    const release = (e: PointerEvent) => {
      if (e.pointerType === 'touch') rest()
    }
    el.style.touchAction = 'none'
    const lost = (e: Event) => {
      e.preventDefault()
      onUnsupported()
    }
    // Typing on the page, clicking or tapping a key presses it on the model, with its sound (the
    // page keeps its normal keyboard behaviour: nothing is blocked). A key can be held by several
    // sources at once (the keyboard, each pointer): it goes down with the first, up with the last.
    const sounds = new KeySounds()
    const holds = new Map<number, number>()
    const hold = (index: number, on: boolean) => {
      const before = holds.get(index) ?? 0
      const after = Math.max(0, before + (on ? 1 : -1))
      if (after > 0) holds.set(index, after)
      else holds.delete(index)
      if (before > 0 === after > 0) return
      const key = KEY_LAYOUT[index]
      scene.setPressed(index, on)
      sounds.play(on ? 'press' : 'release', key.name === 'Space' ? 'space' : key.w >= 2 ? 'wide' : 'normal')
    }
    const typed = new Map<string, number>()
    const keydown = (e: KeyboardEvent) => {
      const key = keyOf(e.code)
      if (!key || typed.has(e.code)) return
      typed.set(e.code, key.index)
      hold(key.index, true)
    }
    const keyup = (e: KeyboardEvent) => {
      const index = typed.get(e.code)
      if (index === undefined) return
      typed.delete(e.code)
      hold(index, false)
    }
    const pointers = new Map<number, number>()
    const pointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const index = scene.keyAt(e.clientX, e.clientY)
      if (index < 0) return
      pointers.set(e.pointerId, index)
      hold(index, true)
    }
    const pointerUp = (e: PointerEvent) => {
      const index = pointers.get(e.pointerId)
      if (index === undefined) return
      pointers.delete(e.pointerId)
      hold(index, false)
    }
    const hover = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') el.style.cursor = scene.keyAt(e.clientX, e.clientY) >= 0 ? 'pointer' : ''
    }
    const releaseAll = () => {
      typed.clear()
      pointers.clear()
      holds.clear()
      scene.releaseAll()
    }
    const root = document.documentElement
    document.addEventListener('visibilitychange', onVisibility)
    reduce.addEventListener('change', start)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', keyup)
    window.addEventListener('blur', releaseAll)
    el.addEventListener('pointerdown', pointerDown)
    el.addEventListener('pointermove', hover)
    window.addEventListener('pointerup', pointerUp)
    window.addEventListener('pointercancel', pointerUp)
    root.addEventListener('pointerleave', rest)
    el.addEventListener('pointerdown', touch)
    el.addEventListener('pointermove', touch)
    el.addEventListener('pointerup', release)
    el.addEventListener('pointercancel', release)
    canvas.addEventListener('webglcontextlost', lost)
    start()
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', onVisibility)
      reduce.removeEventListener('change', start)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', releaseAll)
      el.removeEventListener('pointerdown', pointerDown)
      el.removeEventListener('pointermove', hover)
      window.removeEventListener('pointerup', pointerUp)
      window.removeEventListener('pointercancel', pointerUp)
      sounds.dispose()
      root.removeEventListener('pointerleave', rest)
      el.removeEventListener('pointerdown', touch)
      el.removeEventListener('pointermove', touch)
      el.removeEventListener('pointerup', release)
      el.removeEventListener('pointercancel', release)
      canvas.removeEventListener('webglcontextlost', lost)
      resize.disconnect()
      canvas.remove()
      scene.dispose()
    }
  }, [onUnsupported])

  return <Box ref={box} role="img" aria-label="Air75 HE" position="relative" w="full" h="full" />
}
