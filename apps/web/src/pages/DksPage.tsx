import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { Box, Button, Grid, HStack, IconButton, Slider, Stack, Tabs, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { IconType } from 'react-icons'
import { LuArrowDown, LuArrowDownToLine, LuArrowUp, LuArrowUpFromLine, LuCpu, LuMousePointerClick, LuX } from 'react-icons/lu'
import {
  CATEGORY_LABELS,
  DKS_MAX,
  DKS_MIN,
  DKS_MIN_GAP,
  DKS_POINTS,
  KEYCODES,
  KEY_LAYOUT,
  clampDksPoints,
  describeKeycode,
  emptyDks,
  mmToUnits,
  unitsToMm,
  type DksBinding,
  type DksKey,
  type KeycodeCategory,
  type KeycodeInfo,
  type Locale,
} from '@open-air75he/protocol'
import { actionsOf, segmentAt, segmentsOf, withSegment } from '../app/dks'
import { formatMm } from '../app/keys'
import { navigate } from '../app/routes'
import { KeyboardStage } from '../app/stage'
import { HScroll } from '../components/common/HScroll'
import { Hint, Panel, Section } from '../components/common/Panel'
import { type KeyGesture, type KeyVisual } from '../components/keyboard/KeyboardView'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { Notice } from '../components/keymap/FeatureNotice'
import { Keycap } from '../components/keymap/Keycap'
import { toaster } from '../components/ui/toaster-store'
import { useTooltipScope } from '../components/ui/tooltip-scope'
import { useLocale } from '../i18n'
import { useKeyboard } from '../state/keyboardContext'
import { useDepthFeed, type LiveFeed } from '../state/live'
import { LAYER_COLORS } from '../theme/system'

/** Depth units at full travel (the depth feed reports 0..1 of this). */
const FULL = 250
const IDLE_FILL = '#9e9ea7'
const STEP_MM = 0.05
/** Diameter of a tap, and height of a hold bar (px). */
const NODE = 22
const PALETTE_CAP = 44
const BINDINGS = [0, 1, 2, 3] as const

type Point = (typeof DKS_POINTS)[number]
const POINTS: Record<Point, { icon: IconType; label: 'down' | 'bottomOut' | 'lift' | 'up'; hint: 'downHint' | 'bottomHint' | 'liftHint' | 'upHint'; deep: boolean }> = {
  down: { icon: LuArrowDown, label: 'down', hint: 'downHint', deep: false },
  bottom: { icon: LuArrowDownToLine, label: 'bottomOut', hint: 'bottomHint', deep: true },
  lift: { icon: LuArrowUpFromLine, label: 'lift', hint: 'liftHint', deep: true },
  up: { icon: LuArrowUp, label: 'up', hint: 'upHint', deep: false },
}

/** Keys a binding can send: keyboard usages (the firmware stores one byte). */
const HID_KEYS = KEYCODES.filter((k) => k.code >= 0x04 && k.code <= 0xe7)
const PALETTE_ORDER: KeycodeCategory[] = ['letters', 'numbers', 'basic', 'modifiers', 'symbols', 'navigation', 'function', 'numpad']
const PALETTE = PALETTE_ORDER.map((category) => ({ category, items: HID_KEYS.filter((k) => k.category === category) })).filter((g) => g.items.length > 0)

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const keyLabel = (i: number) => KEY_LAYOUT[i]?.label || KEY_LAYOUT[i]?.name || `#${i}`
const slotColor = (slot: number) => LAYER_COLORS[slot % LAYER_COLORS.length]
const codeLabel = (code: number, locale: Locale) => describeKeycode(code).label[locale]
const isModifier = (code: number) => code >= 0xe0 && code <= 0xe7

/** The keys a dynamic key sends, e.g. `W · Shift`. */
const summary = (d: DksKey, locale: Locale) =>
  d.bindings
    .filter((b) => b.code !== 0 && b.actions.some((a) => a !== 'none'))
    .map((b) => codeLabel(b.code, locale))
    .join(' · ')

function SlotChip({ dks, slot, selected, onSelect, onRemove }: { dks: DksKey; slot: number; selected: boolean; onSelect: () => void; onRemove: () => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const color = slotColor(slot)
  return (
    <HStack gap="0" h="11" rounded="md" borderWidth={selected ? '2px' : '1px'} borderColor={selected ? 'brand.solid' : 'line.subtle'} bg={selected ? 'brand.subtle' : undefined} minW="0">
      <chakra.button
        type="button"
        display="flex"
        alignItems="center"
        gap="2"
        flex="1"
        minW="0"
        h="full"
        ps="2"
        cursor="pointer"
        textAlign="start"
        aria-pressed={selected}
        onClick={onSelect}
        _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '2px' }}
      >
        <Box w="1" alignSelf="stretch" my="2" rounded="full" flexShrink="0" style={{ background: color }} />
        <Text fontSize="sm" fontWeight="600" color="ink.strong" flexShrink="0">
          {keyLabel(dks.key)}
        </Text>
        <Text fontSize="xs" color="ink.faint" truncate>
          {summary(dks, locale) || t('dks.nothing')}
        </Text>
      </chakra.button>
      <IconButton size="xs" variant="ghost" color="ink.muted" aria-label={t('dks.remove', { key: keyLabel(dks.key) })} onClick={onRemove}>
        <LuX />
      </IconButton>
    </HStack>
  )
}

