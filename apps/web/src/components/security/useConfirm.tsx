import { useRef, useState } from 'react'
import type { Air75Device, ConfirmPurpose } from '@open-air75he/protocol'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { ConfirmDialog } from './ConfirmDialog'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Asks the keyboard, then waits until Enter or Esc is pressed there (or it times out). */
async function waitForKeyboard(api: Air75Device, purpose: ConfirmPurpose, cancelled: () => boolean): Promise<boolean> {
  await api.requestConfirm(purpose)
  for (;;) {
    await sleep(150)
    if (cancelled()) return false
    const s = await api.getSecurity().catch(() => null)
    if (s && s.confirming === null) return purpose === 'read' ? s.readGranted : !s.encrypted
  }
}

/**
 * `ask(purpose)` asks for a confirmation on the keyboard (Enter confirms, Esc refuses) and resolves
 * with the result; `dialog` shows what to do meanwhile.
 */
export function useConfirm() {
  const api = useKeyboardSelect((k) => k.api)
  const [pending, setPending] = useState<{ purpose: ConfirmPurpose; started: number } | null>(null)
  const cancelled = useRef(false)

  const ask = async (purpose: ConfirmPurpose): Promise<boolean> => {
    if (!api) return false
    cancelled.current = false
    setPending({ purpose, started: Date.now() })
    try {
      return await waitForKeyboard(api, purpose, () => cancelled.current)
    } finally {
      setPending(null)
    }
  }
  const cancel = () => {
    cancelled.current = true
    void api?.cancelConfirm().catch(() => undefined)
  }

  const dialog = pending ? <ConfirmDialog purpose={pending.purpose} started={pending.started} onCancel={cancel} /> : null
  return { ask, dialog }
}
