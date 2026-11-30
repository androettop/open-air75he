import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Air75Device, DeviceInfo, GamepadSettings, Macro } from '@open-air75he/protocol'
import type { KeyboardState } from './keyboardContext'
import { readMode } from './keyboardData'
import type { LatestQueue } from './latestQueue'

interface Deps {
  api: Air75Device | null
  info: DeviceInfo | null
  queue: LatestQueue
  setState: Dispatch<SetStateAction<KeyboardState>>
  modeIndexRef: RefObject<number | null>
  /** Saves pending mode edits now. */
  flushSave: () => Promise<void>
  expectRestart: () => void
}

/** Actions on what all modes share (macros, gamepad) and re-reading the mode after key changes. */
export function useSharedActions({ api, info, queue, setState, modeIndexRef, flushSave, expectRestart }: Deps) {
  const refreshMode = useCallback(async () => {
    if (!api || !info) return
    // Let pending edits land first, so the read reflects them.
    await queue.idle()
    const all = await readMode(api, info.keys, info.layers)
    modeIndexRef.current = all.mode.index
    const colorMode = await api.getColorMode()
    setState((s) => ({ ...s, ...all, colorMode }))
  }, [api, info, queue, setState, modeIndexRef])

  const readMacro = useCallback(
    async (slot: number) => {
      if (!api) return
      const summary = await api.getMacroSummary(slot)
      setState((s) => ({ ...s, macros: s.macros.map((m, i) => (i === slot ? summary : m)) }))
    },
    [api, setState],
  )

  const saveMacro = useCallback(
    async (slot: number, macro: Macro) => {
      if (!api || !info) return
      await queue.idle()
      await api.setMacro(slot, macro, info.macroSteps)
      await readMacro(slot)
    },
    [api, info, queue, readMacro],
  )

  const deleteMacro = useCallback(
    async (slot: number) => {
      if (!api) return
      await queue.idle()
      await api.eraseMacro(slot)
      await readMacro(slot)
    },
    [api, queue, readMacro],
  )

  const setGamepad = useCallback(
    async (settings: GamepadSettings) => {
      if (!api) return
      let prev: KeyboardState['gamepad'] = null
      setState((s) => {
        prev = s.gamepad
        return s.gamepad ? { ...s, gamepad: { ...s.gamepad, settings } } : s
      })
      try {
        const gamepad = await api.setGamepad(settings)
        setState((s) => ({ ...s, gamepad }))
      } catch (e) {
        setState((s) => ({ ...s, gamepad: prev }))
        throw e
      }
    },
    [api, setState],
  )

  const restartKeyboard = useCallback(async () => {
    if (!api) return
    await flushSave()
    expectRestart()
    await api.restart()
    // Let go of the device before it disappears: some WebHID bridges (e.g. the Firefox add-on's
    // helper) spin and leak memory when a device they hold open goes away.
    await api.close().catch(() => undefined)
  }, [api, flushSave, expectRestart])

  /** Re-reads what all modes share (after unlocking encrypted macros, for instance). */
  const refreshShared = useCallback(async () => {
    if (!api || !info) return
    const macros = await api.getMacroSummaries(info.macros)
    setState((s) => ({ ...s, macros }))
  }, [api, info, setState])

  return { refreshMode, saveMacro, deleteMacro, setGamepad, restartKeyboard, refreshShared }
}