function EmptyChip({ next }: { next: boolean }) {
  const { t } = useTranslation()
  return (
    <HStack h="11" px="2.5" justify="center" rounded="md" borderWidth="1px" borderStyle="dashed" borderColor="line.subtle" color="ink.faint" fontSize="xs" minW="0">
      <Text truncate>{next ? t('dks.emptySlot') : ''}</Text>
    </HStack>
  )
}

function PointSlider({ label, units, min, max, color, onChange }: { label: string; units: number; min: number; max: number; color: string; onChange: (units: number) => void }) {
  const locale = useLocale()
  return (
    <Slider.Root size="sm" value={[unitsToMm(units)]} min={unitsToMm(min)} max={unitsToMm(max)} step={STEP_MM} onValueChange={(e) => onChange(mmToUnits(e.value[0]))} colorPalette="brand">
      <HStack justify="space-between" gap="2">
        <Slider.Label color="ink.text" fontWeight="normal" truncate>
          {label}
        </Slider.Label>
        <Text fontFamily="mono" fontSize="sm" flexShrink="0" style={{ color }}>
          {formatMm(unitsToMm(units), locale)} mm
        </Text>
      </HStack>
      <Slider.Control>
        <Slider.Track>
          <Slider.Range style={{ background: color }} />
        </Slider.Track>
        <Slider.Thumbs />
      </Slider.Control>
    </Slider.Root>
  )
}

/** How far down the key is now: 0 above the first point, 1 past it, 2 past the deep one. */
function useLiveStage(feed: LiveFeed<readonly number[]>, dks: DksKey): number {
  return useSyncExternalStore(feed.subscribe, () => {
    const d = (feed.get()[dks.key] ?? 0) * FULL
    return d >= dks.bottom ? 2 : d >= dks.top ? 1 : 0
  })
}

/** Column headers of the editor: the four points, lit while the key is past them. */
function PointHeaders({ dks, feed, color }: { dks: DksKey; feed: LiveFeed<readonly number[]>; color: string }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const stage = useLiveStage(feed, dks)
  return (
    <Grid templateColumns="repeat(4, minmax(0, 1fr))">
      {DKS_POINTS.map((p) => {
        const { icon: Icon, label, hint, deep } = POINTS[p]
        // Only the way down: the key is past the point now.
        const lit = p === 'down' ? stage >= 1 : p === 'bottom' && stage === 2
        return (
          <Stack key={p} gap="0" align="center" minW="0" title={t(`dks.${hint}`)} color={lit ? undefined : 'ink.muted'} style={lit ? { color } : undefined}>
            <HStack gap="1.5" fontSize="xs" fontWeight="600" maxW="full">
              <Icon />
              <Text truncate>{t(`dks.${label}`)}</Text>
            </HStack>
            <Text fontFamily="mono" fontSize="2xs" color="ink.faint">
              {formatMm(unitsToMm(deep ? dks.bottom : dks.top), locale)} mm
            </Text>
          </Stack>
        )
      })}
    </Grid>
  )
}

/** Left edge and width of a bar from point `from` to point `to` (percent of the track + px). */
const barStyle = (from: number, to: number) => ({ left: `calc(${(from + 0.5) * 25}% - ${NODE / 2}px)`, width: `calc(${(to - from) * 25}% + ${NODE}px)` })

