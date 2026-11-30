import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button, HStack, IconButton, Input, Menu, Portal, Switch, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuDownload, LuEllipsis, LuPlay, LuSquare, LuTrash2, LuUpload } from 'react-icons/lu'
import { ROUTINE_MAX_NODES, ROUTINE_SLOTS, nodeType, type RoutineStatus, type RoutineSummary } from '@open-air75he/protocol'
import { downloadRoutine, parseRoutineFile, RoutineFileError } from '../app/routineFile'
import { TEMPLATES, emptyRoutine, fromRoutine, makeNode, toRoutine, updateNode, type EdRoutine, type TemplateId } from '../app/routineModel'
import { StageContent } from '../app/stage'
import { Panel } from '../components/common/Panel'
import { NodeInspector } from '../components/routines/NodeInspector'
import { FormatContext, LiveSensorsContext, LiveVarsContext } from '../components/routines/formatContext'
import { NodePalette } from '../components/routines/NodePalette'
import { RoutineCanvas, type Selection } from '../components/routines/RoutineCanvas'
import { RoutineList } from '../components/routines/RoutineList'
import { TemplateGallery } from '../components/routines/TemplateGallery'
import { NODE_W } from '../components/routines/layout'
import type { FormatCtx } from '../components/routines/format'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard } from '../state/keyboardContext'
import { usePoll } from '../state/live'
import { useRoutineDraft } from '../state/useRoutineDraft'

const PANEL_H = 'calc({sizes.layout.content} - 32px)'
const NO_STATUS: RoutineStatus = { running: 0, disabled: false, vars: [0, 0, 0, 0, 0, 0, 0, 0] }
const VAR_IDS = [0, 1, 2, 3, 4, 5, 6, 7]
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Routine name, on/off, try it, and the less frequent actions; floats over the canvas. */
function Toolbar({ routine, slot, running, status, onChange, onRun, onImport, onDelete }: {
  routine: EdRoutine
  slot: number
  running: boolean
  status: string
  onChange: (r: EdRoutine) => void
  onRun: () => void
  onImport: (f: File) => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const file = useRef<HTMLInputElement>(null)
  return (
    <HStack position="absolute" left="3" top="3" gap="2" p="1.5" bg="surface.raised" rounded="md" borderWidth="1px" borderColor="line.subtle" boxShadow="sm" zIndex="2">
      <Input size="xs" w="36" maxLength={12} placeholder={t('routines.unnamed', { n: slot + 1 })} aria-label={t('routines.name')} value={routine.name} onChange={(e) => onChange({ ...routine, name: e.currentTarget.value })} />
      <Switch.Root size="sm" colorPalette="brand" checked={routine.enabled} onCheckedChange={(e) => onChange({ ...routine, enabled: e.checked })}>
        <Switch.HiddenInput />
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Switch.Label fontSize="xs">{t('routines.enabled')}</Switch.Label>
      </Switch.Root>
      <Button size="xs" variant="outline" onClick={onRun} title={t('routines.runHint')}>
        {running ? <LuSquare /> : <LuPlay />} {running ? t('routines.stop') : t('routines.run')}
      </Button>
      <Menu.Root positioning={{ placement: 'bottom-start' }}>
        <Menu.Trigger asChild>
          <IconButton size="xs" variant="ghost" aria-label={t('routines.more')}>
            <LuEllipsis />
          </IconButton>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content minW="52">
              <Menu.Item value="import" onSelect={() => file.current?.click()}>
                <LuUpload /> {t('routines.import')}
              </Menu.Item>
              <Menu.Item value="export" onSelect={() => downloadRoutine(toRoutine(routine), slot)}>
                <LuDownload /> {t('routines.export')}
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item value="delete" color="fg.error" _hover={{ bg: 'bg.error', color: 'fg.error' }} onSelect={onDelete}>
                <LuTrash2 /> {t('routines.delete')}
              </Menu.Item>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (f) onImport(f)
        }}
      />
      <Text fontSize="xs" color="ink.faint" minW="16">
        {status}
      </Text>
    </HStack>
  )
}

