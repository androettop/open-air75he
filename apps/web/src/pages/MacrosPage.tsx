import { useMemo, useState } from 'react'
import { HStack, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuRepeat, LuRepeat1 } from 'react-icons/lu'
import { KEY_LAYOUT, KC_MACRO, type Macro, type MacroRepeat, type MacroStep } from '@open-air75he/protocol'
import { MACRO_TINT } from '../app/keycodeDisplay'
import { EMPTY_MACRO, MacroFileError, downloadMacro, isPlayable, parseMacroFile, simplifySteps } from '../app/macroFile'
import { navigate, takeIntent } from '../app/routes'
import { KeyboardStage } from '../app/stage'
import { KeyCapture } from '../components/common/KeyCapture'
import { Panel } from '../components/common/Panel'
import type { KeyGesture, KeyVisual } from '../components/keyboard/KeyboardView'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { MacroOptions } from '../components/macros/MacroOptions'
import { MacroToolbar } from '../components/macros/MacroToolbar'
import { SlotList } from '../components/macros/SlotList'
import { StepInspector } from '../components/macros/StepInspector'
import { REC_COLOR, StepsBox } from '../components/macros/StepsBox'
import { useRecording } from '../components/macros/useRecording'
import { toaster } from '../components/ui/toaster-store'
import { useKeyboard } from '../state/keyboardContext'
import { useDepthFeed, type LiveFeed } from '../state/live'
import { useLayerState } from '../state/liveLayerContext'
import { useMacroDraft, type SaveStatus } from '../state/useMacroDraft'

/** The bottom area minus its padding. */
const PANEL_H = 'calc({sizes.layout.content} - 32px)'
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const REPEAT_ICONS: Record<MacroRepeat, typeof LuRepeat> = { once: LuRepeat1, hold: LuRepeat, toggle: LuRepeat }

/** Keys that play this macro (outlined); while recording, the live depth of every key. */
function useStage(slot: number, feed: LiveFeed<readonly number[]>) {
  const { keymaps } = useKeyboard()
  const triggers = useMemo(() => new Set(keymaps.flatMap((codes) => codes.flatMap((c, i) => (c === KC_MACRO + slot ? [i] : [])))), [keymaps, slot])
  const visuals = useMemo<KeyVisual[]>(
    () => KEY_LAYOUT.map((k) => (triggers.has(k.index) ? { tint: MACRO_TINT, sublegend: `M${slot + 1}` } : { state: 'idle' })),
    [triggers, slot],
  )
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: (i) => {
        const d = feed.get()[i] ?? 0
        return d > 0.05 ? { fill: d, fillColor: REC_COLOR, outline: d > 0.4 ? REC_COLOR : undefined } : null
      },
    }),
    [feed],
  )
  return { visuals, live }
}

function StatusLine({ recording, status, error }: { recording: boolean; status: SaveStatus; error: string | null }) {
  const { t } = useTranslation()
  const text = recording ? t('macros.recordingNow') : { saving: t('topbar.saving'), saved: t('topbar.saved'), error: error ?? t('common.error'), idle: '' }[status]
  return (
    <Text fontSize="xs" color={recording ? REC_COLOR : status === 'error' ? 'fg.error' : 'ink.faint'} ms="auto" truncate>
      {text}
    </Text>
  )
}

function RepeatHint({ repeat }: { repeat: MacroRepeat }) {
  const { t } = useTranslation()
  const Icon = REPEAT_ICONS[repeat]
  return (
    <HStack gap="1.5" fontSize="xs" color="ink.faint">
      <Icon size="12" />
      <Text truncate>{t(`macros.repeatHint_${repeat}`)}</Text>
    </HStack>
  )
}

/** Which slot to open: the one asked for by another view, else the first macro. */
function initialSlot(macros: readonly unknown[]) {
  const asked = takeIntent('macros').macroSlot
  if (asked !== undefined) return asked
  return Math.max(0, macros.findIndex((m) => m !== null))
}

