import { memo, useCallback, useLayoutEffect, useRef, type DragEvent, type KeyboardEvent } from 'react'
import { Box, HStack, Stack, Text, chakra } from '@chakra-ui/react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { LuCircle, LuHourglass, LuZap } from 'react-icons/lu'
import { describeKeycode, type Locale, type MacroStep } from '@open-air75he/protocol'
import { useLocale } from '../../i18n'
import { Hint } from '../common/Panel'

export const REC_COLOR = '#e5484d'

/** Stable React keys for steps: one id per step object (edits create new objects). */
const ids = new WeakMap<MacroStep, number>()
let nextId = 0
const stepId = (s: MacroStep) => {
  let id = ids.get(s)
  if (id === undefined) {
    id = nextId++
    ids.set(s, id)
  }
  return id
}

interface ChipLook {
  label: string
  title: string
  mark: string | null
}

function chipLook(step: MacroStep, locale: Locale, t: TFunction): ChipLook {
  if (step.kind === 'wait') return { label: `${step.ms} ms`, title: t('macros.stepWait', { ms: step.ms }), mark: null }
  const info = describeKeycode(step.code)
  return {
    label: info.label[locale] || '?',
    title: t(`macros.step_${step.kind}`, { key: info.name[locale] }),
    mark: step.kind === 'down' ? '↓' : step.kind === 'up' ? '↑' : null,
  }
}

interface StepChipProps {
  step: MacroStep
  index: number
  selected: boolean
  ignored: boolean
  onSelect: (i: number) => void
  onDragStart: (i: number) => void
  onDrop: (i: number) => void
}

/** Chip outline and text: waits are lighter and dashed; ignored waits are struck through. */
function chipStyle(wait: boolean, selected: boolean, ignored: boolean) {
  const border = selected ? 'brand.solid' : wait ? 'line.subtle' : 'keycap.border'
  return {
    h: wait ? '6' : '7',
    px: wait ? '1.5' : '2',
    fontSize: wait ? 'xs' : 'sm',
    fontFamily: wait ? 'mono' : undefined,
    fontWeight: wait ? '400' : '500',
    borderWidth: selected ? '2px' : '1px',
    borderStyle: wait ? 'dashed' : 'solid',
    borderColor: border,
    bg: selected ? 'brand.subtle' : 'transparent',
    color: ignored ? 'ink.faint' : wait ? 'ink.muted' : 'ink.strong',
    textDecoration: ignored ? 'line-through' : undefined,
    _hover: { borderColor: selected ? 'brand.solid' : 'keycap.hover' },
  } as const
}

/** One step as a chip: ↓ pressed, ↑ released, a key tapped, or a wait. Draggable to reorder. */
const StepChip = memo(function StepChip({ step, index, selected, ignored, onSelect, onDragStart, onDrop }: StepChipProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const look = chipLook(step, locale, t)
  const wait = step.kind === 'wait'
  return (
    <chakra.button
      type="button"
      draggable
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.effectAllowed = 'move'
        onDragStart(index)
      }}
      onDragOver={(e: DragEvent) => e.preventDefault()}
      onDrop={(e: DragEvent) => {
        e.preventDefault()
        onDrop(index)
      }}
      onClick={() => onSelect(index)}
      aria-pressed={selected}
      title={look.title}
      aria-label={look.title}
      display="inline-flex"
      alignItems="center"
      gap="1"
      rounded="md"
      whiteSpace="nowrap"
      cursor="grab"
      {...chipStyle(wait, selected, ignored)}
      _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '1px' }}
    >
      {wait && <LuHourglass size="11" />}
      {look.mark && (
        <Text as="span" color={step.kind === 'down' ? 'brand.fg' : 'ink.muted'} fontWeight="700">
          {look.mark}
        </Text>
      )}
      {look.label}
    </chakra.button>
  )
})

/** Shown when there are no steps (empty macro, or recording that hasn't caught anything yet). */
function EmptySteps({ recording, title }: { recording: boolean; title: string }) {
  const { t } = useTranslation()
  return (
    <Stack h="full" align="center" justify="center" gap="1.5" textAlign="center" color="ink.muted" pointerEvents="none">
      <Box color={recording ? REC_COLOR : 'ink.faint'}>{recording ? <LuCircle fill="currentColor" /> : <LuZap />}</Box>
      <Text fontSize="sm" color="ink.text">
        {title}
      </Text>
      {!recording && <Hint>{t('macros.emptyHint')}</Hint>}
    </Stack>
  )
}

export interface StepsBoxProps {
  steps: readonly MacroStep[]
  selected: number | null
  recording: boolean
  /** Waits don't count (fixed timing). */
  waitsIgnored: boolean
  emptyTitle: string
  max: number
  onSelect: (i: number | null) => void
  onMove: (from: number, to: number) => void
  onDelete: (i: number) => void
}

/** The steps as a wrapping row of chips: click to select, drag to reorder, Delete to remove. */
export function StepsBox({ steps, selected, recording, waitsIgnored, emptyTitle, max, onSelect, onMove, onDelete }: StepsBoxProps) {
  const { t } = useTranslation()
  const dragFrom = useRef<number | null>(null)
  // Stable handlers for the memoized chips; they call the latest props.
  const latest = useRef({ onSelect, onMove })
  useLayoutEffect(() => {
    latest.current = { onSelect, onMove }
  }, [onSelect, onMove])
  const select = useCallback((i: number) => latest.current.onSelect(i), [])
  const dragStart = useCallback((i: number) => {
    dragFrom.current = i
  }, [])
  const drop = useCallback((to: number) => {
    const from = dragFrom.current
    dragFrom.current = null
    if (from !== null && from !== to) latest.current.onMove(from, to)
  }, [])

  const onKeyDown = (e: KeyboardEvent) => {
    if (selected === null) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      onDelete(selected)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      onSelect(Math.min(Math.max(0, selected + (e.key === 'ArrowRight' ? 1 : -1)), steps.length - 1))
    } else if (e.key === 'Escape') onSelect(null)
  }

  return (
    <Box
      flex="1"
      minH="0"
      overflowY="auto"
      rounded="md"
      borderWidth="1px"
      borderColor={recording ? REC_COLOR : 'line.subtle'}
      p="2"
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={t('macros.steps')}
      _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
      onClick={(e) => e.target === e.currentTarget && onSelect(null)}
    >
      {steps.length === 0 ? (
        <EmptySteps recording={recording} title={emptyTitle} />
      ) : (
        <HStack gap="1" wrap="wrap" alignItems="center" onClick={(e) => e.target === e.currentTarget && onSelect(null)}>
          {steps.map((s, i) => (
            <StepChip
              key={stepId(s)}
              step={s}
              index={i}
              selected={!recording && i === selected}
              ignored={s.kind === 'wait' && waitsIgnored}
              onSelect={select}
              onDragStart={dragStart}
              onDrop={drop}
            />
          ))}
          {!recording && (
            <Text fontSize="xs" color="ink.faint" fontFamily="mono" ps="1">
              {t('macros.count', { count: steps.length, max })}
            </Text>
          )}
        </HStack>
      )}
    </Box>
  )
}
