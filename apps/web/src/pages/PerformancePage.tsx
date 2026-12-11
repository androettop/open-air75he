import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, Grid, HStack, Slider, Stack, Switch, Text, Wrap, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuMousePointerClick, LuZap } from 'react-icons/lu'
import { DEFAULT_KEY_SETTINGS, KEY_LAYOUT, TRAVEL_MM, mmToUnits, unitsToMm, type KeySettings, type Locale } from '@open-air75he/protocol'
import { KEY_GROUPS, formatMm, keyName, mm } from '../app/keys'
import { KeyboardStage } from '../app/stage'
import { KeyCapture } from '../components/common/KeyCapture'
import { Hint, Panel, Section } from '../components/common/Panel'
import { type KeyVisual } from '../components/keyboard/KeyboardView'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { useKeySelection, type KeySet } from '../components/keyboard/useKeySelection'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard } from '../state/keyboardContext'
import { useDepthFeed, type LiveFeed } from '../state/live'
import { usePageActive } from '../state/pageActive'

const RT_COLOR = '#2f9e8f'
const ACT_COLOR = '#7a62f4'
const IDLE_FILL = '#9e9ea7'
/** Depth units at full travel (getDepths reports 0..1 of this). */
const FULL = 250
/** Firmware hysteresis (units) of the fixed actuation point and of RT's reset. */
const HYST = 8
/** Seconds of history drawn by the travel trace. */
const TRACE_S = 2.5
/** A key counts as being pressed (and becomes the one shown) past this depth (0..1). */
const ACTIVE_DEPTH = 0.04

type PresetId = 'gaming' | 'balanced' | 'typing' | 'deep'
const PRESETS: { id: PresetId; settings: KeySettings }[] = [
  { id: 'gaming', settings: { actuation: mmToUnits(0.3), rapidTrigger: true, continuous: true, rtPress: mmToUnits(0.1), rtRelease: mmToUnits(0.1) } },
  { id: 'balanced', settings: { actuation: mmToUnits(1.2), rapidTrigger: true, continuous: false, rtPress: mmToUnits(0.3), rtRelease: mmToUnits(0.3) } },
  { id: 'typing', settings: { ...DEFAULT_KEY_SETTINGS, actuation: mmToUnits(1.8) } },
  { id: 'deep', settings: { ...DEFAULT_KEY_SETTINGS, actuation: mmToUnits(2.8) } },
]

const FIELDS = ['actuation', 'rapidTrigger', 'continuous', 'rtPress', 'rtRelease'] as const
type Mixed = Record<(typeof FIELDS)[number], boolean>

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const sameSettings = (a: KeySettings, b: KeySettings) => FIELDS.every((f) => a[f] === b[f])

function presetHint(s: KeySettings, locale: Locale, noRt: string) {
  const act = mm(s.actuation, locale, 1)
  return s.rapidTrigger ? `${act} · RT ${formatMm(unitsToMm(s.rtPress), locale, 1)}` : `${act} · ${noRt}`
}

/** Firmware key state machine (firmware/src/matrix.rs `step`), to show when the key is down. */
interface RtState {
  pressed: boolean
  active: boolean
  extreme: number
}

function step(st: RtState, s: KeySettings, d: number): RtState {
  const act = s.actuation
  if (!s.rapidTrigger) return { ...st, active: false, pressed: st.pressed ? d + HYST > act : d >= act }
  if (!st.active) return d >= act ? { pressed: true, active: true, extreme: d } : { ...st, pressed: false }
  const reset = s.continuous ? 3 : Math.max(0, act - HYST)
  if (d <= reset) return { pressed: false, active: false, extreme: d }
  if (st.pressed) {
    const peak = Math.max(st.extreme, d)
    return d + s.rtRelease <= peak ? { ...st, pressed: false, extreme: d } : { ...st, extreme: peak }
  }
  const trough = Math.min(st.extreme, d)
  return d >= trough + s.rtPress ? { ...st, pressed: true, extreme: d } : { ...st, extreme: trough }
}

