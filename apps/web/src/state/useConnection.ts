import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { Air75Device, HID_FILTERS, PROTOCOL_VERSION, deviceKind, isWebHidAvailable, type DeviceInfo } from '@open-air75he/protocol'
import { toaster } from '../components/ui/toaster-store'
import i18n from '../i18n'
import type { KeyboardState } from './keyboardContext'
import { INITIAL, message, readMode, readShared } from './keyboardData'
import { restoreSettings } from './configBackup'

/** After a firmware update: writes back the modes and settings read before it, and says so. */
async function restoreAfterUpdate(api: Air75Device, info: DeviceInfo) {
  try {
    if (await restoreSettings(api, info)) toaster.create({ type: 'success', title: i18n.t('firmware.restored'), description: i18n.t('firmware.restoredText') })
  } catch (e) {
    toaster.create({ type: 'error', title: i18n.t('firmware.restoreError'), description: message(e) })
  }
}

/** WebHID connection: pick (on request only), open and read the keyboard, and track unplugging. */
/** How long to wait for the keyboard to come back after a restart. */
const RESTART_TIMEOUT_MS = 12_000

export function useConnection(setState: Dispatch<SetStateAction<KeyboardState>>, modeIndexRef: RefObject<number | null>) {
  const deviceRef = useRef<HIDDevice | null>(null)
  /** Deadline while waiting for the keyboard to come back from a restart. */
  const restartUntil = useRef(0)

  /** The simulated keyboard, while in demo mode (kept across its simulated restarts). */
  const demoRef = useRef<Air75Device | null>(null)

  const attach = useCallback(async (device: HIDDevice, simulated?: Air75Device) => {
    deviceRef.current = device
    const kind = deviceKind(device)
    const demo = simulated !== undefined
    setState({ ...INITIAL, status: 'connecting', device, kind, demo })
    if (kind !== 'custom') {
      // Stock firmware or bootloader: only firmware updates are offered.
      setState({ ...INITIAL, status: 'ready', device, kind })
      return
    }
    try {
      const api = simulated ?? new Air75Device(device)
      await api.open()
      const info = await api.getInfo()
      if (info.protocol !== PROTOCOL_VERSION) {
        setState({ ...INITIAL, status: 'ready', device, kind, demo, api, info, outdated: true })
        return
      }
      await restoreAfterUpdate(api, info)
      const all = await readMode(api, info)
      const [colorMode, shared] = await Promise.all([api.getColorMode(), readShared(api, info.macros)])
      modeIndexRef.current = all.mode.index
      setState({ ...INITIAL, status: 'ready', device, kind, demo, api, info, colorMode, ...all, ...shared })
    } catch (e) {
      setState({ ...INITIAL, status: 'error', device, kind, demo, error: message(e) })
    }
  }, [setState, modeIndexRef])

  const release = useCallback(async () => {
    const device = deviceRef.current
    deviceRef.current = null
    demoRef.current = null
    setState(INITIAL)
    if (device?.opened) await device.close().catch(() => undefined)
  }, [setState])

  const connect = useCallback(async () => {
    if (!isWebHidAvailable()) return
    const [device] = await navigator.hid.requestDevice({ filters: HID_FILTERS })
    if (device) await attach(device)
  }, [attach])

  /** Demo mode: a keyboard simulated in the page (loaded on demand). */
  const startDemo = useCallback(async () => {
    const { DemoDevice } = await import('../demo/DemoDevice')
    const demo = new DemoDevice()
    demoRef.current = demo
    await attach(demo.hid, demo)
  }, [attach])

  /**
   * Connects to the keyboard with open-air75he if the browser already allows it (no click
   * needed): after an update. False if there is none.
   */
  const reconnect = useCallback(async () => {
    if (!isWebHidAvailable() || deviceRef.current) return false
    const device = (await navigator.hid.getDevices()).find((d) => deviceKind(d) === 'custom')
    if (!device) return false
    await attach(device)
    return true
  }, [attach])

  const disconnect = useCallback(async () => {
    const device = deviceRef.current
    await release()
    await device?.forget().catch(() => undefined)
  }, [release])

  const reload = useCallback(async () => {
    if (deviceRef.current) await attach(deviceRef.current, demoRef.current ?? undefined)
  }, [attach])

  /** The keyboard is about to restart: keep the session and reattach when it reappears. */
  const expectRestart = useCallback(() => {
    const demo = demoRef.current
    if (demo) {
      // The simulated keyboard "restarts" in a moment, keeping its configuration.
      setState((s) => ({ ...s, restarting: true }))
      setTimeout(() => void attach(demo.hid, demo), 900)
      return
    }
    restartUntil.current = Date.now() + RESTART_TIMEOUT_MS
    setState((s) => ({ ...s, restarting: true }))
  }, [setState, attach])

  // Never connects by itself (only `connect`, from a click). Unplugging the connected keyboard
  // goes back to the connect screen.
  useEffect(() => {
    if (!isWebHidAvailable()) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onDisconnect = (e: HIDConnectionEvent) => {
      if (e.device !== deviceRef.current) return
      deviceRef.current = null
      if (Date.now() < restartUntil.current) {
        // Restarting on purpose: wait for it (the connect screen shows "connecting").
        setState({ ...INITIAL, status: 'connecting', restarting: true })
        clearTimeout(timer)
        timer = setTimeout(() => {
          if (!deviceRef.current) setState(INITIAL)
        }, restartUntil.current - Date.now())
      } else {
        setState(INITIAL)
      }
    }
    const onConnect = (e: HIDConnectionEvent) => {
      if (deviceRef.current || Date.now() >= restartUntil.current || deviceKind(e.device) !== 'custom') return
      restartUntil.current = 0
      clearTimeout(timer)
      void attach(e.device)
    }
    navigator.hid.addEventListener('disconnect', onDisconnect)
    navigator.hid.addEventListener('connect', onConnect)
    return () => {
      clearTimeout(timer)
      navigator.hid.removeEventListener('disconnect', onDisconnect)
      navigator.hid.removeEventListener('connect', onConnect)
    }
  }, [setState, attach])

  return { attach, release, connect, reconnect, startDemo, disconnect, reload, expectRestart }
}
