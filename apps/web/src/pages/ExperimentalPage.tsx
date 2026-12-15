import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Badge, Box, Button, HStack, IconButton, Slider, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCpu, LuPlus, LuTrash2 } from 'react-icons/lu'
import { KEY_LAYOUT, SLIDER_SPACING, type TouchSlider } from '@open-air75he/protocol'
import { keycodeDisplay } from '../app/keycodeDisplay'
import { keyLabel } from '../app/advancedKeys'
import { navigate } from '../app/routes'
import { KeyboardStage } from '../app/stage'
import { PaletteSection } from '../components/advanced/shared'
import { MagneticField } from '../components/experimental/MagneticField'
import { Synthesizer } from '../components/experimental/synth/Synthesizer'
import { Hint, Panel, Section } from '../components/common/Panel'
import { Notice } from '../components/keymap/FeatureNotice'
import type { KeyGesture, KeyVisual } from '../components/keyboard/KeyboardView'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { Keycap } from '../components/keymap/Keycap'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboardSelect } from '../state/keyboardContext'
import { useDepthFeed } from '../state/live'

/** Colour of each slider on the keyboard. */
const COLORS = ['#3e9bf5', '#f5a524', '#d6409f', '#46a758']
/** Where a new slider goes, the first that is free: the number row, the F keys, the top letters, the home row. */
const PLACES: readonly [number, number][] = [
  [17, 26],
  [1, 12],
  [32, 41],
  [47, 55],
]
/** Finger movement per step (1/16 keys), from fewest to most steps: ¼, ½, 1, 2 and 4 steps per key. */
const SPACINGS = [64, 32, 16, 8, 4]

type Slots = (TouchSlider | null)[]
type Binding = 'forward' | 'back'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const inSlider = (s: TouchSlider | null, key: number) => s !== null && key >= s.first && key <= s.last
const overlaps = (slots: Slots, except: number, first: number, last: number) => slots.some((s, i) => i !== except && s !== null && s.first <= last && first <= s.last)

/** The keyboard's sliders, read once and written (and saved) on every change. */
function useSliders() {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  const [slots, setSlots] = useState<Slots>([])
  const latest = useRef<Slots>([])

  useEffect(() => {
    if (!api) return
    let stop = false
    void api
      .getSliders()
      .then((s) => {
        if (stop) return
        latest.current = s
        setSlots(s)
      })
      .catch((e: unknown) => toaster.create({ type: 'error', title: t('experimental.sliders.readError'), description: errorText(e) }))
    return () => {
      stop = true
    }
  }, [api, t])

  const write = useCallback(
    (next: Slots) => {
      if (!api) return
      const before = latest.current
      latest.current = next
      setSlots(next)
      api
        .setSliders(next)
        .then((s) => {
          latest.current = s
          setSlots(s)
        })
        .catch((e: unknown) => {
          latest.current = before
          setSlots(before)
          toaster.create({ type: 'error', title: t('experimental.sliders.saveError'), description: errorText(e) })
        })
    },
    [api, t],
  )
  return { slots, write }
}

function rangeText(s: TouchSlider) {
  return `${keyLabel(s.first)} … ${keyLabel(s.last)}`
}

