import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { Box, Button, Grid, HStack, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCheck, LuPlay, LuRotateCcw, LuSparkles, LuX } from 'react-icons/lu'
import { KEY_LAYOUT, type CalibrationState } from '@open-air75he/protocol'
import { Hint, Panel, Section } from '../components/common/Panel'
import { KeyCapture } from '../components/common/KeyCapture'
import { KeyChips, KeyProgress } from '../components/common/KeyProgress'
import { type KeyVisual } from '../components/keyboard/KeyboardView'
import { KeyboardStage } from '../app/stage'
import { toaster } from '../components/ui/toaster-store'
import { useKeyboard } from '../state/keyboardContext'
import { usePoll } from '../state/live'

const DONE = '#2f9e8f'
const IDLE: CalibrationState = { active: false, done: [], measuringRest: false, compensated: 0 }
/** Seconds to take the hands off the keyboard before the rest is measured. */
const HANDS_OFF_S = 3
const STEPS = [0, 1, 2] as const
/** With this many keys (or fewer) left, they are listed by name. */
const LIST_REMAINING = 16

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

function Steps({ step }: { step: number }) {
  const { t } = useTranslation()
  return (
    <Grid templateColumns="repeat(3, minmax(0, 1fr))" gap="4">
      {STEPS.map((i) => {
        const current = i === step
        const past = i < step
        return (
          <Stack key={i} gap="2" pt="2.5" borderTopWidth="2px" borderColor={past ? 'teal.solid' : current ? 'brand.solid' : 'line.subtle'}>
            <HStack gap="2">
              <Box
                flexShrink="0"
                boxSize="5"
                rounded="full"
                display="grid"
                placeItems="center"
                fontFamily="mono"
                fontSize="2xs"
                fontWeight="700"
                borderWidth="1.5px"
                borderColor={past ? 'teal.solid' : current ? 'brand.solid' : 'line.strong'}
                color={past ? 'teal.fg' : current ? 'brand.fg' : 'ink.faint'}
              >
                {past ? <LuCheck /> : i + 1}
              </Box>
              <Text fontSize="sm" fontWeight="600" color={current ? 'ink.strong' : 'ink.muted'} truncate>
                {t(`calibration.steps.${i}.0`)}
              </Text>
            </HStack>
            <Text fontSize="xs" color={current ? 'ink.muted' : 'ink.faint'} lineHeight="1.45">
              {t(`calibration.steps.${i}.1`)}
            </Text>
          </Stack>
        )
      })}
    </Grid>
  )
}

/** Factory travel restore, behind an inline confirmation. */
function FactoryReset({ disabled, onConfirm }: { disabled: boolean; onConfirm: () => void }) {
  const { t } = useTranslation()
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button variant="ghost" size="xs" color="ink.muted" alignSelf="flex-start" disabled={disabled} onClick={() => setAsking(true)}>
        <LuRotateCcw /> {t('calibration.reset')}
      </Button>
    )
  }
  return (
    <Stack gap="2" p="3" rounded="md" borderWidth="1px" borderColor="line.subtle">
      <Text fontSize="xs" color="ink.text" lineHeight="1.45">
        {t('calibration.resetConfirm')}
      </Text>
      <HStack gap="2">
        <Button
          size="xs"
          variant="outline"
          colorPalette="red"
          disabled={disabled}
          onClick={() => {
            setAsking(false)
            onConfirm()
          }}
        >
          {t('calibration.resetConfirmButton')}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setAsking(false)}>
          {t('common.cancel')}
        </Button>
      </HStack>
    </Stack>
  )
}

/**
 * Automatic calibration: measures every key's rest again, as the keyboard does when plugged in
 * (what fixes keys that act alone or respond badly after the sensors drift). A short countdown
 * first, so no hand is on the keyboard.
 */