/** Live values of the 8 variables (what the routines store). */
function Variables({ vars }: { vars: number[] }) {
  const { t } = useTranslation()
  return (
    <HStack position="absolute" right="3" top="3" gap="1" p="1.5" bg="surface.raised" rounded="md" borderWidth="1px" borderColor="line.subtle" zIndex="2" title={t('routines.varsHint')}>
      {VAR_IDS.map((i) => (
        <HStack key={i} gap="1" px="1.5" fontSize="xs" fontFamily="mono">
          <Text color="ink.faint">V{i + 1}</Text>
          <Text color="ink.strong">{vars[i] ?? 0}</Text>
        </HStack>
      ))}
    </HStack>
  )
}

const NO_SENSORS: number[] = []

/** Live values of the shown routine's sensor nodes (node id → value), polled twice a second. */
function useLiveSensors(slot: number, routine: EdRoutine | null): ReadonlyMap<string, number> | null {
  const hasSensors = routine?.nodes.some((n) => n.type >= 96 && n.type <= 108) ?? false
  const count = routine?.nodes.length ?? 0
  const values = usePoll((a) => a.getRoutineSensors(slot, count), 500, NO_SENSORS, hasSensors)
  return useMemo(() => (routine && values.length ? new Map(routine.nodes.map((n, i) => [n.id, values[i] ?? 0])) : null), [routine, values])
}

