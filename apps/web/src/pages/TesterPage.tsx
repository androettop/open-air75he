import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Box, Button, Grid, HStack, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCircleCheck, LuRotateCcw } from 'react-icons/lu'
import { DEFAULT_KEY_SETTINGS, DEPTH_FULL, KEY_LAYOUT, TRAVEL_MM } from '@open-air75he/protocol'
import { formatMm, keyName } from '../app/keys'
import { Hint, Panel, Section } from '../components/common/Panel'
import { KeyCapture } from '../components/common/KeyCapture'
import { KeyChips, KeyProgress } from '../components/common/KeyProgress'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { KeyboardStage } from '../app/stage'
import { useLocale } from '../i18n'
import { useKeyboard } from '../state/keyboardContext'
import { useDepthFeed } from '../state/live'

const PRESSED = '#2f9e8f'
const MOVING = '#9e9ea7'
/** Below this depth (0..1) a key counts as at rest. */
const AT_REST = 0.02
/** With this many keys (or fewer) left, they are listed by name. */
const LIST_REMAINING = 16

/** Session summary shown by the panel (replaced only when something in it changes). */
interface Summary {
  tested: number
  /** Keys down right now. */
  now: number
  /** Most keys held down at the same time. */
  together: number
  /** Keys off their rest position, in layout order. */
  moving: readonly number[]
  /** Keys not tested yet. */
  remaining: readonly number[]
}

const ALL_KEYS = KEY_LAYOUT.map((k) => k.index)
const FRESH: Summary = { tested: 0, now: 0, together: 0, moving: [], remaining: ALL_KEYS }

/**
 * What the session has seen so far (keys that actuated at least once, each key's deepest reading),
 * updated on every depth reading outside React. The panel re-renders only when the summary changes;
 * the keyboard and depth bars read the rest each frame.
 */
class Track {
  readonly tested = new Uint8Array(KEY_LAYOUT.length)
  readonly peak = new Float32Array(KEY_LAYOUT.length)
  depths: readonly number[] = []
  actuation: readonly number[] = []
  private summary = FRESH
  private readonly listeners = new Set<() => void>()

  getSummary = () => this.summary

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  depth = (i: number) => this.depths[i] ?? 0
  pressed = (i: number) => this.depth(i) >= (this.actuation[i] ?? 1)

  update(depths: readonly number[], actuation: readonly number[]) {
    this.depths = depths
    this.actuation = actuation
    let now = 0
    let testedChanged = false
    const moving: number[] = []
    for (const i of ALL_KEYS) {
      const d = this.depth(i)
      if (d > AT_REST) moving.push(i)
      if (d > this.peak[i]) this.peak[i] = d
      if (!this.pressed(i)) continue
      now += 1
      if (!this.tested[i]) {
        this.tested[i] = 1
        testedChanged = true
      }
    }
    const prev = this.summary
    const together = Math.max(prev.together, now)
    const sameMoving = moving.length === prev.moving.length && moving.every((k, j) => k === prev.moving[j])
    if (!testedChanged && sameMoving && now === prev.now && together === prev.together) {
      this.emit()
      return
    }
    const remaining = testedChanged ? ALL_KEYS.filter((i) => !this.tested[i]) : prev.remaining
    this.summary = { tested: KEY_LAYOUT.length - remaining.length, now, together, moving: sameMoving ? prev.moving : moving, remaining }
    this.emit()
  }

  reset() {
    this.tested.fill(0)
    this.peak.fill(0)
    this.summary = { ...FRESH, moving: this.summary.moving }
    this.update(this.depths, this.actuation)
  }

  private emit() {
    for (const l of this.listeners) l()
  }
}

function Swatch({ kind }: { kind: 'moving' | 'pressed' | 'tested' }) {
  if (kind === 'moving') return <Box boxSize="3" rounded="sm" opacity="0.5" style={{ background: MOVING }} />
  if (kind === 'pressed') return <Box boxSize="3" rounded="sm" borderWidth="1.5px" style={{ borderColor: PRESSED }} />
  return <Box boxSize="3" rounded="sm" borderWidth="1px" borderColor="line.strong" opacity="0.6" style={{ background: PRESSED }} />
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <HStack justify="space-between" fontSize="sm">
      <Text color="ink.muted">{label}</Text>
      <Text fontFamily="mono" fontWeight="600" color="ink.strong">
        {value}
      </Text>
    </HStack>
  )
}

