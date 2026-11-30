import { useEffect, useRef } from 'react'
import { Box } from '@chakra-ui/react'
import { KEY_LAYOUT } from '@open-air75he/protocol'
import type { RGB } from '../keyboard/KeyboardView'
import { KeyboardScene } from './scene'

export type DemoScenario = 'unlock' | 'fail'
/** What the animation is showing (for the caption). */
export type DemoStep = 'boot' | 'type' | 'work' | 'ok' | 'ready' | 'wrong' | 'safe'

const LEDS = 96
const FRAME_MS = 33
const byName = new Map(KEY_LAYOUT.map((k) => [k.name, k.index]))
const idx = (name: string) => byName.get(name) ?? -1
const CHAR = new Set(KEY_LAYOUT.filter((k) => /^([A-Z0-9]|Space|[`\-=[\]\\;',./])$/.test(k.name)).map((k) => k.index))
const F_ROW = Array.from({ length: 12 }, (_, i) => idx(`F${i + 1}`))
const ENTER = idx('Enter')
const ESC = idx('Esc')
const BACKSPACE = idx('Backspace')
/** The passphrase typed in the demo. */
const TYPED = ['A', 'I', 'R', '7', '5', 'Space', 'H', 'E', '!'].map((n) => idx(n === '!' ? '1' : n))

const off = (): RGB[] => Array.from({ length: LEDS }, () => [0, 0, 0] as const)
const fill = (rgb: RGB): RGB[] => Array.from({ length: LEDS }, () => rgb)

/** The prompt: characters white, Enter green (pulsing), Backspace amber, Esc red, typed count on F. */
function prompt(t: number, typed: number): RGB[] {
  const leds = off()
  const pulse = 80 + Math.round(Math.abs(Math.sin(t * 3)) * 150)
  for (const i of CHAR) leds[i] = [190, 190, 190]
  leds[ENTER] = [0, pulse, 40]
  leds[BACKSPACE] = [200, 110, 0]
  leds[ESC] = [200, 0, 0]
  F_ROW.slice(0, typed).forEach((i) => (leds[i] = [255, 150, 0]))
  return leds
}

/** Normal lighting after unlocking: a gentle violet-blue wave. */
function wave(t: number, dim = 1): RGB[] {
  return Array.from({ length: LEDS }, (_, i): RGB => {
    const x = (KEY_LAYOUT[i]?.x ?? (i - 84) * 1.2) / 16
    const v = 0.55 + 0.45 * Math.sin(x * 6 - t * 2.2)
    return [Math.round(110 * v * dim), Math.round(70 * v * dim), Math.round(255 * v * dim)]
  })
}

interface Phase {
  step: DemoStep
  /** Seconds. */
  dur: number
  /** Lights at time `s` into the phase; may press keys. */
  draw: (s: number, t: number, press: (i: number, on: boolean) => void) => RGB[]
}

/** Typing the passphrase over `dur` seconds, pressing each key on the model. */
function typing(dur: number): Phase {
  return {
    step: 'type',
    dur,
    draw: (s, t, press) => {
      const per = dur / (TYPED.length + 1)
      const n = Math.min(TYPED.length, Math.floor(s / per))
      TYPED.forEach((k, i) => press(k, i === n && s % per < per * 0.5))
      if (n >= TYPED.length) press(ENTER, s % per < per * 0.5)
      return prompt(t, n)
    },
  }
}

/** Checking the passphrase: a blue bar sweeping left to right with the progress. */
const deriving: Phase = {
  step: 'work',
  dur: 1.1,
  draw: (s) => {
    const done = (s / 1.1) * 16.5
    return Array.from({ length: LEDS }, (_, i): RGB => {
      // Side bars: left one at the start, right one at the end.
      const x = KEY_LAYOUT[i]?.x ?? (i < 90 ? 0 : 16.5)
      return x <= done ? [0, 90, 255] : [0, 8, 30]
    })
  },
}
const flash = (step: DemoStep, rgb: RGB): Phase => ({ step, dur: 0.7, draw: () => fill(rgb) })
const boot: Phase = { step: 'boot', dur: 1.4, draw: (s, t) => (s < 0.5 ? off() : prompt(t, 0)) }

const SCENARIOS: Record<DemoScenario, Phase[]> = {
  unlock: [boot, typing(3), deriving, flash('ok', [0, 230, 80]), { step: 'ready', dur: 3.2, draw: (_s, t) => wave(t) }],
  fail: [
    boot,
    typing(2.2),
    deriving,
    flash('wrong', [230, 0, 0]),
    typing(2.2),
    deriving,
    flash('wrong', [230, 0, 0]),
    typing(2.2),
    deriving,
    flash('wrong', [230, 0, 0]),
    { step: 'safe', dur: 3.2, draw: (_s, t) => wave(t, 0.5) },
  ],
}

/**
 * The keyboard in 3D acting out encryption: the passphrase prompt at power-up, typing, the key
 * being derived, then unlocking — or three wrong tries and safe mode. Loops; `onStep` follows it.
 */
export default function SecurityDemo3D({ scenario, onStep, onUnsupported }: { scenario: DemoScenario; onStep: (s: DemoStep) => void; onUnsupported: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const stepRef = useRef(onStep)
  useEffect(() => {
    stepRef.current = onStep
  }, [onStep])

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
    scene.drawLegends(undefined)

    const phases = SCENARIOS[scenario]
    const total = phases.reduce((a, p) => a + p.dur, 0)
    const pressed = new Set<number>()
    const press = (i: number, on: boolean) => {
      if (i < 0 || pressed.has(i) === on) return
      if (on) pressed.add(i)
      else pressed.delete(i)
      scene.setPressed(i, on)
    }
    const start = performance.now()
    let last = -Infinity
    let lastStep: DemoStep | null = null
    let frame = 0
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      if (now - last < FRAME_MS) return
      last = now
      const t = (now - start) / 1000
      let s = t % total
      const phase = phases.find((p) => {
        if (s < p.dur) return true
        s -= p.dur
        return false
      }) ?? phases[phases.length - 1]
      if (phase.step !== 'type') for (const i of [...pressed]) press(i, false)
      scene.setLeds(phase.draw(s, t, press), 255)
      if (phase.step !== lastStep) {
        lastStep = phase.step
        stepRef.current(phase.step)
      }
    }
    frame = requestAnimationFrame(tick)
    const onVisibility = () => scene.setActive(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', onVisibility)
      resize.disconnect()
      canvas.remove()
      scene.dispose()
    }
  }, [scenario, onUnsupported])

  return <Box ref={box} role="img" aria-label="Air75 HE" position="relative" w="full" h="full" />
}