interface MmSliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  color: string
  mixed: boolean
  disabled: boolean
}

function MmSlider({ label, value, min, max, step: stepMm, onChange, color, mixed, disabled }: MmSliderProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  return (
    <Slider.Root size="sm" value={[value]} min={min} max={max} step={stepMm} onValueChange={(e) => onChange(e.value[0])} disabled={disabled} colorPalette="brand">
      <HStack justify="space-between" gap="2">
        <Slider.Label color="ink.text" fontWeight="normal" truncate>
          {label}
        </Slider.Label>
        <Text fontFamily="mono" fontSize="sm" flexShrink="0" style={{ color: disabled ? undefined : color }} color="ink.faint">
          {mixed ? t('performance.mixed') : `${formatMm(value, locale)} mm`}
        </Text>
      </HStack>
      <Slider.Control>
        <Slider.Track>
          <Slider.Range style={{ background: disabled ? undefined : color }} />
        </Slider.Track>
        <Slider.Thumbs />
      </Slider.Control>
    </Slider.Root>
  )
}

interface SelectionSectionProps {
  selection: KeySet
  onSelect: (next: KeySet) => void
}

function SelectionSection({ selection, onSelect }: SelectionSectionProps) {
  const { t } = useTranslation()
  const empty = selection.size === 0
  // A group button adds its keys, or removes them if they are all selected already.
  const toggle = (keys: readonly number[]) => {
    const all = keys.every((k) => selection.has(k))
    const next = new Set(selection)
    for (const k of keys) {
      if (all) next.delete(k)
      else next.add(k)
    }
    onSelect(next)
  }
  const groups = [...KEY_GROUPS, { id: 'all' as const, keys: KEY_LAYOUT.map((k) => k.index) }]
  return (
    <Section title={empty ? t('performance.noneSelected') : t('performance.selected', { count: selection.size })}>
      <HStack gap="2.5" align="flex-start" color={empty ? 'brand.fg' : 'ink.muted'} fontSize="sm">
        <Box pt="0.5" flexShrink="0">
          <LuMousePointerClick />
        </Box>
        <Text lineHeight="1.4">{t('performance.selectHint')}</Text>
      </HStack>
      <Wrap gap="1.5">
        {groups.map((g) => {
          const on = g.keys.length > 0 && g.keys.every((k) => selection.has(k))
          return (
            <Button key={g.id} size="xs" variant={on ? 'subtle' : 'outline'} colorPalette={on ? 'brand' : undefined} aria-pressed={on} onClick={() => toggle(g.keys)}>
              {g.id === 'all' ? t('performance.all') : t(`keyGroups.${g.id}`)}
            </Button>
          )
        })}
        <Button size="xs" variant="ghost" color="ink.muted" onClick={() => onSelect(new Set())} disabled={empty}>
          {t('performance.none')}
        </Button>
      </Wrap>
    </Section>
  )
}

interface SettingsSectionProps {
  current: KeySettings
  mixed: Mixed
  disabled: boolean
  onChange: (patch: Partial<KeySettings>) => void
}