/** One key in motion: depth bar with the actuation point and the session's deepest reading, updated per reading without React. */
const DepthBar = memo(function DepthBar({ index, track }: { index: number; track: Track }) {
  const locale = useLocale()
  const name = useRef<HTMLParagraphElement>(null)
  const value = useRef<HTMLParagraphElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const act = useRef<HTMLDivElement>(null)
  const peak = useRef<HTMLDivElement>(null)
  const k = KEY_LAYOUT[index]

  useLayoutEffect(() => {
    const update = () => {
      const depth = track.depth(index)
      const pressed = track.pressed(index)
      const p = track.peak[index]
      name.current?.toggleAttribute('data-pressed', pressed)
      if (value.current) value.current.textContent = formatMm(depth * TRAVEL_MM, locale)
      if (fill.current) {
        fill.current.style.width = `${depth * 100}%`
        fill.current.style.background = pressed ? PRESSED : MOVING
      }
      if (act.current) act.current.style.left = `${(track.actuation[index] ?? 0) * 100}%`
      if (peak.current) {
        peak.current.style.display = p > depth ? '' : 'none'
        peak.current.style.left = `calc(${p * 100}% - 2px)`
      }
    }
    update()
    return track.subscribe(update)
  }, [index, track, locale])

  return (
    <Stack gap="1" minW="0">
      <HStack justify="space-between" gap="2">
        <Text ref={name} fontSize="sm" fontWeight="600" color="ink.text" _pressed={{ color: 'ink.strong' }} truncate>
          {keyName(k.name, locale)}
        </Text>
        <Text ref={value} fontFamily="mono" fontSize="xs" color="ink.muted" flexShrink="0" />
      </HStack>
      <Box position="relative" h="2" rounded="full" borderWidth="1px" borderColor="line.subtle" overflow="hidden">
        <Box ref={fill} h="full" />
        <Box ref={act} position="absolute" top="0" bottom="0" w="1px" bg="ink.muted" opacity="0.6" />
        <Box ref={peak} position="absolute" top="0" bottom="0" w="2px" bg="ink.strong" opacity="0.5" />
      </Box>
    </Stack>
  )
})

/** One value of the session summary; the component re-renders only when it changes. */
function useSummary<T>(track: Track, select: (s: Summary) => T): T {
  return useSyncExternalStore(track.subscribe, () => select(track.getSummary()))
}

function ProgressSection({ track }: { track: Track }) {
  const { t } = useTranslation()
  const tested = useSummary(track, (s) => s.tested)
  const now = useSummary(track, (s) => s.now)
  const together = useSummary(track, (s) => s.together)
  return (
    <Section
      title={t('tester.progress')}
      aside={
        <Button size="2xs" variant="ghost" color="ink.muted" onClick={() => track.reset()} disabled={tested === 0}>
          <LuRotateCcw /> {t('tester.reset')}
        </Button>
      }
    >
      <KeyProgress label={t('tester.tested')} value={tested} total={KEY_LAYOUT.length} />
      <Stack gap="1">
        <Stat label={t('tester.pressedCount')} value={now} />
        <Stat label={t('tester.together')} value={together} />
      </Stack>
      <Stack gap="1.5" fontSize="xs" color="ink.muted" mt="auto">
        <HStack gap="2">
          <Swatch kind="moving" />
          {t('tester.moving')}
        </HStack>
        <HStack gap="2">
          <Swatch kind="pressed" />
          {t('tester.pressed')}
        </HStack>
        <HStack gap="2">
          <Swatch kind="tested" />
          {t('tester.testedLegend')}
        </HStack>
      </Stack>
    </Section>
  )
}

function MotionSection({ track }: { track: Track }) {
  const { t } = useTranslation()
  const moving = useSummary(track, (s) => s.moving)
  const remaining = useSummary(track, (s) => s.remaining)
  const total = KEY_LAYOUT.length
  return (
    <Section title={t('tester.title')} aside={<KeyCapture />} overflowY="auto">
      {moving.length > 0 ? (
        <Grid templateColumns="repeat(auto-fill, minmax(150px, 1fr))" columnGap="6" rowGap="3">
          {moving.map((i) => (
            <DepthBar key={i} index={i} track={track} />
          ))}
        </Grid>
      ) : (
        <Stack gap="3">
          <Text fontSize="sm" color="ink.text">
            {t('tester.empty')}
          </Text>
          <Hint>{t('tester.nkro')}</Hint>
          {remaining.length === 0 ? (
            <HStack gap="2" fontSize="sm" color="teal.fg">
              <LuCircleCheck />
              <Text>{t('tester.allTested', { total })}</Text>
            </HStack>
          ) : (
            remaining.length <= LIST_REMAINING && (
              <Stack gap="1.5">
                <Text fontSize="xs" color="ink.muted">
                  {t('tester.remaining', { count: remaining.length })}
                </Text>
                <KeyChips keys={remaining.map((i) => KEY_LAYOUT[i])} />
              </Stack>
            )
          )}
        </Stack>
      )}
    </Section>
  )
}

export default function TesterPage() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { info, keySettings } = useKeyboard()
  const keys = info?.keys ?? KEY_LAYOUT.length
  const feed = useDepthFeed(keys)
  const [track] = useState(() => new Track())

  const actuation = useMemo(() => KEY_LAYOUT.map((k) => (keySettings[k.index] ?? DEFAULT_KEY_SETTINGS).actuation / DEPTH_FULL), [keySettings])
  useEffect(() => {
    track.update(feed.get(), actuation)
    return feed.subscribe(() => track.update(feed.get(), actuation))
  }, [feed, track, actuation])

  // Drawn on canvas on every reading: depth fill, pressed outline, live depth and the tested wash.
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: track.subscribe,
      look: (i) => {
        const d = track.depth(i)
        const wash = track.tested[i] ? PRESSED : undefined
        if (d <= AT_REST) return wash ? { wash } : null
        const down = track.pressed(i)
        return { fill: d, fillColor: down ? PRESSED : MOVING, sublegend: formatMm(d * TRAVEL_MM, locale, 1), outline: down ? PRESSED : undefined, wash }
      },
    }),
    [track, locale],
  )

  return (
    <>
      <KeyboardStage ariaLabel={t('tester.keyboardAria')} live={live} />
      <Panel columns="260px minmax(0, 1fr)" flex="1" minH="0">
        <ProgressSection track={track} />
        <MotionSection track={track} />
      </Panel>
    </>
  )
}