function AutoCalibration({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation()
  const { api, info } = useKeyboard()
  const keys = info?.keys ?? KEY_LAYOUT.length
  const [left, setLeft] = useState<number | null>(null)
  const [measuring, setMeasuring] = useState(false)

  const counting = left !== null
  const measure = useEffectEvent(() => {
    if (!api) return
    setMeasuring(true)
    api
      .measureRest(keys)
      .then((n) => toaster.create({ type: 'success', title: t('calibration.auto.done'), description: n > 0 ? t('calibration.auto.compensated', { count: n }) : undefined }))
      .catch((e: unknown) => toaster.create({ type: 'error', title: t('calibration.error'), description: errorText(e) }))
      .finally(() => setMeasuring(false))
  })
  // Counts down while counting; at the end (unless cancelled) measures.
  useEffect(() => {
    if (!counting) return
    const tick = setInterval(() => setLeft((n) => (n === null || n <= 1 ? null : n - 1)), 1000)
    const go = setTimeout(measure, HANDS_OFF_S * 1000)
    return () => {
      clearInterval(tick)
      clearTimeout(go)
    }
  }, [counting])

  if (info && !info.rest) return null
  return (
    <Section title={t('calibration.auto.title')}>
      <Text fontSize="sm" color="ink.text" lineHeight="1.5">
        {t('calibration.auto.text')}
      </Text>
      {counting ? (
        <Stack gap="2">
          <Text fontSize="sm" fontWeight="600" color="ink.strong">
            {t('calibration.auto.handsOff', { count: left })}
          </Text>
          <Button variant="ghost" size="sm" color="ink.muted" alignSelf="flex-start" onClick={() => setLeft(null)}>
            <LuX /> {t('common.cancel')}
          </Button>
        </Stack>
      ) : (
        <Button colorPalette="brand" size="sm" alignSelf="flex-start" loading={measuring} disabled={disabled} onClick={() => setLeft(HANDS_OFF_S)}>
          <LuSparkles /> {t('calibration.auto.start')}
        </Button>
      )}
      <Hint>{t('calibration.auto.hint')}</Hint>
    </Section>
  )
}

export default function CalibrationPage() {
  const { t } = useTranslation()
  const { api, info } = useKeyboard()
  const keys = info?.keys ?? KEY_LAYOUT.length
  const [busy, setBusy] = useState(false)
  const state = usePoll((a) => a.calibration(0, keys), 150, IDLE)
  const done = state.done.filter(Boolean).length
  const remaining = KEY_LAYOUT.filter((k) => !state.done[k.index])

  const visuals = useMemo<KeyVisual[]>(
    () => KEY_LAYOUT.map((k) => (state.done[k.index] ? { tint: DONE, wash: DONE, sublegend: '✓' } : { state: state.active ? 'idle' : 'dim' })),
    [state],
  )

  const run = async (action: (device: NonNullable<typeof api>) => Promise<unknown>, ok: string) => {
    if (!api) return
    setBusy(true)
    try {
      await action(api)
      toaster.create({ type: 'success', title: ok })
    } catch (e) {
      toaster.create({ type: 'error', title: t('calibration.error'), description: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  // The firmware has no cancel: restarting clears the measurements, so finishing right after
  // applies none.
  const cancel = async (d: NonNullable<typeof api>) => {
    await d.calibration(1, keys)
    await d.calibration(2, keys)
  }

  const step = !state.active ? 0 : done < keys ? 1 : 2

  return (
    <>
      <KeyboardStage ariaLabel={t('calibration.keyboardAria')} visuals={visuals} />
      <Panel columns="280px minmax(0, 1fr) 300px" flex="1" minH="0">
        <AutoCalibration disabled={busy || state.active} />
        <Section title={t('calibration.eyebrow')} aside={<KeyCapture />} overflowY="auto">
          <Steps step={step} />
          {state.active ? (
            <Stack gap="3">
              <KeyProgress label={t('calibration.measured')} value={done} total={keys} />
              {remaining.length > 0 && remaining.length <= LIST_REMAINING && (
                <HStack gap="2" align="flex-start">
                  <Text fontSize="xs" color="ink.muted" flexShrink="0" pt="0.5">
                    {t('calibration.remaining', { count: remaining.length })}
                  </Text>
                  <KeyChips keys={remaining} />
                </HStack>
              )}
            </Stack>
          ) : (
            <Hint>{t('calibration.description')}</Hint>
          )}
        </Section>
        <Section title={t('calibration.title')}>
          {state.active ? (
            <Stack gap="2">
              <Button colorPalette="brand" size="sm" loading={busy} disabled={done === 0} onClick={() => void run((d) => d.calibration(2, keys), t('calibration.saved', { count: done }))}>
                <LuCheck /> {done > 0 ? t('calibration.finishCount', { count: done }) : t('calibration.finish')}
              </Button>
              <Button variant="ghost" size="sm" color="ink.muted" disabled={busy} onClick={() => void run(cancel, t('calibration.cancelled'))}>
                <LuX /> {t('common.cancel')}
              </Button>
            </Stack>
          ) : (
            <Button colorPalette="brand" size="sm" loading={busy} onClick={() => void run((d) => d.calibration(1, keys), t('calibration.started'))}>
              <LuPlay /> {t('calibration.start')}
            </Button>
          )}
          <Hint>{t('calibration.allModes')}</Hint>
          <Box mt="auto">
            <FactoryReset disabled={busy || state.active} onConfirm={() => void run((d) => d.calibration(3, keys), t('calibration.resetDone'))} />
          </Box>
        </Section>
      </Panel>
    </>
  )
}