function SettingsSection({ current, mixed, disabled, onChange }: SettingsSectionProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const uniform = !FIELDS.some((f) => mixed[f])
  const rtOn = current.rapidTrigger && !mixed.rapidTrigger
  return (
    <Section
      title={t('performance.editorTitle')}
      gap="4"
      aside={
        <Text fontSize="xs" color={disabled ? 'brand.fg' : 'ink.faint'}>
          {disabled ? t('performance.selectFirst') : t('performance.instant')}
        </Text>
      }
    >
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="1.5">
        {PRESETS.map((p) => {
          const on = !disabled && uniform && sameSettings(current, p.settings)
          return (
            <chakra.button
              key={p.id}
              type="button"
              disabled={disabled}
              aria-pressed={on}
              onClick={() => onChange(p.settings)}
              textAlign="left"
              px="2.5"
              py="1.5"
              rounded="md"
              borderWidth="1px"
              borderColor={on ? 'brand.solid' : 'line.subtle'}
              bg={on ? 'brand.subtle' : 'transparent'}
              cursor="pointer"
              minW="0"
              _hover={{ borderColor: on ? 'brand.solid' : 'line.strong' }}
              _disabled={{ opacity: 0.5, cursor: 'not-allowed', _hover: { borderColor: 'line.subtle' } }}
            >
              <Text fontSize="sm" fontWeight="600" color="ink.strong" truncate>
                {t(`performance.presets.${p.id}`)}
              </Text>
              <Text fontSize="xs" fontFamily="mono" color="ink.muted" truncate>
                {presetHint(p.settings, locale, t('performance.presets.noRt'))}
              </Text>
            </chakra.button>
          )
        })}
      </Grid>
      <MmSlider
        label={t('performance.actuation')}
        value={unitsToMm(current.actuation)}
        min={0.1}
        max={3.4}
        step={0.05}
        onChange={(v) => onChange({ actuation: mmToUnits(v) })}
        color={ACT_COLOR}
        mixed={mixed.actuation}
        disabled={disabled}
      />
      <HStack justify="space-between" gap="4" minH="5">
        <Switch.Root checked={rtOn} onCheckedChange={(e) => onChange({ rapidTrigger: e.checked })} disabled={disabled} size="sm" colorPalette="teal">
          <Switch.HiddenInput />
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Label display="flex" alignItems="center" gap="1.5">
            <LuZap /> {t('performance.rapidTrigger')}
            {mixed.rapidTrigger && (
              <Text as="span" fontSize="xs" fontWeight="normal" color="ink.faint">
                ({t('performance.mixed')})
              </Text>
            )}
          </Switch.Label>
        </Switch.Root>
        {rtOn && (
          <Switch.Root checked={current.continuous && !mixed.continuous} onCheckedChange={(e) => onChange({ continuous: e.checked })} disabled={disabled} size="sm" colorPalette="teal" title={t('performance.continuousHint')} minW="0">
            <Switch.HiddenInput />
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Label fontWeight="normal" color="ink.text" truncate>
              {t('performance.continuous')}
            </Switch.Label>
          </Switch.Root>
        )}
      </HStack>
      {rtOn ? (
        <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="5">
          <MmSlider label={t('performance.rtPress')} value={unitsToMm(current.rtPress)} min={0.02} max={1.5} step={0.01} onChange={(v) => onChange({ rtPress: Math.max(1, mmToUnits(v)) })} color={RT_COLOR} mixed={mixed.rtPress} disabled={disabled} />
          <MmSlider label={t('performance.rtRelease')} value={unitsToMm(current.rtRelease)} min={0.02} max={1.5} step={0.01} onChange={(v) => onChange({ rtRelease: Math.max(1, mmToUnits(v)) })} color={RT_COLOR} mixed={mixed.rtRelease} disabled={disabled} />
        </Grid>
      ) : (
        <Hint>{t('performance.rtText')}</Hint>
      )}
    </Section>
  )
}

/** Colour of each key's line in the travel trace, in order of appearance (then reused). */
const TRACE_COLORS = ['#7a62f4', '#2f9e8f', '#e5484d', '#f5a524', '#3e9bf5', '#d6409f', '#46a758', '#f76b15']

interface Track {
  color: string
  samples: { t: number; d: number; down: boolean }[]
  state: RtState
}

/**
 * Depth over the last seconds (higher = deeper), drawn on a canvas each frame: one line per key
 * pressed in that time, each in its colour and named at its end. A line is bold where its key is
 * down, following the firmware's actuation / Rapid Trigger logic with that key's settings.
 */