export default function RoutinesPage() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { api, info, macros } = useKeyboard()
  const [slot, setSlot] = useState(0)
  const [summaries, setSummaries] = useState<(RoutineSummary | null)[]>(() => Array(ROUTINE_SLOTS).fill(null))
  const [selection, setSelection] = useState<Selection>(null)
  const status = usePoll((a) => a.getRoutineStatus(), 500, NO_STATUS)

  const refresh = useCallback(
    async (s: number) => {
      if (!api) return
      const summary = await api.getRoutineSummary(s).catch(() => null)
      setSummaries((list) => list.map((x, i) => (i === s ? summary : x)))
    },
    [api],
  )
  useEffect(() => {
    if (!api) return
    let cancelled = false
    void api.getRoutineSummaries(ROUTINE_SLOTS).then((list) => {
      if (!cancelled) setSummaries(list)
    })
    return () => {
      cancelled = true
    }
  }, [api])

  const draft = useRoutineDraft(slot, (s) => void refresh(s))
  const routine = draft.routine
  // Same array while the values don't change, so the variable nodes only re-render on a change.
  const varsKey = status.vars.join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const liveVars = useMemo(() => status.vars, [varsKey])
  const sensors = useLiveSensors(slot, summaries[slot] !== null ? routine : null)
  const fmt = useMemo<FormatCtx>(() => ({ t, locale, macros, routines: summaries }), [t, locale, macros, summaries])

  const select = (s: number) => {
    void draft.flush()
    setSlot(s)
    setSelection(null)
  }
  /** Shows the first free slot (where the template gallery is). */
  const goToFree = () => {
    const free = summaries.findIndex((x) => x === null)
    if (free >= 0) select(free)
  }
  /** Creates a routine in this slot if it is empty, else in the first free one. */
  const create = (template: TemplateId | null) => {
    const free = summaries[slot] === null ? slot : summaries.findIndex((s) => s === null)
    if (free < 0 || !api) return
    const r = template ? TEMPLATES[template].build(t(`routines.template.${template}`).slice(0, 12)) : emptyRoutine()
    void draft.flush().then(async () => {
      await api.setRoutine(free, toRoutine(r))
      await refresh(free)
      // Same slot: the editor won't reload it by itself, so show what was just written.
      if (free === slot) draft.replace(r, true)
      else setSlot(free)
      setSelection(null)
    })
  }
  const toggle = async (s: number, enabled: boolean) => {
    if (s === slot && routine) return draft.update({ ...routine, enabled })
    if (!api) return
    const r = await api.getRoutine(s)
    if (r) await api.setRoutine(s, { ...r, enabled })
    await refresh(s)
  }
  const add = (type: number) => {
    if (!routine) return
    if (routine.nodes.length >= ROUTINE_MAX_NODES) return toaster.create({ type: 'warning', title: t('routines.full', { max: ROUTINE_MAX_NODES }) })
    const right = Math.max(...routine.nodes.map((n) => n.x)) + NODE_W + 48
    const node = makeNode(type, right, routine.nodes[0]?.y ?? 64)
    draft.update({ ...routine, nodes: [...routine.nodes, node] })
    setSelection({ kind: 'node', id: node.id })
  }
  const setTrigger = (type: number) => {
    const trigger = routine?.nodes[0]
    if (!routine || !trigger || trigger.type === type) return
    draft.update(updateNode(routine, trigger.id, (n) => ({ ...n, type, args: (nodeType(type)?.params ?? []).map((p) => p.default) })))
    setSelection({ kind: 'node', id: trigger.id })
  }
  const running = (status.running & (1 << slot)) !== 0
  const run = async () => {
    if (!api) return
    try {
      await draft.flush()
      await api.runRoutine(running ? null : slot)
    } catch (e) {
      toaster.create({ type: 'error', title: t('routines.runError'), description: errorText(e) })
    }
  }
  const importFile = async (f: File) => {
    try {
      draft.update(fromRoutine(parseRoutineFile(await f.text())))
      setSelection(null)
    } catch (e) {
      toaster.create({ type: 'error', title: t('routines.importError'), description: e instanceof RoutineFileError ? t(`routines.importError_${e.message}`) : errorText(e) })
    }
  }
  const remove = async () => {
    if (!api) return
    draft.replace(emptyRoutine())
    setSelection(null)
    await api.eraseRoutine(slot).catch((e: unknown) => toaster.create({ type: 'error', title: t('routines.deleteError'), description: errorText(e) }))
    await refresh(slot)
  }
  const saveText = { saving: t('topbar.saving'), saved: t('topbar.saved'), error: draft.error ?? t('common.error'), idle: '' }[draft.status]
  const stored = summaries[slot] !== null

  return (
    <>
      <StageContent>
        <FormatContext.Provider value={fmt}>
          {routine && stored ? (
            <>
              <LiveVarsContext.Provider value={liveVars}>
              <LiveSensorsContext.Provider value={sensors}>
              <RoutineCanvas
                routine={routine}
                selection={selection}
                maxNodes={ROUTINE_MAX_NODES}
                onChange={draft.update}
                onSelect={setSelection}
                onFull={() => toaster.create({ type: 'warning', title: t('routines.full', { max: ROUTINE_MAX_NODES }) })}
              />
              </LiveSensorsContext.Provider>
              </LiveVarsContext.Provider>
              <Toolbar routine={routine} slot={slot} running={running} status={saveText} onChange={draft.update} onRun={() => void run()} onImport={(f) => void importFile(f)} onDelete={() => void remove()} />
              <Variables vars={status.vars} />
            </>
          ) : (
            <TemplateGallery slot={slot} onCreate={create} />
          )}
        </FormatContext.Provider>
      </StageContent>
      {(status.disabled || info?.safeMode) && (
        <Alert.Root status="warning" size="sm" rounded="md">
          <Alert.Indicator />
          <Alert.Description fontSize="xs">{t('routines.safeMode')}</Alert.Description>
        </Alert.Root>
      )}
      <Panel columns="230px minmax(0, 1fr) 300px" h={{ lg: PANEL_H }} gridTemplateRows={{ lg: 'minmax(0, 1fr)' }}>
        <RoutineList slot={slot} summaries={summaries} running={status.running} onSelect={select} onToggle={(s, on) => void toggle(s, on)} onNew={goToFree} />
        <NodePalette triggerType={routine?.nodes[0]?.type ?? 1} onAdd={add} onTrigger={setTrigger} />
        {routine && stored ? (
          <NodeInspector routine={routine} selection={selection} fmt={fmt} maxNodes={ROUTINE_MAX_NODES} onChange={draft.update} onSelect={setSelection} />
        ) : (
          <Box />
        )}
      </Panel>
    </>
  )
}
