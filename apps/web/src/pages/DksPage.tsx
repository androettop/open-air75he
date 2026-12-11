import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { Box, Button, Grid, HStack, Slider, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { IconType } from 'react-icons'
import { LuArrowDown, LuArrowDownToLine, LuArrowUp, LuArrowUpFromLine, LuMousePointerClick } from 'react-icons/lu'
import { DKS_MAX, DKS_MIN, DKS_MIN_GAP, DKS_POINTS, EMPTY_DKS, KC_DKS, KEY_LAYOUT, clampDksPoints, dksSlot, mmToUnits, unitsToMm, type Dks, type DksBinding, type Locale, type MacroSummary } from '@open-air75he/protocol'
import { actionsOf, segmentAt, segmentsOf, withSegment } from '../app/dks'
import { ADVANCED_TINT, keycodeDisplay } from '../app/keycodeDisplay'
import { formatMm } from '../app/keys'
import { KeyboardStage } from '../app/stage'
import { isModifier, keyLabel, restored, useLayerSelection, useLayerSlots, useSaveError, type Entry } from '../app/advancedKeys'
import { AdvancedNav, KeyChip, KeyChips, KeyPalette, LayerSelect, OldFirmware } from '../components/advanced/shared'
import { Hint, Panel, Section } from '../components/common/Panel'
import { type KeyGesture, type KeyVisual } from '../components/keyboard/KeyboardView'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { Keycap } from '../components/keymap/Keycap'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard, useKeyboardSelect } from '../state/keyboardContext'
import { keyId } from '../state/patch'
import { useDepthFeed, type LiveFeed } from '../state/live'

/** Depth units at full travel (the depth feed reports 0..1 of this). */
const FULL = 250
const IDLE_FILL = '#9e9ea7'
const STEP_MM = 0.05
/** Diameter of a tap, and height of a hold bar (px). */
const NODE = 22
const BINDINGS = [0, 1, 2, 3] as const
const COLOR = ADVANCED_TINT

type Point = (typeof DKS_POINTS)[number]
const POINTS: Record<Point, { icon: IconType; label: 'down' | 'bottomOut' | 'lift' | 'up'; hint: 'downHint' | 'bottomHint' | 'liftHint' | 'upHint'; deep: boolean }> = {
  down: { icon: LuArrowDown, label: 'down', hint: 'downHint', deep: false },
  bottom: { icon: LuArrowDownToLine, label: 'bottomOut', hint: 'bottomHint', deep: true },
  lift: { icon: LuArrowUpFromLine, label: 'lift', hint: 'liftHint', deep: true },
  up: { icon: LuArrowUp, label: 'up', hint: 'upHint', deep: false },
}

type Macros = readonly (MacroSummary | null)[]

/** The keys a dynamic key sends, e.g. `W · Shift`. */
const summary = (d: Dks, locale: Locale, macros: Macros) =>
  d.bindings
    .filter((b) => b.code !== 0 && b.actions.some((a) => a !== 'none'))
    .map((b) => keycodeDisplay(b.code, locale, macros).label)
    .join(' · ')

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
function useLiveStage(feed: LiveFeed<readonly number[]>, keyIndex: number, dks: Dks): number {
  return useSyncExternalStore(feed.subscribe, () => {
    const d = (feed.get()[keyIndex] ?? 0) * FULL
    return d >= dks.bottom ? 2 : d >= dks.top ? 1 : 0
  })
}

/** Column headers of the editor: the four points, lit while the key is past them. */
function PointHeaders({ dks, keyIndex, feed, color }: { dks: Dks; keyIndex: number; feed: LiveFeed<readonly number[]>; color: string }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const stage = useLiveStage(feed, keyIndex, dks)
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
  dks: Dks
  /** Key using it, for the live position. */
  keyIndex: number
  color: string
  feed: LiveFeed<readonly number[]>
  /** Binding whose key the palette changes. */
  binding: number
  onBinding: (b: number) => void
  onChange: (d: Dks) => void
}