function TravelTrace({ feed, keySettings, focus }: { feed: LiveFeed<readonly number[]>; keySettings: readonly KeySettings[]; focus: number | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const active = usePageActive()
  const locale = useLocale()
  const live = useRef({ keySettings, focus, locale })

  useEffect(() => {
    live.current = { keySettings, focus, locale }
  }, [keySettings, focus, locale])

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || !active) return
    const tracks = new Map<number, Track>()
    let nextColor = 0
    let frame = 0

    /** Adds this frame's depth of every key being pressed or still on screen. */
    const sample = (now: number) => {
      const depths = feed.get()
      const { keySettings: all } = live.current
      depths.forEach((raw, i) => {
        let track = tracks.get(i)
        if (!track) {
          if (raw <= ACTIVE_DEPTH) return
          track = { color: TRACE_COLORS[nextColor++ % TRACE_COLORS.length], samples: [], state: { pressed: false, active: false, extreme: 0 } }
          tracks.set(i, track)
        }
        const d = Math.min(FULL, raw * FULL)
        track.state = step(track.state, all[i] ?? DEFAULT_KEY_SETTINGS, d)
        track.samples.push({ t: now, d, down: track.state.pressed })
        while (track.samples.length > 2 && track.samples[1].t < now - TRACE_S) track.samples.shift()
        // Gone from the window and at rest: drop it (its colour is free again once all are gone).
        if (track.samples.every((p) => p.d <= 0.5) && track.samples[0].t < now - TRACE_S) tracks.delete(i)
      })
      if (tracks.size === 0) nextColor = 0
    }

    const draw = () => {
      frame = requestAnimationFrame(draw)
      const now = performance.now() / 1000
      sample(now)
      const { keySettings: all, focus: shown, locale: loc } = live.current

      const dpr = window.devicePixelRatio || 1
      const w = el.clientWidth
      const h = el.clientHeight
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr)
        el.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const y = (units: number) => h - 2 - (units / FULL) * (h - 4)
      const x = (t: number) => w - ((now - t) / TRACE_S) * w
      const grid = getComputedStyle(el).color

      // Rest and bottom-out guides, and the actuation point of the key shown on the left.
      ctx.globalAlpha = 0.35
      ctx.strokeStyle = grid
      ctx.lineWidth = 1
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.moveTo(0, y(0) - 0.5)
      ctx.lineTo(w, y(0) - 0.5)
      ctx.moveTo(0, y(FULL) + 0.5)
      ctx.lineTo(w, y(FULL) + 0.5)
      ctx.stroke()
      const act = (shown === null ? DEFAULT_KEY_SETTINGS : (all[shown] ?? DEFAULT_KEY_SETTINGS)).actuation
      ctx.globalAlpha = 0.9
      ctx.strokeStyle = ACT_COLOR
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(0, y(act))
      ctx.lineTo(w, y(act))
      ctx.stroke()
      ctx.setLineDash([])

      // Each key's line: faint while up, bold while down; its name at the right end.
      ctx.lineJoin = 'round'
      ctx.font = '600 11px Inter Variable, system-ui, sans-serif'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'bottom'
      for (const [i, track] of tracks) {
        const buf = track.samples
        ctx.strokeStyle = track.color
        for (let k = 1; k < buf.length; k++) {
          const a = buf[k - 1]
          const b = buf[k]
          ctx.globalAlpha = b.down ? 1 : 0.5
          ctx.lineWidth = b.down ? 2.5 : 1.5
          ctx.beginPath()
          ctx.moveTo(x(a.t), y(a.d))
          ctx.lineTo(x(b.t), y(b.d))
          ctx.stroke()
        }
        const last = buf[buf.length - 1]
        if (last && last.d > 0.5) {
          ctx.globalAlpha = 1
          ctx.fillStyle = track.color
          ctx.fillText(keyName(KEY_LAYOUT[i]?.name ?? '', loc), w - 4, Math.max(14, y(last.d) - 3))
        }
      }
      ctx.globalAlpha = 1
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [feed, active])

  return <chakra.canvas ref={canvas} position="absolute" inset="0" w="full" h="full" display="block" color="ink.faint" aria-hidden />
}

