import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Air75Device } from '@open-air75he/protocol'
import { useKeyboardSelect } from './keyboardContext'
import { usePageActive } from './pageActive'

/** Waits `ms`, or less if aborted. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(t)
      resolve()
    }, { once: true })
  })
}

/** Polling loop: calls `onValue` with each reading until `signal` aborts. */
async function pollLoop<T>(read: () => Promise<T>, intervalMs: number, signal: AbortSignal, onValue: (v: T) => void): Promise<void> {
  while (!signal.aborted) {
    try {
      const v = await read()
      if (!signal.aborted) onValue(v)
    } catch {
      // A lost request doesn't stop the loop.
    }
    await sleep(intervalMs, signal)
  }
}

/** Runs a polling loop while the keyboard is connected, enabled and the page active. */
function usePollLoop<T>(read: (api: Air75Device) => Promise<T>, intervalMs: number, enabled: boolean, onValue: (v: T) => void) {
  const api = useKeyboardSelect((k) => k.api)
  // Don't talk to the keyboard while the page is unfocused (the simulated one is never in the way).
  const demo = useKeyboardSelect((k) => k.demo)
  const active = usePageActive() || demo
  const readOnce = useEffectEvent((device: Air75Device) => read(device))
  const emit = useEffectEvent((v: T) => onValue(v))

  useEffect(() => {
    if (!api || !enabled || !active) return
    const controller = new AbortController()
    void pollLoop(() => readOnce(api), intervalMs, controller.signal, emit)
    return () => controller.abort()
  }, [api, intervalMs, enabled, active])
}

/** Polls the keyboard while mounted, waiting `intervalMs` between readings (React state: for slow, low-rate values). */
export function usePoll<T>(read: (api: Air75Device) => Promise<T>, intervalMs: number, initial: T, enabled = true): T {
  const [value, setValue] = useState<T>(initial)
  const last = useRef('')
  // Only update on change, so an idle keyboard causes no re-renders.
  usePollLoop(read, intervalMs, enabled, (v) => {
    const key = JSON.stringify(v)
    if (key === last.current) return
    last.current = key
    setValue(v)
  })
  return value
}

/**
 * Latest value of a high-rate reading, outside React: canvases and small widgets subscribe and
 * read it on their own frame, so readings never re-render the tree.
 */
export interface LiveFeed<T> {
  get: () => T
  /** Called after each changed reading. */
  subscribe: (listener: () => void) => () => void
}

class Feed<T> implements LiveFeed<T> {
  private value: T
  private key = ''
  private readonly listeners = new Set<() => void>()

  constructor(initial: T) {
    this.value = initial
  }

  get = () => this.value

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  push(v: T, key: string) {
    if (key === this.key) return
    this.key = key
    this.value = v
    for (const l of this.listeners) l()
  }
}

/** Polls into a feed (no React state): the returned object is stable. */
function usePollFeed<T>(read: (api: Air75Device) => Promise<T>, intervalMs: number, initial: T, enabled: boolean): LiveFeed<T> {
  const [feed] = useState(() => new Feed<T>(initial))
  usePollLoop(read, intervalMs, enabled, (v) => feed.push(v, String(v)))
  return feed
}

/** Live depth of each key (0..1). */
export function useDepthFeed(keys: number, enabled = true): LiveFeed<readonly number[]> {
  return usePollFeed(async (api) => (await api.getDepths(keys)).map((d) => d / 1000), 25, EMPTY, enabled)
}

/** Live magnetic field at each key (ADC counts, signed); `lights` also shows it on the LEDs. */
export function useFieldFeed(keys: number, lights: { full: number } | null, enabled = true): LiveFeed<readonly number[]> {
  return usePollFeed((api) => api.getField(keys, lights), 16, EMPTY, enabled)
}

/** Live color of each LED. */
export function useLedFeed(leds: number, enabled = true): LiveFeed<readonly (readonly [number, number, number])[]> {
  // The keyboard renders a frame every 20 ms; a read takes a few ms, so a 12 ms pause catches
  // every frame (duplicates are skipped).
  return usePollFeed((api) => api.getLedColors(leds), 12, EMPTY_LEDS, enabled)
}

const EMPTY: readonly number[] = []
const EMPTY_LEDS: readonly (readonly [number, number, number])[] = []
