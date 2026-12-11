import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from 'react'
import { EMPTY_DKS, EMPTY_MOD_TAP, type ColorMode, type SocdMode, type KeySettings, type Lighting, type SocdPair } from '@open-air75he/protocol'
import type { ModeFile } from '../app/modeFile'
import { History } from './history'
import { AUTOSAVE_MS, INITIAL, readMode } from './keyboardData'
import { LatestQueue } from './latestQueue'
import { applyPatch, capture, fullPatch, groupOf, keyId, laneOf, sendPatch, type Patch } from './patch'
import { useConnection } from './useConnection'
import { useSharedActions } from './useSharedActions'
import { KeyboardContext, KeyboardStore, type ChangeOptions, type KeyboardContextValue, type KeyboardState, type ModeOptions } from './keyboardContext'

/**
 * History scope: one keyboard session and one mode. Switching mode (the physical switch or the
 * header menu) or reconnecting clears it, so undo never edits a mode that isn't on screen.
 */
const historyScopeChanged = (a: KeyboardState, b: KeyboardState) =>
  a.api !== b.api || (a.mode !== null && b.mode !== null && a.mode.index !== b.mode.index)

export function KeyboardProvider({ children }: { children: ReactNode }) {
  const [state, setRenderState] = useState<KeyboardState>(INITIAL)
  /** Latest state, updated synchronously (history reads the values a change overwrites). */
  const stateRef = useRef<KeyboardState>(INITIAL)
  const [queue] = useState(() => new LatestQueue())
  const [history] = useState(() => new History())
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Change counter, to detect changes made during a save. */
  const changeSeq = useRef(0)
  /** Mode whose configuration is loaded (avoids reading it twice). */
  const modeIndexRef = useRef<number | null>(null)

  const setState = useCallback(
    (update: SetStateAction<KeyboardState>) => {
      const prev = stateRef.current
      const next = typeof update === 'function' ? update(prev) : update
      stateRef.current = next
      if (historyScopeChanged(prev, next)) history.clear()
      setRenderState(next)
    },
    [history],
  )

  const { release, connect, startDemo, disconnect, reload, expectRestart } = useConnection(setState, modeIndexRef)

  const { api, info } = state

  /** Re-reads the mode from the keyboard (after an error, to show the real state). */
  const resync = useCallback(async () => {
    if (!api || !info) return
    const all = await readMode(api, info)
    setState((s) => ({ ...s, ...all }))
  }, [api, info, setState])

  /** Persists to the keyboard's flash once in-flight changes have been sent. */
  const autoSave = useCallback(async () => {
    if (!api) return
    const seq = changeSeq.current
    await queue.idle()
    try {
      await api.save()
      // Changes made during the save keep it marked unsaved until the next save.
      if (seq === changeSeq.current) setState((s) => ({ ...s, unsaved: false }))
    } catch {
      // Stays unsaved; the next change retries.
    }
  }, [api, queue, setState])

  const scheduleSave = useCallback(() => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => void autoSave(), AUTOSAVE_MS)
  }, [autoSave])

  useEffect(() => () => clearTimeout(saveTimer.current), [])

  /**
   * Every edit goes through here. Optimistic: the UI updates immediately, the send goes through a
   * "latest wins" lane and an autosave is scheduled. The overwritten values are recorded in the
   * history (unless `record` is false: undo/redo themselves). On failure, the real state is
   * re-read, the history dropped and the error rethrown.
   */
  const apply = useCallback(
    async (patch: Patch, opts: ChangeOptions | undefined, record: boolean) => {
      const device = stateRef.current.api
      if (!device) return
      const before = capture(stateRef.current, patch)
      changeSeq.current += 1
      setState((s) => ({ ...applyPatch(s, patch), unsaved: true }))
      const after = stateRef.current
      if (record) history.record(opts?.group ?? groupOf(patch, before), opts?.group !== undefined, before, patch)
      try {
        await queue.run(laneOf(patch), () => sendPatch(device, patch, after))
        scheduleSave()
      } catch (e) {
        history.clear()
        await resync().catch(() => undefined)
        throw e
      }
    },
    [history, queue, resync, scheduleSave, setState],
  )

  const change = useCallback((patch: Patch, opts?: ChangeOptions) => apply(patch, opts, true), [apply])

  const undo = useCallback(async () => {
    const entry = history.takeUndo()
    if (entry) await apply(entry.before, undefined, false)
  }, [apply, history])

  const redo = useCallback(async () => {
    const entry = history.takeRedo()
    if (entry) await apply(entry.after, undefined, false)
  }, [apply, history])

  const importMode = useCallback(
    (p: ModeFile) =>
      change({
        keymap: new Map(p.keymaps.flatMap((codes, layer) => codes.map((c, i) => [keyId(layer, i), c] as const))),
        keySettings: new Map(p.keySettings.map((k, i) => [i, k])),
        customColors: new Map(p.customColors.map((c, i) => [i, c])),
        socd: p.socd,
        // A file without them (or with fewer) clears the rest: its keymap may use any slot.
        dks: new Map(stateRef.current.dks.map((_, i) => [i, p.dks?.[i] ?? EMPTY_DKS])),
        modTaps: new Map(stateRef.current.modTaps.map((_, i) => [i, p.modTaps?.[i] ?? EMPTY_MOD_TAP])),
        toggleKeys: new Map(stateRef.current.toggleKeys.map((_, i) => [i, p.toggleKeys?.[i] ?? 0])),
        socdModes: stateRef.current.socdModes.map((_, i) => p.socdModes?.[i] ?? 'last'),
        lighting: p.lighting,
        options: { gameMode: p.gameMode, snapTap: p.snapTap ?? true, brightness: p.brightness, name: p.name },
      }),
    [change],
  )

  const setKey = useCallback(
    (layer: number, index: number, code: number, opts?: ChangeOptions) => change({ keymap: new Map([[keyId(layer, index), code]]) }, opts),
    [change],
  )

  const setLayer = useCallback(
    (layer: number, codes: readonly number[], opts?: ChangeOptions) => change({ keymap: new Map(codes.map((c, i) => [keyId(layer, i), c])) }, opts),
    [change],
  )

  const setKeySettings = useCallback(
    (changes: ReadonlyMap<number, KeySettings>, opts?: ChangeOptions) => (changes.size > 0 ? change({ keySettings: changes }, opts) : Promise.resolve()),
    [change],
  )

  const setSocd = useCallback(
    (pairs: readonly SocdPair[], modes?: readonly SocdMode[], opts?: ChangeOptions) => change(modes ? { socd: pairs, socdModes: modes } : { socd: pairs }, opts),
    [change],
  )


  const setLighting = useCallback((l: Lighting, opts?: ChangeOptions) => change({ lighting: l }, opts), [change])

  const setCustomColors = useCallback(
    (changes: ReadonlyMap<number, readonly [number, number, number]>, opts?: ChangeOptions) =>
      changes.size > 0 ? change({ customColors: changes }, opts) : Promise.resolve(),
    [change],
  )

  const setColorMode = useCallback((m: ColorMode, opts?: ChangeOptions) => change({ colorMode: m }, opts), [change])

  const setOptions = useCallback(
    (o: Partial<ModeOptions>, opts?: ChangeOptions) => {
      const m = stateRef.current.mode
      if (!m) return Promise.resolve()
      return change(
        { options: { gameMode: o.gameMode ?? m.gameMode, snapTap: o.snapTap ?? m.snapTap, brightness: o.brightness ?? m.brightness, name: o.name ?? m.name } },
        opts,
      )
    },
    [change],
  )

  const switchMode = useCallback(
    async (index: number) => {
      if (!api || !info) return
      await api.setMode(index)
      const all = await readMode(api, info)
      modeIndexRef.current = all.mode.index
      setState((s) => ({ ...s, ...all }))
    },
    [api, info, setState],
  )

  const syncMode = useCallback(
    async (index: number) => {
      if (!api || !info || index === modeIndexRef.current) return
      modeIndexRef.current = index
      const all = await readMode(api, info)
      setState((s) => ({ ...s, ...all }))
    },
    [api, info, setState],
  )

  /** Saves now without waiting for the autosave. */
  const save = useCallback(async () => {
    clearTimeout(saveTimer.current)
    await autoSave()
  }, [autoSave])

  const { refreshMode, saveMacro, deleteMacro, setGamepad, restartKeyboard, refreshShared } = useSharedActions({
    api,
    info,
    queue,
    setState,
    modeIndexRef,
    flushSave: save,
    expectRestart,
  })

  /** Factory reset of the mode; undoable (undo writes the previous configuration back). */
  const resetDefaults = useCallback(async () => {
    if (!api || !info) return
    const before = fullPatch(stateRef.current)
    await queue.idle()
    await api.resetDefaults()
    const all = await readMode(api, info)
    setState((s) => ({ ...s, ...all, unsaved: false }))
    history.record('reset', false, before, fullPatch(stateRef.current))
  }, [api, info, queue, history, setState])

  const value = useMemo<KeyboardContextValue>(
    () => ({
      ...state,
      connect,
      startDemo,
      disconnect,
      reload,
      setKey,
      setLayer,
      setKeySettings,
      setSocd,
      setLighting,
      setCustomColors,
      setColorMode,
      setOptions,
      switchMode,
      syncMode,
      importMode,
      save,
      resetDefaults,
      release,
      change,
      undo,
      redo,
      history,
      refreshMode,
      saveMacro,
      deleteMacro,
      setGamepad,
      restartKeyboard,
      refreshShared,
    }),
    [
      refreshShared,
      refreshMode,
      saveMacro,
      deleteMacro,
      setGamepad,
      restartKeyboard,
      state,
      connect,
      startDemo,
      disconnect,
      reload,
      setKey,
      setLayer,
      setKeySettings,
      setSocd,
      setLighting,
      setCustomColors,
      setColorMode,
      setOptions,
      switchMode,
      syncMode,
      importMode,
      save,
      resetDefaults,
      release,
      change,
      undo,
      redo,
      history,
    ],
  )

  return <StoreProvider value={value}>{children}</StoreProvider>
}

/** Publishes the value through a stable store: subscribers re-render from it (see `useKeyboardSelect`). */
function StoreProvider({ value, children }: { value: KeyboardContextValue; children: ReactNode }) {
  const [store] = useState(() => new KeyboardStore(value))
  useLayoutEffect(() => store.set(value), [store, value])
  return <KeyboardContext.Provider value={store}>{children}</KeyboardContext.Provider>
}