/** Current depth of the shown key (number and vertical gauge), updated per reading without React. */
function useDepthGauge(feed: LiveFeed<readonly number[]>, keyIndex: number | null, settings: KeySettings) {
  const { t } = useTranslation()
  const locale = useLocale()
  const text = useRef<HTMLParagraphElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const act = settings.actuation / FULL

  useLayoutEffect(() => {
    const update = () => {
      const depth = keyIndex === null ? 0 : (feed.get()[keyIndex] ?? 0)
      const now = formatMm(depth * TRAVEL_MM, locale)
      if (text.current) {
        text.current.textContent = now
        text.current.setAttribute('aria-label', t('performance.travelAria', { value: now }))
      }
      if (fill.current) {
        fill.current.style.height = `${Math.min(1, depth) * 100}%`
        fill.current.style.background = depth >= act ? ACT_COLOR : IDLE_FILL
      }
    }
    update()
    return feed.subscribe(update)
  }, [feed, keyIndex, act, locale, t])

  return { text, fill, act }
}

function TravelSection({ feed, keyIndex, settings, keySettings }: { feed: LiveFeed<readonly number[]>; keyIndex: number | null; settings: KeySettings; keySettings: readonly KeySettings[] }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { text, fill, act } = useDepthGauge(feed, keyIndex, settings)
  const name = keyIndex === null ? '—' : keyName(KEY_LAYOUT[keyIndex]?.name ?? '', locale)
  return (
    <Section title={t('performance.travelTitle', { name })} aside={<KeyCapture />} flex="1" minH="0">
      <HStack align="stretch" gap="3" flex="1" minH="0">
        <Stack justify="space-between" w="9rem" flexShrink="0" gap="2">
          <Stack gap="0.5">
            <Text ref={text} fontFamily="mono" fontSize="3xl" fontWeight="600" color="ink.strong" lineHeight="1" role="img" />
            <Text fontSize="xs" color="ink.muted">
              {t('performance.now')}
            </Text>
          </Stack>
          <Stack gap="1" fontSize="xs" color="ink.muted">
            <HStack gap="2">
              <Box w="3" h="0" borderTopWidth="2px" borderStyle="dashed" flexShrink="0" style={{ borderColor: ACT_COLOR }} />
              <Text>{t('performance.actsAt', { value: mm(settings.actuation, locale) })}</Text>
            </HStack>
            {settings.rapidTrigger && (
              <HStack gap="2">
                <Box boxSize="2" rounded="full" flexShrink="0" style={{ background: RT_COLOR }} />
                <Text fontFamily="mono">
                  RT ↓{formatMm(unitsToMm(settings.rtPress), locale)} ↑{formatMm(unitsToMm(settings.rtRelease), locale)}
                </Text>
              </HStack>
            )}
            <HStack gap="2">
              {/* Lines are bold while their key is down (each key has its own colour). */}
              <Box w="3" h="3px" rounded="full" flexShrink="0" bg="ink.muted" />
              <Text>{t('performance.traceDown')}</Text>
            </HStack>
          </Stack>
        </Stack>
        <Box position="relative" w="8" flexShrink="0" rounded="md" borderWidth="1px" borderColor="line.strong" overflow="hidden">
          <Box ref={fill} position="absolute" bottom="0" insetX="0" opacity="0.35" />
          <Box position="absolute" insetX="0" h="2px" style={{ bottom: `${act * 100}%`, background: ACT_COLOR }} />
        </Box>
        <Box position="relative" flex="1" minW="0" rounded="md" borderWidth="1px" borderColor="line.subtle" overflow="hidden">
          <TravelTrace feed={feed} keySettings={keySettings} focus={keyIndex} />
          {keyIndex === null && (
            <Text position="absolute" inset="0" display="grid" placeItems="center" p="3" textAlign="center" fontSize="xs" color="ink.faint">
              {t('performance.travelIdle')}
            </Text>
          )}
        </Box>
      </HStack>
    </Section>
  )
}

/**
 * The travel view of the key being pressed (deepest), else the last one pressed, else `fallback`
 * (the first selected). Re-renders only this section when that key changes.
 */
function LiveTravel({ feed, fallback, keySettings }: { feed: LiveFeed<readonly number[]>; fallback: number | null; keySettings: readonly KeySettings[] }) {
  const focus = useLastPressed(feed) ?? fallback
  const settings = focus === null ? DEFAULT_KEY_SETTINGS : (keySettings[focus] ?? DEFAULT_KEY_SETTINGS)
  return <TravelSection feed={feed} keyIndex={focus} settings={settings} keySettings={keySettings} />
}