/** The sliders, one per line: keys, what they send, remove. */
function SliderList({ slots, selected, onSelect, onAdd, onRemove }: { slots: Slots; selected: number; onSelect: (i: number) => void; onAdd: () => void; onRemove: (i: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const used = slots.filter(Boolean).length
  const label = (code: number) => (code ? keycodeDisplay(code, locale, macros).label : '—')
  return (
    <Section
      title={t('experimental.sliders.title')}
      minH="0"
      aside={
        <HStack gap="2">
          <Badge size="sm" colorPalette="orange" variant="subtle">
            {t('experimental.badge')}
          </Badge>
          <Text fontSize="xs" fontFamily="mono" color="ink.faint">
            {t('advanced.of', { count: used, max: slots.length })}
          </Text>
        </HStack>
      }
    >
      <Stack gap="1.5" overflowY="auto" minH="0">
        {slots.map((s, i) =>
          s ? (
            <HStack
              key={s.first}
              gap="2.5"
              px="2.5"
              py="2"
              rounded="md"
              borderWidth="1px"
              borderColor={i === selected ? 'brand.solid' : 'line.subtle'}
              cursor="pointer"
              onClick={() => onSelect(i)}
              role="button"
              aria-pressed={i === selected}
            >
              <Box boxSize="2.5" rounded="full" flexShrink="0" style={{ background: COLORS[i % COLORS.length] }} />
              <Stack gap="0" flex="1" minW="0">
                <Text fontSize="sm" fontWeight="600" color="ink.strong" truncate>
                  {rangeText(s)}
                </Text>
                <Text fontSize="xs" color="ink.muted" truncate>
                  ← {label(s.back)} · {label(s.forward)} →
                </Text>
              </Stack>
              <IconButton
                size="2xs"
                variant="ghost"
                color="ink.muted"
                aria-label={t('experimental.sliders.remove')}
                onClick={(e) => {
                  e.stopPropagation()
                  onRemove(i)
                }}
              >
                <LuTrash2 />
              </IconButton>
            </HStack>
          ) : null,
        )}
        {used < slots.length && (
          <Button size="sm" variant="outline" alignSelf="flex-start" onClick={onAdd}>
            <LuPlus /> {t('experimental.sliders.add')}
          </Button>
        )}
      </Stack>
      <Hint>{t('experimental.sliders.listHint')}</Hint>
    </Section>
  )
}

/** The selected slider: its keys, and what a step each way sends (a click makes the palette change it). */
function SliderEditor({ slider, binding, onBinding, onSpacing }: { slider: TouchSlider; binding: Binding; onBinding: (b: Binding) => void; onSpacing: (spacing: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const rows: { b: Binding; arrow: string; code: number }[] = [
    { b: 'back', arrow: '←', code: slider.back },
    { b: 'forward', arrow: '→', code: slider.forward },
  ]
  return (
    <Section title={t('experimental.sliders.editorTitle', { keys: rangeText(slider) })}>
      <Stack gap="2.5">
        {rows.map(({ b, arrow, code }) => {
          const shown = keycodeDisplay(code, locale, macros)
          const name = t(`experimental.sliders.${b}`)
          return (
            <HStack key={b} gap="3">
              <Keycap
                size={48}
                legend={code ? shown.label : '+'}
                tint={code ? shown.tint : undefined}
                empty={code === 0}
                active={b === binding}
                description={`${name}: ${code ? shown.name : t('advanced.noKey')}`}
                onClick={() => onBinding(b)}
              />
              <Stack gap="0" minW="0">
                <Text fontSize="xs" color="ink.muted">
                  {arrow} {name}
                </Text>
                <Text fontSize="sm" fontWeight="600" color={code ? 'ink.strong' : 'ink.faint'} truncate>
                  {code ? shown.name : t('advanced.noKey')}
                </Text>
              </Stack>
            </HStack>
          )
        })}
      </Stack>
      <StepsSlider key={`${slider.first}-${slider.last}`} slider={slider} onSpacing={onSpacing} />
      <Hint>{t('experimental.sliders.keysHint')}</Hint>
      <Hint>{t('experimental.sliders.howHint')}</Hint>
    </Section>
  )
}

const stepsPerKey = (spacing: number) => {
  const n = 16 / spacing
  return n >= 1 ? String(n) : `1/${1 / n}`
}

/** How many steps a swipe sends: per key, and along the whole slider. Saved when let go. */
function StepsSlider({ slider, onSpacing }: { slider: TouchSlider; onSpacing: (spacing: number) => void }) {
  const { t } = useTranslation()
  const stored = Math.max(0, SPACINGS.indexOf(slider.spacing))
  const [draft, setDraft] = useState<number | null>(null)
  const at = draft ?? stored
  const spacing = SPACINGS[at]
  const whole = Math.floor(((slider.last - slider.first) * 16) / spacing)
  return (
    <Slider.Root
      size="sm"
      value={[at]}
      min={0}
      max={SPACINGS.length - 1}
      step={1}
      colorPalette="brand"
      onValueChange={(e) => setDraft(e.value[0])}
      onValueChangeEnd={(e) => {
        setDraft(null)
        if (SPACINGS[e.value[0]] !== slider.spacing) onSpacing(SPACINGS[e.value[0]])
      }}
    >
      <HStack justify="space-between">
        <Slider.Label color="ink.text" fontWeight="normal">
          {t('experimental.sliders.steps')}
        </Slider.Label>
        <Text fontSize="xs" fontFamily="mono" color="ink.muted">
          {t('experimental.sliders.perKey', { n: stepsPerKey(spacing) })}
        </Text>
      </HStack>
      <Slider.Control>
        <Slider.Track>
          <Slider.Range />
        </Slider.Track>
        <Slider.Thumbs />
      </Slider.Control>
      <Text fontSize="xs" color="ink.faint">
        {t('experimental.sliders.whole', { count: whole })}
      </Text>
    </Slider.Root>
  )
}

/** Dragging over the keyboard picks the selected slider's keys: a run of one row. */
function useRangeDrag(slots: Slots, selected: number, onRange: (first: number, last: number) => void) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<{ from: number; to: number } | null>(null)
  const onKeyGesture = (g: KeyGesture) => {
    if (!slots[selected]) return
    if (g.phase === 'start') {
      setDraft({ from: g.index, to: g.index })
      return
    }
    if (g.phase === 'enter') {
      // Only along the row it started in.
      setDraft((d) => (d && KEY_LAYOUT[g.index]?.row === KEY_LAYOUT[d.from]?.row ? { ...d, to: g.index } : d))
      return
    }
    if (!draft) return
    setDraft(null)
    const first = Math.min(draft.from, draft.to)
    const last = Math.max(draft.from, draft.to)
    if (first === last) {
      toaster.create({ type: 'info', title: t('experimental.sliders.tooShort') })
    } else if (overlaps(slots, selected, first, last)) {
      toaster.create({ type: 'warning', title: t('experimental.sliders.overlap') })
    } else {
      onRange(first, last)
    }
  }
  return { draft, onKeyGesture }
}

function TouchSliders({ nav }: { nav: ReactNode }) {
  const { t } = useTranslation()
  const info = useKeyboardSelect((k) => k.info)
  const { slots, write } = useSliders()
  const [selected, setSelected] = useState(0)
  const [binding, setBinding] = useState<Binding>('forward')
  const slider = slots[selected] ?? null
  const feed = useDepthFeed(info?.keys ?? KEY_LAYOUT.length)

  const change = (i: number, s: TouchSlider | null) => write(slots.map((x, k) => (k === i ? s : x)))
  const add = () => {
    const i = slots.findIndex((s) => s === null)
    if (i < 0) return
    // The first free place (the keys can be changed by dragging over the keyboard).
    const place = PLACES.find(([a, b]) => !overlaps(slots, i, a, b)) ?? PLACES[0]
    change(i, { first: place[0], last: place[1], forward: 0, back: 0, spacing: SLIDER_SPACING })
    setSelected(i)
    setBinding('forward')
  }
  const { draft, onKeyGesture } = useRangeDrag(slots, selected, (first, last) => slider && change(selected, { ...slider, first, last }))

  // Each slider's keys in its colour (the selected one outlined); while dragging, the new run.
  const visuals = useMemo<KeyVisual[]>(
    () =>
      KEY_LAYOUT.map((pos) => {
        if (draft) {
          const [a, b] = [Math.min(draft.from, draft.to), Math.max(draft.from, draft.to)]
          if (pos.index >= a && pos.index <= b) return { state: 'selected', tint: COLORS[selected % COLORS.length] }
        }
        const i = slots.findIndex((s) => inSlider(s, pos.index))
        if (i < 0) return { state: 'idle' }
        const s = slots[i] as TouchSlider
        const ends = pos.index === s.first ? '←' : pos.index === s.last ? '→' : undefined
        return { tint: COLORS[i % COLORS.length], state: i === selected && !draft ? 'selected' : 'idle', sublegend: ends }
      }),
    [slots, selected, draft],
  )

  // The finger on the sliders' keys, live (how far each one goes in).
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: (i) => {
        const d = feed.get()[i] ?? 0
        const s = slots.findIndex((x) => inSlider(x, i))
        return s >= 0 && d > 0 ? { fill: Math.max(0.15, d), fillColor: COLORS[s % COLORS.length] } : null
      },
    }),
    [feed, slots],
  )

  const pick = (code: number) => slider && change(selected, { ...slider, [binding]: code })
  const remove = (i: number) => {
    change(i, null)
    if (i === selected)
      setSelected(
        Math.max(
          0,
          slots.findIndex((s, k) => s !== null && k !== i),
        ),
      )
  }

  return (
    <>
      <KeyboardStage ariaLabel={t('experimental.sliders.keyboardAria')} visuals={visuals} live={live} onKeyGesture={onKeyGesture} drag />
      {nav}
      <Panel columns="minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.5fr)" flex="1" minH="0">
        <SliderList slots={slots} selected={selected} onSelect={setSelected} onAdd={add} onRemove={remove} />
        {slider ? (
          <SliderEditor slider={slider} binding={binding} onBinding={setBinding} onSpacing={(spacing) => change(selected, { ...slider, spacing })} />
        ) : (
          <Section title={t('experimental.sliders.introTitle')}>
            <Text fontSize="sm" color="ink.text" lineHeight="1.5">
              {t('experimental.sliders.introText')}
            </Text>
            <Hint>{t('experimental.sliders.howHint')}</Hint>
          </Section>
        )}
        <PaletteSection title={t(`experimental.sliders.${binding}`)} code={slider?.[binding] ?? 0} disabled={!slider} onPick={pick} />
      </Panel>
    </>
  )
}