interface TrackProps {
  binding: DksBinding
  /** Accessible name of the row. */
  name: string
  color: string
  onChange: (actions: DksBinding['actions']) => void
}

/**
 * One binding across the four points. A click on a free point adds a tap, a drag between two
 * points holds the key from one to the other, and a click on either removes it. With the
 * keyboard: Enter toggles a tap, Shift + arrows stretch or shrink it into a hold.
 */
function Track({ binding, name, color, onChange }: TrackProps) {
  const { t } = useTranslation()
  const track = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null)
  const segments = segmentsOf(binding.actions)

  const pointAt = (x: number) => {
    const r = track.current?.getBoundingClientRect()
    if (!r) return 0
    return Math.min(3, Math.max(0, Math.floor(((x - r.left) / r.width) * 4)))
  }

  const commit = (a: number, b: number) => {
    const [from, to] = a <= b ? [a, b] : [b, a]
    const hit = from === to ? segmentAt(segments, from) : undefined
    onChange(actionsOf(hit ? segments.filter((s) => s !== hit) : withSegment(segments, { from, to })))
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = pointAt(e.clientX)
    setDrag({ from: p, to: p })
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    const to = pointAt(e.clientX)
    if (to !== drag.to) setDrag({ ...drag, to })
  }
  const onPointerUp = () => {
    if (!drag) return
    commit(drag.from, drag.to)
    setDrag(null)
  }

  const onKeyDown = (e: KeyboardEvent, p: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      commit(p, p)
      return
    }
    if (!e.shiftKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return
    e.preventDefault()
    const seg = segmentAt(segments, p) ?? { from: p, to: p }
    const to = seg.to + (e.key === 'ArrowRight' ? 1 : -1)
    if (to < seg.from || to > 3) return
    onChange(actionsOf(withSegment(segments, { from: seg.from, to })))
  }

  const preview = drag && { from: Math.min(drag.from, drag.to), to: Math.max(drag.from, drag.to) }

  return (
    <Box ref={track} position="relative" h="9" cursor="pointer" touchAction="none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => setDrag(null)}>
      {/* Rail through the four points. */}
      <Box aria-hidden position="absolute" top="50%" h="1px" bg="line.subtle" style={{ left: '12.5%', right: '12.5%' }} />
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" h="full">
        {DKS_POINTS.map((point, p) => {
          const seg = segmentAt(segments, p)
          const action = !seg ? 'actNone' : seg.from === seg.to ? 'actTap' : 'actHold'
          return (
            <chakra.button
              key={point}
              type="button"
              display="grid"
              placeItems="center"
              rounded="md"
              cursor="pointer"
              aria-label={t('dks.cell', { binding: name, point: t(`dks.${POINTS[point].label}`), action: t(`dks.${action}`) })}
              aria-pressed={seg !== undefined}
              onKeyDown={(e) => onKeyDown(e, p)}
              _hover={{ bg: 'surface.hover' }}
              _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '-2px' }}
            >
              <Box boxSize="2" rounded="full" borderWidth="1.5px" borderColor="line.strong" bg="surface.raised" />
            </chakra.button>
          )
        })}
      </Grid>
      {segments.map((s) => (
        <Box key={s.from} aria-hidden position="absolute" top="50%" rounded="full" pointerEvents="none" style={{ ...barStyle(s.from, s.to), height: NODE, marginTop: -NODE / 2, background: color }} />
      ))}
      {preview && (
        <Box aria-hidden position="absolute" top="50%" rounded="full" pointerEvents="none" borderWidth="2px" borderColor="brand.solid" bg="brand.subtle" opacity={0.85} style={{ ...barStyle(preview.from, preview.to), height: NODE, marginTop: -NODE / 2 }} />
      )}
    </Box>
  )
}

interface EditorProps {
  dks: DksKey
  color: string
  feed: LiveFeed<readonly number[]>
  /** Binding whose key the palette changes. */
  binding: number
  onBinding: (b: number) => void
  onChange: (d: DksKey) => void
}

