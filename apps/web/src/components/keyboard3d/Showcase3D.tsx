import { useEffect, useRef } from 'react'
import { Box } from '@chakra-ui/react'
import '@fontsource-variable/nunito'
import { KEY_LAYOUT, KEYBOARD_WIDTH_U } from '@open-air75he/protocol'
import type { RGB } from '../keyboard/KeyboardView'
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
    const root = document.documentElement
    document.addEventListener('visibilitychange', onVisibility)
    reduce.addEventListener('change', start)
    window.addEventListener('pointermove', move, { passive: true })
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