export default function MacrosPage() {
  const { t } = useTranslation()
  const { api, info, macros, keymaps, deleteMacro } = useKeyboard()
  const live = useLayerState()
  const [slot, setSlot] = useState(() => initialSlot(macros))
  const { macro, update, replace, flush, status, error } = useMacroDraft(slot)
  const [selected, setSelected] = useState<number | null>(null)
  const maxSteps = info?.macroSteps ?? 120
  const exists = Boolean(macros[slot])
  const current = macro ?? EMPTY_MACRO

  const setSteps = (steps: MacroStep[], select?: number | null) => {
    if (steps.length > maxSteps) toaster.create({ type: 'warning', title: t('macros.full', { max: maxSteps }) })
    update({ ...current, steps: steps.slice(0, maxSteps) })
    if (select !== undefined) setSelected(select)
  }
  /** Inserts after the selected step (or at the end) and selects the last one inserted. */
  const insert = (add: MacroStep[]) => {
    if (add.length === 0) return
    const at = selected !== null ? selected + 1 : current.steps.length
    setSteps([...current.steps.slice(0, at), ...add, ...current.steps.slice(at)], Math.min(at + add.length - 1, maxSteps - 1))
  }

  const rec = useRecording(insert)
  const feed = useDepthFeed(info?.keys ?? KEY_LAYOUT.length, rec.recording)
  const stage = useStage(slot, feed)

  const selectSlot = (s: number) => {
    if (rec.recording) return
    void flush()
    setSlot(s)
    setSelected(null)
  }

  // Clicking a key sets the selected step's key, or adds a tap of it.
  const onKeyGesture = (g: KeyGesture) => {
    if (g.phase !== 'start' || rec.recording || !macro) return
    const code = keymaps[0]?.[g.index] ?? 0
    if (!isPlayable(code)) {
      toaster.create({ type: 'info', title: t('macros.notPlayable') })
      return
    }
    const step = selected !== null ? current.steps[selected] : undefined
    if (step && step.kind !== 'wait') setSteps(current.steps.map((s, i) => (i === selected ? { kind: step.kind, code } : s)))
    else insert([{ kind: 'tap', code }])
  }

  const move = (from: number, to: number) => {
    const next = [...current.steps]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setSteps(next, to)
  }

  const play = async () => {
    if (!api) return
    try {
      if (live.playingMacro === slot) await api.playMacro(null)
      else {
        await flush()
        await api.playMacro(slot)
      }
    } catch (e) {
      toaster.create({ type: 'error', title: t('macros.playError'), description: errorText(e) })
    }
  }

  const importFile = async (file: File) => {
    try {
      const m: Macro = parseMacroFile(await file.text())
      update({ ...m, steps: m.steps.slice(0, maxSteps) })
      setSelected(null)
      toaster.create({ type: 'success', title: t('macros.imported', { name: m.name || t('macros.unnamed', { n: slot + 1 }) }) })
    } catch (e) {
      toaster.create({ type: 'error', title: t('macros.importError'), description: e instanceof MacroFileError ? t(`macros.importError_${e.message}`) : errorText(e) })
    }
  }

  const remove = async () => {
    try {
      replace(EMPTY_MACRO)
      setSelected(null)
      await deleteMacro(slot)
    } catch (e) {
      toaster.create({ type: 'error', title: t('macros.deleteError'), description: errorText(e) })
    }
  }

  const steps = rec.recording ? rec.preview : current.steps
  const editable = Boolean(macro) && !rec.recording

  return (
    <>
      <KeyboardStage ariaLabel={t('macros.keyboardAria')} visuals={stage.visuals} live={rec.recording ? stage.live : undefined} onKeyGesture={onKeyGesture} />
      {/* Fixed height: only the slot list, the steps and the inspector scroll, not the page. */}
      <Panel columns="220px minmax(0, 1fr) 270px" h={{ lg: PANEL_H }} gridTemplateRows={{ lg: 'minmax(0, 1fr)' }}>
        <SlotList slot={slot} onSelect={selectSlot} />
        <Stack gap="2.5" p="3" minH="0" h="full">
          <MacroOptions macro={current} slot={slot} disabled={!editable} onChange={update} />
          <HStack gap="1.5">
            <MacroToolbar
              ready={Boolean(macro)}
              recording={rec.recording}
              exists={exists}
              hasSteps={current.steps.length > 0}
              hasWaits={current.steps.some((s) => s.kind === 'wait')}
              playing={live.playingMacro === slot}
              onRecord={() => void rec.start().catch((e: unknown) => toaster.create({ type: 'error', title: t('macros.recordError'), description: errorText(e) }))}
              onStopRecording={() => void rec.stop()}
              onAdd={(s) => insert([s])}
              onPlay={() => void play()}
              onSimplify={() => setSteps(simplifySteps(current.steps), null)}
              onRemoveWaits={() => setSteps(current.steps.filter((s) => s.kind !== 'wait'), null)}
              onClear={() => setSteps([], null)}
              onImport={(f) => void importFile(f)}
              onExport={() => downloadMacro(current, slot)}
              onAssign={() => navigate('keymap', { category: 'macros' })}
              onDelete={() => void remove()}
            />
            <StatusLine recording={rec.recording} status={status} error={error} />
            {rec.recording && <KeyCapture />}
          </HStack>
          <StepsBox
            steps={steps}
            selected={selected}
            recording={rec.recording}
            waitsIgnored={current.fixedDelay > 0}
            emptyTitle={rec.recording ? t('macros.recordingEmpty') : exists ? t('macros.noSteps') : t('macros.emptyTitle', { n: slot + 1 })}
            max={maxSteps}
            onSelect={setSelected}
            onMove={move}
            onDelete={(i) => setSteps(current.steps.filter((_, j) => j !== i), current.steps.length > 1 ? Math.min(i, current.steps.length - 2) : null)}
          />
          <RepeatHint repeat={current.repeat} />
        </Stack>
        <StepInspector macro={current} index={editable ? selected : null} onChange={setSteps} />
      </Panel>
    </>
  )
}