function Editor({ dks, color, feed, binding, onBinding, onChange }: EditorProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const setActions = (b: number, actions: DksBinding['actions']) => onChange({ ...dks, bindings: dks.bindings.map((x, i) => (i === b ? { ...x, actions } : x)) as unknown as DksKey['bindings'] })
  return (
    <Stack gap="2">
      <Grid templateColumns="44px minmax(0, 1fr)" columnGap="3" rowGap="1.5" alignItems="center">
        <Box />
        <PointHeaders dks={dks} feed={feed} color={color} />
        {BINDINGS.map((i) => {
          const b = dks.bindings[i]
          const name = b.code ? describeKeycode(b.code).name[locale] : t('dks.binding', { n: i + 1 })
          return (
            <Box key={i} display="contents">
              <Keycap
                size={36}
                legend={b.code ? codeLabel(b.code, locale) : '+'}
                sublegend={isModifier(b.code) ? (b.code < 0xe4 ? t('palette.left') : t('palette.right')) : undefined}
                empty={b.code === 0}
                active={i === binding}
                description={b.code ? name : t('dks.noKey')}
                onClick={() => onBinding(i)}
              />
              <Box opacity={b.code ? 1 : 0.45}>
                <Track binding={b} name={name} color={color} onChange={(actions) => setActions(i, actions)} />
              </Box>
            </Box>
          )
        })}
      </Grid>
      <Hint>{t('dks.gridHint')}</Hint>
    </Stack>
  )
}