/** The key being pressed (deepest past `ACTIVE_DEPTH`), kept after release; re-renders only when it changes. */
function useLastPressed(feed: LiveFeed<readonly number[]>): number | null {
  const [last, setLast] = useState<number | null>(null)
  useEffect(
    () =>
      feed.subscribe(() => {
        const depths = feed.get()
        let best: number | null = null
        depths.forEach((d, i) => {
          if (d > ACTIVE_DEPTH && (best === null || d > (depths[best] ?? 0))) best = i
        })
        if (best !== null) setLast(best)
      }),
    [feed],
  )
  return last
}

export default function PerformancePage() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { info, keySettings, setKeySettings } = useKeyboard()
  const keys = info?.keys ?? KEY_LAYOUT.length
  const feed = useDepthFeed(keys)
  const { selection, setSelection, onKeyGesture } = useKeySelection()


  const selected = useMemo(() => [...selection].sort((a, b) => a - b), [selection])
  const current = keySettings[selected[0] ?? -1] ?? DEFAULT_KEY_SETTINGS
  const mixed = useMemo(() => {
    const first = keySettings[selected[0] ?? -1] ?? DEFAULT_KEY_SETTINGS
    const m = Object.fromEntries(FIELDS.map((f) => [f, false])) as Mixed
    for (const i of selected) {
      const s = keySettings[i] ?? DEFAULT_KEY_SETTINGS
      for (const f of FIELDS) if (s[f] !== first[f]) m[f] = true
    }
    return m
  }, [keySettings, selected])

  // Edits apply right away to every selected key (only the fields changed; undo is global).
  const update = (patch: Partial<KeySettings>) => {
    if (selected.length === 0) return
    const changes = new Map(selected.map((i) => [i, { ...(keySettings[i] ?? DEFAULT_KEY_SETTINGS), ...patch }]))
    setKeySettings(changes).catch((e: unknown) => toaster.create({ type: 'error', title: t('performance.applyError'), description: errorText(e) }))
  }

  const visuals = useMemo<KeyVisual[]>(
    () =>
      KEY_LAYOUT.map((pos) => {
        const s = keySettings[pos.index] ?? DEFAULT_KEY_SETTINGS
        const isSelected = selection.has(pos.index)
        return {
          sublegend: formatMm(unitsToMm(s.actuation), locale, 1),
          marker: s.actuation / FULL,
          tint: s.rapidTrigger && !isSelected ? RT_COLOR : undefined,
          state: isSelected ? 'selected' : 'idle',
        }
      }),
    [keySettings, selection, locale],
  )

  // Live depth on canvas: fill up to the depth, outlined while the key is down (selected keys keep
  // their selection outline).
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: (i) => {
        const depth = feed.get()[i] ?? 0
        if (depth <= 0) return null
        const s = keySettings[i] ?? DEFAULT_KEY_SETTINGS
        const down = depth * FULL >= s.actuation
        const outline = down && !selection.has(i) ? (s.rapidTrigger ? RT_COLOR : 'currentColor') : undefined
        return { fill: depth, fillColor: down ? ACT_COLOR : IDLE_FILL, outline }
      },
    }),
    [feed, keySettings, selection],
  )

  return (
    <>
      <KeyboardStage ariaLabel={t('performance.keyboardAria')} visuals={visuals} live={live} onKeyGesture={onKeyGesture} drag />
      <Panel columns="minmax(0, 0.8fr) minmax(0, 1.7fr) minmax(0, 1.3fr)" flex="1" minH="0">
        <SelectionSection selection={selection} onSelect={setSelection} />
        <SettingsSection current={current} mixed={mixed} disabled={selected.length === 0} onChange={update} />
        <LiveTravel feed={feed} fallback={selection.size > 0 ? [...selection][0] : null} keySettings={keySettings} />
      </Panel>
    </>
  )
}
