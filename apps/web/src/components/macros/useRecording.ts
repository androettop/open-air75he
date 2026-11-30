import { useEffect, useRef, useState } from 'react'
import type { Air75Device, MacroStep } from '@open-air75he/protocol'
import { useKeyboardSelect } from '../../state/keyboardContext'

/** Polls the recording until `signal` aborts or the keyboard stops it (the macro is full). */
async function pollRecording(api: Air75Device, signal: AbortSignal, onSteps: (steps: MacroStep[]) => void, onFull: (steps: MacroStep[]) => void) {
  while (!signal.aborted) {
    const r = await api.getRecording().catch(() => null)
    if (signal.aborted) return
    if (r && !r.recording) {
      onFull(r.steps)
      return
    }
    if (r) onSteps(r.steps)
    await new Promise((res) => setTimeout(res, 120))
  }
}

/** Live recording: the keyboard stores what is typed; polled to show the steps as they arrive. */
export function useRecording(onDone: (steps: MacroStep[]) => void) {
  const api = useKeyboardSelect((k) => k.api)
  const [recording, setRecording] = useState(false)
  const [preview, setPreview] = useState<MacroStep[]>([])
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])

  useEffect(() => {
    if (!api || !recording) return
    const controller = new AbortController()
    void pollRecording(api, controller.signal, setPreview, (steps) => {
      setRecording(false)
      done.current(steps)
    })
    return () => controller.abort()
  }, [api, recording])

  // Leaving the page stops a recording.
  useEffect(() => () => void api?.stopRecording().catch(() => undefined), [api])

  const start = async () => {
    if (!api) return
    setPreview([])
    await api.startRecording()
    setRecording(true)
  }
  const stop = async () => {
    if (!api) return
    setRecording(false)
    await api.stopRecording()
    const r = await api.getRecording()
    done.current(r.steps)
  }
  return { recording, preview, start, stop }
}

