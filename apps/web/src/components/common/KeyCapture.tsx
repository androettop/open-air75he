import { useEffect } from 'react'
import { HStack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuKeyboardOff } from 'react-icons/lu'
import type { Air75Device } from '@open-air75he/protocol'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { usePageActive } from '../../state/pageActive'

const RENEW_MS = 1000

/** Keeps the keyboard's HID output muted (the firmware releases it after 1.5 s unless renewed). */
function holdMute(api: Air75Device, signal: AbortSignal) {
  const send = (on: boolean) => api.setHidMute(on).catch(() => undefined)
  void send(true)
  const timer = setInterval(() => void send(true), RENEW_MS)
  signal.addEventListener('abort', () => {
    clearInterval(timer)
    void send(false)
  })
}

/** Stops the browser from reacting to keys (shortcuts, space-to-scroll, etc.). */
function blockBrowserKeys(signal: AbortSignal) {
  const block = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    e.preventDefault()
  }
  window.addEventListener('keydown', block, { capture: true, signal })
  window.addEventListener('keyup', block, { capture: true, signal })
}

/**
 * While mounted, keystrokes don't reach the host (not even the Windows key); the keyboard only
 * reports depth and LEDs. Renders as a small badge.
 */
export function KeyCapture() {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  // Release the capture when unfocused so the keyboard types in other windows again.
  const active = usePageActive()

  useEffect(() => {
    if (!api || !active) return
    const controller = new AbortController()
    holdMute(api, controller.signal)
    blockBrowserKeys(controller.signal)
    return () => controller.abort()
  }, [api, active])

  return (
    <HStack gap="1.5" fontSize="xs" color="ink.faint" title={t('capture.active')}>
      <LuKeyboardOff />
      <Text>{t('capture.short')}</Text>
    </HStack>
  )
}