/** Keyboard keys by category; a click gives the key to the selected binding. */
function KeyPalette({ current, disabled, onPick }: { current: number; disabled: boolean; onPick: (code: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const [tab, setTab] = useState<string>(PALETTE[0].category)
  const tips = useTooltipScope({ openDelay: 250 })
  const cap = (k: KeycodeInfo) => (
    <Keycap
      key={k.code}
      size={PALETTE_CAP}
      legend={k.label[locale]}
      sublegend={isModifier(k.code) ? (k.code < 0xe4 ? t('palette.left') : t('palette.right')) : undefined}
      description={k.name[locale]}
      active={k.code === current}
      disabled={disabled}
      onClick={() => onPick(k.code)}
    />
  )
  return (
    <Tabs.Root value={tab} onValueChange={(e) => setTab(e.value)} lazyMount variant="line" size="sm" display="flex" flexDirection="column" flex="1" minH="0" gap="2" {...tips.props}>
      <HScroll active={tab}>
        <Tabs.List flexWrap="nowrap" minW="max-content">
          {PALETTE.map((g) => (
            <Tabs.Trigger key={g.category} value={g.category} h="8" px="2.5" fontSize="13px">
              {CATEGORY_LABELS[g.category][locale]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </HScroll>
      {PALETTE.map((g) => (
        <Tabs.Content key={g.category} value={g.category} flex="1" minH="0" overflowY="auto" p="0.5" m="-0.5">
          <Grid templateColumns={`repeat(auto-fill, ${PALETTE_CAP}px)`} gap="1.5" alignContent="start">
            {g.items.map(cap)}
          </Grid>
        </Tabs.Content>
      ))}
      {tips.tooltip}
    </Tabs.Root>
  )
}

export default function DksPage() {
  const { t } = useTranslation()
  const { info, dks, setDks } = useKeyboard()
  const keys = info?.keys ?? KEY_LAYOUT.length
  const max = info?.dksSlots ?? 0
  const feed = useDepthFeed(keys, max > 0)
  const [selectedKey, setSelectedKey] = useState<number | null>(null)
  const [binding, setBinding] = useState(0)

  // The selected dynamic key, or the first one.
  const slot = Math.max(0, dks.findIndex((d) => d.key === selectedKey))
  const current = dks[slot] as DksKey | undefined
  const full = dks.length >= max

  const save = (next: readonly DksKey[]) => {
    setDks(next).catch((e: unknown) => toaster.create({ type: 'error', title: t('dks.saveError'), description: errorText(e) }))
  }
  const update = (d: DksKey) => save(dks.map((x) => (x.key === d.key ? d : x)))
  const select = (key: number) => {
    setSelectedKey(key)
    setBinding(0)
  }

  const onKeyGesture = (g: KeyGesture) => {
    if (g.phase !== 'start' || max === 0) return
    if (dks.some((d) => d.key === g.index)) {
      select(g.index)
    } else if (full) {
      toaster.create({ type: 'warning', title: t('dks.full') })
    } else {
      save([...dks, emptyDks(g.index)])
      select(g.index)
    }
  }

  const visuals = useMemo<KeyVisual[]>(
    () =>
      KEY_LAYOUT.map((pos) => {
        const i = dks.findIndex((d) => d.key === pos.index)
        if (i < 0) return { state: 'idle' }
        return { tint: i === slot ? undefined : slotColor(i), state: i === slot ? 'selected' : 'idle', sublegend: 'DKS', marker: dks[i].top / FULL }
      }),
    [dks, slot],
  )

  // Live depth on the keyboard: dynamic keys fill in their colour once past their first point.
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: (i) => {
        const depth = feed.get()[i] ?? 0
        if (depth <= 0) return null
        const s = dks.findIndex((d) => d.key === i)
        return { fill: depth, fillColor: s >= 0 && depth * FULL >= dks[s].top ? slotColor(s) : IDLE_FILL }
      },
    }),
    [feed, dks],
  )

  if (info && max === 0) {
    return (
      <>
        <KeyboardStage ariaLabel={t('dks.keyboardAria')} />
        <Box maxW="md">
          <Notice icon={<LuCpu />} title={t('dks.oldFirmware')} text={t('dks.oldFirmwareText')} action={t('dks.update')} onAction={() => navigate('firmware')} />
        </Box>
      </>
    )
  }

  const color = slotColor(slot)
  const points = (top: number, bottom: number, moved: 'top' | 'bottom') => current && update({ ...current, ...clampDksPoints(top, bottom, moved) })
  const pick = (code: number) => {
    if (!current) return
    update({ ...current, bindings: current.bindings.map((b, i) => (i === binding ? { ...b, code } : b)) as unknown as DksKey['bindings'] })
  }

  return (
    <>
      <KeyboardStage ariaLabel={t('dks.keyboardAria')} visuals={visuals} live={live} onKeyGesture={onKeyGesture} />
      <Panel columns="minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1.2fr)" flex="1" minH="0">
        <Section
          title={t('dks.title')}
          aside={
            <Text fontSize="xs" fontFamily="mono" color="ink.faint">
              {t('dks.of', { count: dks.length, max })}
            </Text>
          }
        >
          <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="2">
            {Array.from({ length: max }, (_, i) => {
              const d = dks[i]
              if (!d) return <EmptyChip key={`empty-${i}`} next={i === dks.length} />
              return <SlotChip key={d.key} dks={d} slot={i} selected={i === slot} onSelect={() => select(d.key)} onRemove={() => save(dks.filter((x) => x !== d))} />
            })}
          </Grid>
          {current ? (
            <Stack gap="3">
              <PointSlider label={t('dks.top')} units={current.top} min={DKS_MIN} max={DKS_MAX - DKS_MIN_GAP} color={color} onChange={(v) => points(v, current.bottom, 'top')} />
              <PointSlider label={t('dks.bottom')} units={current.bottom} min={DKS_MIN + DKS_MIN_GAP} max={DKS_MAX} color={color} onChange={(v) => points(current.top, v, 'bottom')} />
            </Stack>
          ) : null}
          <HStack gap="2.5" align="flex-start" color={current ? 'ink.faint' : 'brand.fg'} fontSize="xs">
            <Box pt="0.5" flexShrink="0">
              <LuMousePointerClick />
            </Box>
            <Text lineHeight="1.4">{full ? t('dks.full') : t('dks.addHint')}</Text>
          </HStack>
        </Section>
        {current ? (
          <Section title={t('dks.editorTitle', { key: keyLabel(current.key) })}>
            <Editor key={current.key} dks={current} color={color} feed={feed} binding={binding} onBinding={setBinding} onChange={update} />
          </Section>
        ) : (
          <Section title={t('dks.introTitle')}>
            <Text fontSize="sm" color="ink.text" lineHeight="1.5">
              {t('dks.introText')}
            </Text>
            <Hint>{t('dks.replaces')}</Hint>
          </Section>
        )}
        <Section
          title={t('dks.paletteTitle', { n: binding + 1 })}
          minH="0"
          aside={
            current && current.bindings[binding].code !== 0 ? (
              <Button size="2xs" variant="ghost" color="ink.muted" onClick={() => pick(0)}>
                {t('dks.clearKey')}
              </Button>
            ) : undefined
          }
        >
          <KeyPalette current={current?.bindings[binding].code ?? 0} disabled={!current} onPick={pick} />
          {current ? <Hint>{t('dks.replaces')}</Hint> : null}
        </Section>
      </Panel>
    </>
  )
}
