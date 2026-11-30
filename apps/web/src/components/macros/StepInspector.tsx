import { useMemo, useState } from 'react'
import { Button, HStack, IconButton, Input, InputGroup, SegmentGroup, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuArrowLeft, LuArrowRight, LuCopy, LuSearch, LuTrash2 } from 'react-icons/lu'
import { describeKeycode, type Macro, type MacroStep } from '@open-air75he/protocol'
import { isPlayable, macroDuration } from '../../app/macroFile'
import { useLocale } from '../../i18n'
import { Hint } from '../common/Panel'
import { Keycap } from '../keymap/Keycap'
import { searchKeycodes } from '../keymap/search'

/** Search box + results to pick a keycode (by default, those a macro can press). */
export function KeyPicker({ value, onPick, filter = isPlayable, hint }: { value: number; onPick: (code: number) => void; filter?: (code: number) => boolean; hint?: string }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchKeycodes(query, locale, false).filter((k) => filter(k.code)).slice(0, 24), [query, locale, filter])
  const info = describeKeycode(value)
  return (
    <Stack gap="2" minH="0" flex="1">
      <HStack gap="2.5">
        <Keycap size={44} legend={info.label[locale] || '?'} />
        <Stack gap="0" minW="0">
          <Text fontSize="sm" fontWeight="600" color="ink.strong" lineClamp={2}>
            {info.name[locale]}
          </Text>
          <Text fontSize="xs" color="ink.faint">
            {hint ?? t('macros.pickHint')}
          </Text>
        </Stack>
      </HStack>
      <InputGroup startElement={<LuSearch />}>
        <Input size="xs" placeholder={t('macros.searchKey')} aria-label={t('macros.searchKey')} value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
      </InputGroup>
      {query.trim() && (
        <HStack gap="1" wrap="wrap" overflowY="auto" minH="0" alignContent="flex-start">
          {results.length === 0 ? (
            <Hint>{t('palette.noResults', { query: query.trim() })}</Hint>
          ) : (
            results.map((k) => (
              <Button
                key={k.code}
                size="2xs"
                variant={k.code === value ? 'solid' : 'outline'}
                colorPalette={k.code === value ? 'brand' : undefined}
                title={k.name[locale]}
                onClick={() => {
                  onPick(k.code)
                  setQuery('')
                }}
              >
                {k.label[locale] || k.name[locale]}
              </Button>
            ))
          )}
        </HStack>
      )}
    </Stack>
  )
}

const WAIT_PRESETS = [10, 50, 100, 250, 500, 1000]

function WaitEditor({ ms, ignored, onChange }: { ms: number; ignored: boolean; onChange: (ms: number) => void }) {
  const { t } = useTranslation()
  return (
    <Stack gap="1.5">
      <HStack gap="2">
        <Input
          type="number"
          size="xs"
          w="24"
          min={0}
          max={60000}
          value={ms}
          aria-label={t('macros.waitMs')}
          onChange={(e) => onChange(Math.min(60000, Math.max(0, Math.round(Number(e.currentTarget.value) || 0))))}
        />
        <Text fontSize="xs" color="ink.muted">
          ms
        </Text>
      </HStack>
      <HStack gap="1" wrap="wrap">
        {WAIT_PRESETS.map((v) => (
          <Button key={v} size="2xs" variant={ms === v ? 'solid' : 'outline'} onClick={() => onChange(v)}>
            {v}
          </Button>
        ))}
      </HStack>
      {ignored && <Hint>{t('macros.waitIgnored')}</Hint>}
    </Stack>
  )
}

function NoStep({ macro }: { macro: Macro }) {
  const { t } = useTranslation()
  return (
    <Stack gap="2" p="3" h="full">
      <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
        {t('macros.stepTitle')}
      </Text>
      <Hint>{macro.steps.length > 0 ? t('macros.selectStep') : t('macros.clickKeys')}</Hint>
      {macro.steps.length > 0 && (
        <Text fontSize="xs" color="ink.muted" mt="auto">
          {t('macros.summary', { steps: macro.steps.length, ms: macroDuration(macro) })}
        </Text>
      )}
    </Stack>
  )
}

export interface InspectorProps {
  macro: Macro
  index: number | null
  onChange: (steps: MacroStep[], select?: number | null) => void
}

/** Edits the selected step: what it does, its key or its duration, and where it sits. */
export function StepInspector({ macro, index, onChange }: InspectorProps) {
  const { t } = useTranslation()
  const step = index !== null ? macro.steps[index] : undefined
  if (index === null || !step) return <NoStep macro={macro} />
  const steps = macro.steps
  const last = steps.length - 1
  const set = (s: MacroStep) => onChange(steps.map((x, i) => (i === index ? s : x)))
  const move = (to: number) => {
    const next = [...steps]
    ;[next[index], next[to]] = [next[to], next[index]]
    onChange(next, to)
  }
  const changeKind = (kind: MacroStep['kind']) => {
    if (kind === step.kind) return
    set(kind === 'wait' ? { kind: 'wait', ms: 50 } : { kind, code: step.kind === 'wait' ? 0x04 : step.code })
  }
  return (
    <Stack gap="2.5" p="3" h="full" minH="0" overflowY="auto">
      <HStack justify="space-between">
        <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
          {t('macros.stepN', { n: index + 1 })}
        </Text>
        <HStack gap="0.5">
          <IconButton size="2xs" variant="ghost" aria-label={t('macros.moveLeft')} title={t('macros.moveLeft')} disabled={index === 0} onClick={() => move(index - 1)}>
            <LuArrowLeft />
          </IconButton>
          <IconButton size="2xs" variant="ghost" aria-label={t('macros.moveRight')} title={t('macros.moveRight')} disabled={index === last} onClick={() => move(index + 1)}>
            <LuArrowRight />
          </IconButton>
          <IconButton size="2xs" variant="ghost" aria-label={t('macros.duplicate')} title={t('macros.duplicate')} onClick={() => onChange([...steps.slice(0, index + 1), { ...step }, ...steps.slice(index + 1)], index + 1)}>
            <LuCopy />
          </IconButton>
          <IconButton size="2xs" variant="ghost" color="fg.error" aria-label={t('macros.deleteStep')} title={t('macros.deleteStep')} onClick={() => onChange(steps.filter((_, i) => i !== index), last > 0 ? Math.min(index, last - 1) : null)}>
            <LuTrash2 />
          </IconButton>
        </HStack>
      </HStack>
      <SegmentGroup.Root size="xs" value={step.kind} onValueChange={(e) => e.value && changeKind(e.value as MacroStep['kind'])} aria-label={t('macros.kind')}>
        <SegmentGroup.Indicator />
        <SegmentGroup.Items items={(['tap', 'down', 'up', 'wait'] as const).map((k) => ({ value: k, label: t(`macros.kind_${k}`) }))} flex="1" justifyContent="center" />
      </SegmentGroup.Root>
      {step.kind === 'wait' ? (
        <WaitEditor ms={step.ms} ignored={macro.fixedDelay > 0} onChange={(ms) => set({ kind: 'wait', ms })} />
      ) : (
        <KeyPicker value={step.code} onPick={(code) => set({ kind: step.kind, code })} />
      )}
    </Stack>
  )
}
