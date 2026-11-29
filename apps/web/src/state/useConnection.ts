import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { Air75Device, HID_FILTERS, PROTOCOL_VERSION, deviceKind, isWebHidAvailable } from '@open-air75he/protocol'
import type { KeyboardState } from './keyboardContext'
import { INITIAL, message, readMode } from './keyboardData'

/** WebHID connection: pick, open and read the keyboard, and track plug/unplug events. */
export function useConnection(setState: Dispatch<SetStateAction<KeyboardState>>, modeIndexRef: RefObject<number | null>) {
  const deviceRef = useRef<HIDDevice | null>(null)

  const attach = useCallback(async (device: HIDDevice) => {
    deviceRef.current = device
    const kind = deviceKind(device)
    setState({ ...INITIAL, status: 'connecting', device, kind })
    if (kind !== 'custom') {
      // Stock firmware or bootloader: only firmware updates are offered.
      setState({ ...INITIAL, status: 'ready', device, kind })
      return
    }
    try {
      const api = new Air75Device(device)
      await api.open()
      const info = await api.getInfo()
      if (info.protocol !== PROTOCOL_VERSION) {
        setState({ ...INITIAL, status: 'ready', device, kind, api, info, outdated: true })
        return
      }
      const all = await readMode(api, info.keys, info.layers)
      const colorMode = await api.getColorMode()
      modeIndexRef.current = all.mode.index
      setState({ ...INITIAL, status: 'ready', device, kind, api, info, colorMode, ...all })
    } catch (e) {
      setState({ ...INITIAL, status: 'error', device, kind, error: message(e) })
    }
  }, [setState, modeIndexRef])

  const release = useCallback(async () => {
    const device = deviceRef.current
    deviceRef.current = null
    setState(INITIAL)
    if (device?.opened) await device.close().catch(() => undefined)
  }, [setState])

  const connect = useCallback(async () => {
    if (!isWebHidAvailable()) return
    const [device] = await navigator.hid.requestDevice({ filters: HID_FILTERS })
    if (device) await attach(device)
  }, [attach])

  const disconnect = useCallback(async () => {
    const device = deviceRef.current
    await release()
    await device?.forget().catch(() => undefined)
  }, [release])

  const reload = useCallback(async () => {
    if (deviceRef.current) await attach(deviceRef.current)
  }, [attach])

  // Reconnect an already authorized keyboard on load and react to plug/unplug events.
  useEffect(() => {
    if (!isWebHidAvailable()) return
    let cancelled = false
    void navigator.hid.getDevices().then((devices) => {
      const known = devices.find((d) => deviceKind(d) !== 'unknown')
      if (!cancelled && known && !deviceRef.current) void attach(known)
    })
    const onConnect = (e: HIDConnectionEvent) => {
      if (!deviceRef.current && deviceKind(e.device) !== 'unknown') void attach(e.device)
    }
    const onDisconnect = (e: HIDConnectionEvent) => {
      if (e.device === deviceRef.current) {
        deviceRef.current = null
        setState(INITIAL)
      }
    }
    navigator.hid.addEventListener('connect', onConnect)
    navigator.hid.addEventListener('disconnect', onDisconnect)
    return () => {
      cancelled = true
      navigator.hid.removeEventListener('connect', onConnect)
      navigator.hid.removeEventListener('disconnect', onDisconnect)
    }
  }, [attach, setState])

  return { attach, release, connect, disconnect, reload }
}