function Editor({ dks, keyIndex, color, feed, binding, onBinding, onChange }: EditorProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const setActions = (b: number, actions: DksBinding['actions']) => onChange({ ...dks, bindings: dks.bindings.map((x, i) => (i === b ? { ...x, actions } : x)) as unknown as Dks['bindings'] })
  return (
    <Stack gap="2">
      <Grid templateColumns="44px minmax(0, 1fr)" columnGap="3" rowGap="1.5" alignItems="center">
        <Box />
        <PointHeaders dks={dks} keyIndex={keyIndex} feed={feed} color={color} />
        {BINDINGS.map((i) => {
          const b = dks.bindings[i]
          const shown = keycodeDisplay(b.code, locale, macros)
          const name = b.code ? shown.name : t('dks.binding', { n: i + 1 })
          return (
            <Box key={i} display="contents">
              <Keycap
                size={36}
                legend={b.code ? shown.label : '+'}
                tint={b.code ? shown.tint : undefined}
                sublegend={isModifier(b.code) ? (b.code < 0xe4 ? t('palette.left') : t('palette.right')) : undefined}
                empty={b.code === 0}
                active={i === binding}
                description={b.code ? name : t('advanced.noKey')}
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


/** How the keyboard shows the layer's dynamic keys, and their live depth. */
function useStageLooks(entries: readonly Entry[], entry: Entry | undefined, dks: readonly Dks[], feed: LiveFeed<readonly number[]>) {
  const visuals = useMemo<KeyVisual[]>(
    () =>
      KEY_LAYOUT.map((pos) => {
        const e = entries.find((x) => x.key === pos.index)
        if (!e) return { state: 'idle' }
        const selected = e.key === entry?.key
        return { tint: selected ? undefined : COLOR, state: selected ? 'selected' : 'idle', sublegend: 'DKS', marker: (dks[e.slot]?.top ?? 0) / FULL }
      }),
    [entries, entry, dks],
  )

  // Live depth on the keyboard: dynamic keys fill in their colour once past their first point.
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: (i) => {
        const depth = feed.get()[i] ?? 0
        if (depth <= 0) return null
        const e = entries.find((x) => x.key === i)
        return { fill: depth, fillColor: e && depth * FULL >= (dks[e.slot]?.top ?? FULL) ? COLOR : IDLE_FILL }
      },
    }),
    [feed, entries, dks],
  )
  return { visuals, live }
}


/** The dynamic keys of a layer and how to change them. */
function useLayerDks(layer: number) {
  const { info, dks, change } = useKeyboard()
  const max = Math.min(info?.dksSlots ?? 0, dks.length)
  const { entries, used, free, codeAt } = useLayerSlots(layer, dksSlot, max)
  const fail = useSaveError()
  const update = (slot: number, d: Dks) => {
    change({ dks: new Map([[slot, d]]) }).catch(fail)
  }

  /** Makes `key` dynamic on this layer; it starts out sending what it sent, held all the way. */
  const add = (key: number, slot: number) => {
    const code = codeAt(key)
    const first: DksBinding = code ? { code, actions: ['press', 'none', 'none', 'release'] } : EMPTY_DKS.bindings[0]
    const start: Dks = { ...EMPTY_DKS, bindings: [first, EMPTY_DKS.bindings[1], EMPTY_DKS.bindings[2], EMPTY_DKS.bindings[3]] }
    change({ keymap: new Map([[keyId(layer, key), KC_DKS + slot]]), dks: new Map([[slot, start]]) }).catch(fail)
  }

  /** Back to a normal key: the first key it sent, or nothing. */
  const remove = (e: Entry) => {
    change({ keymap: new Map([[keyId(layer, e.key), restored(dks[e.slot]?.bindings[0].code ?? 0, layer)]]) }).catch(fail)
  }

  return { max, dks, entries, used, free, update, add, remove }
}

interface KeyListProps {
  layer: number
  onLayer: (layer: number) => void
  entries: readonly Entry[]
  dks: readonly Dks[]
  selected: Entry | undefined
  count: number
  max: number
  full: boolean
  onSelect: (key: number) => void
  onRemove: (e: Entry) => void
  onChange: (d: Dks) => void
}

/** Left column: layer, its dynamic keys, and the two points of the selected one. */
function KeyList({ layer, onLayer, entries, dks, selected, count, max, full, onSelect, onRemove, onChange }: KeyListProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const current = selected && dks[selected.slot]
  return (
    <Section
      title={t('dks.title')}
      minH="0"
      aside={
        <Text fontSize="xs" fontFamily="mono" color="ink.faint">
          {t('advanced.of', { count, max })}
        </Text>
      }
    >
      <LayerSelect layer={layer} onChange={onLayer} />
      {entries.length > 0 && (
        <KeyChips>
          {entries.map((e) => (
            <KeyChip
              key={e.key}
              name={keyLabel(e.key)}
              summary={summary(dks[e.slot], locale, macros)}
              selected={e.key === selected?.key}
              removeLabel={t('advanced.remove', { key: keyLabel(e.key) })}
              onSelect={() => onSelect(e.key)}
              onRemove={() => onRemove(e)}
            />
          ))}
        </KeyChips>
      )}
      {current && (
        <Stack gap="3" flexShrink="0">
          <PointSlider label={t('dks.top')} units={current.top} min={DKS_MIN} max={DKS_MAX - DKS_MIN_GAP} color={COLOR} onChange={(v) => onChange({ ...current, ...clampDksPoints(v, current.bottom, 'top') })} />
          <PointSlider label={t('dks.bottom')} units={current.bottom} min={DKS_MIN + DKS_MIN_GAP} max={DKS_MAX} color={COLOR} onChange={(v) => onChange({ ...current, ...clampDksPoints(current.top, v, 'bottom') })} />
        </Stack>
      )}
      <HStack gap="2.5" align="flex-start" color={current ? 'ink.faint' : 'brand.fg'} fontSize="xs" flexShrink="0">
        <Box pt="0.5" flexShrink="0">
          <LuMousePointerClick />
        </Box>
        <Text lineHeight="1.4">{full ? t('advanced.full') : t('dks.addHint')}</Text>
      </HStack>
    </Section>
  )
}

export default function DksPage() {
  const { t } = useTranslation()
  const info = useKeyboardSelect((k) => k.info)
  const { layer, selectLayer, selectedKey, select: selectKey } = useLayerSelection()
  const [binding, setBinding] = useState(0)
  const { max, dks, entries, used, free, update, add, remove } = useLayerDks(layer)
  const feed = useDepthFeed(info?.keys ?? KEY_LAYOUT.length, max > 0)

  // The selected dynamic key, or the first one.
  const entry = entries.find((e) => e.key === selectedKey) ?? entries[0]
  const current = entry && dks[entry.slot]
  const { visuals, live } = useStageLooks(entries, entry, dks, feed)

  const select = (key: number) => {
    selectKey(key)
    setBinding(0)
  }
  const onKeyGesture = (g: KeyGesture) => {
    if (g.phase !== 'start') return
    if (entries.some((e) => e.key === g.index)) return select(g.index)
    if (free === undefined) return void toaster.create({ type: 'warning', title: t('advanced.full') })
    add(g.index, free)
    select(g.index)
  }

  if (info && max === 0) return <OldFirmware ariaLabel={t('dks.keyboardAria')} />

  const change = (d: Dks) => entry && update(entry.slot, d)
  const code = current?.bindings[binding].code ?? 0
  const pick = (c: number) => current && change({ ...current, bindings: current.bindings.map((b, i) => (i === binding ? { ...b, code: c } : b)) as unknown as Dks['bindings'] })

  return (
    <>
      <KeyboardStage ariaLabel={t('dks.keyboardAria')} visuals={visuals} live={live} onKeyGesture={onKeyGesture} />
      <AdvancedNav />
      <Panel columns="minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1.2fr)" flex="1" minH="0">
        <KeyList layer={layer} onLayer={selectLayer} entries={entries} dks={dks} selected={entry} count={used} max={max} full={free === undefined} onSelect={select} onRemove={remove} onChange={change} />
        {current ? (
          <Section title={t('dks.editorTitle', { key: keyLabel(entry.key) })}>
            <Editor key={`${layer}:${entry.key}`} dks={current} keyIndex={entry.key} color={COLOR} feed={feed} binding={binding} onBinding={setBinding} onChange={change} />
          </Section>
        ) : (
          <Section title={t('dks.introTitle')}>
            <Text fontSize="sm" color="ink.text" lineHeight="1.5">
              {t('dks.introText')}
            </Text>
            <Hint>{t('advanced.perLayer')}</Hint>
          </Section>
        )}
        <Section
          title={t('dks.paletteTitle', { n: binding + 1 })}
          minH="0"
          aside={
            code !== 0 && (
              <Button size="2xs" variant="ghost" color="ink.muted" onClick={() => pick(0)}>
                {t('advanced.clearKey')}
              </Button>
            )
          }
        >
          <KeyPalette current={code} disabled={!current} onPick={pick} />
        </Section>
      </Panel>
    </>
  )
}