type Tool = 'sliders' | 'field' | 'synth'
const TOOLS: Tool[] = ['sliders', 'field', 'synth']

function ExperimentalNav({ tool, onTool }: { tool: Tool; onTool: (t: Tool) => void }) {
  const { t } = useTranslation()
  return (
    <HStack as="nav" aria-label={t('experimental.nav')} gap="1" h="8" flexShrink="0">
      {TOOLS.map((id) => (
        <Button
          key={id}
          size="sm"
          variant={id === tool ? 'subtle' : 'ghost'}
          colorPalette={id === tool ? 'brand' : undefined}
          color={id === tool ? undefined : 'ink.muted'}
          aria-current={id === tool ? 'page' : undefined}
          onClick={() => onTool(id)}
        >
          {t(`experimental.tools.${id}`)}
        </Button>
      ))}
    </HStack>
  )
}

/** Functions still being tried out: touch sliders, the magnetic field view and the synthesizer (firmware that has them). */
export default function ExperimentalPage() {
  const { t } = useTranslation()
  const info = useKeyboardSelect((k) => k.info)
  const [tool, setTool] = useState<Tool>('sliders')
  const nav = <ExperimentalNav tool={tool} onTool={setTool} />
  // The synthesizer plays from the field readings.
  const available = tool === 'sliders' ? info?.sliders : info?.field
  if (info && !available) {
    return (
      <>
        <KeyboardStage ariaLabel={t('experimental.sliders.keyboardAria')} />
        {nav}
        <Box maxW="md">
          <Notice icon={<LuCpu />} title={t('advanced.oldFirmware')} text={t('experimental.needsUpdate')} action={t('advanced.update')} onAction={() => navigate('firmware')} />
        </Box>
      </>
    )
  }
  if (tool === 'synth') return <Synthesizer nav={nav} />
  return tool === 'sliders' ? <TouchSliders nav={nav} /> : <MagneticField nav={nav} />
}
