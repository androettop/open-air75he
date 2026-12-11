import { useEffect, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, Grid, GridItem, HStack, IconButton, NativeSelect, Stack, Tabs, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import {
  CATEGORY_LABELS,
  KC_MIDI,
  KC_RGB_PRESET,
  KC_RGB_SIDE_EFFECT,
  KC_TRNS,
  KEYCODES,
  LAYER_ACTION_LABELS,
  describeKeycode,
  df,
  lt,
  midiNote,
  mo,
  noteName,
  parseLayerCode,
  tg,
  to,
  type KeycodeCategory,
  type KeycodeInfo,
  type LayerAction,
  type Locale,
  type MacroSummary,
} from '@open-air75he/protocol'
import { LuChevronLeft, LuChevronRight, LuZap } from 'react-icons/lu'
import { MIDI_TINT, gamepadInput, keycodeDisplay } from '../../app/keycodeDisplay'
import { GamepadIcon } from '../common/GamepadIcon'
import { HScroll } from '../common/HScroll'
import { layerColor } from '../../app/layers'
import { navigate } from '../../app/routes'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { useLocale } from '../../i18n'
import { Hint } from '../common/Panel'
import { useTooltipScope } from '../ui/tooltip-scope'
import { Keycap } from './Keycap'
import { searchKeycodes } from './search'

const ORDER: KeycodeCategory[] = ['letters', 'numbers', 'basic', 'modifiers', 'symbols', 'navigation', 'function', 'numpad', 'media', 'mouse', 'lighting', 'settings', 'gamepad', 'midi', 'macros', 'special']

/** Side bar lighting keys (effects and controls), marked as such in the palette. */
const isSideKey = (code: number) => (code >= KC_RGB_SIDE_EFFECT && code < KC_RGB_SIDE_EFFECT + 5) || (code >= 0x2160 && code <= 0x2167) || code === 0x2109

/** Side of a palette keycap (px). Three rows fit the bottom panel. */
const CAP = 54
const GAP = 8

/** Colors of the lighting presets (RGB0..RGB9: off, red, orange, yellow, green, teal, blue, purple, pink, white). */
const PRESET_SWATCHES = ['transparent', '#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f', '#ffffff']

const TAP_KEYS = KEYCODES.filter((k) => k.code >= 0x04 && k.code <= 0xe7)

interface CapCtx {
  current: number | null
  locale: Locale
  macros: readonly (MacroSummary | null)[]
  /** Stable across renders (memoized keycaps don't re-render for it). */
  onPick: (code: number) => void
}

interface PaletteCapProps {
  code: number
  legend: string
  description: string
  sublegend?: string
  swatch?: string
  tint?: string
  /** Gamepad input, drawn as its icon. */
  padInput?: number
  empty: boolean
  active: boolean
  disabled: boolean
  onPick: (code: number) => void
}

/** Only the keycaps whose state changed re-render (e.g. the old and new assignment). */
const PaletteCap = memo(function PaletteCap({ code, legend, description, sublegend, swatch, tint, padInput, empty, active, disabled, onPick }: PaletteCapProps) {
  return (
    <Keycap
      size={CAP}
      legend={legend || '∅'}
      sublegend={sublegend}
      swatch={swatch}
      tint={tint}
      icon={padInput !== undefined ? <GamepadIcon input={padInput} /> : undefined}
      empty={empty}
      description={description}
      active={active}
      disabled={disabled}
      onClick={() => onPick(code)}
    />
  )
})

function CapGrid({ items, ctx }: { items: readonly KeycodeInfo[]; ctx: CapCtx }) {
  const { t } = useTranslation()
  const left = t('palette.left')
  const right = t('palette.right')
  const bar = t('palette.bar')
  return (
    <Grid templateColumns={`repeat(auto-fill, ${CAP}px)`} gap={`${GAP}px`} alignContent="start">
      {items.map((k) => {
        const d = keycodeDisplay(k.code, ctx.locale, ctx.macros)
        const layer = parseLayerCode(k.code)
        const modifierSide = k.code >= 0xe0 && k.code <= 0xe7 ? (k.code < 0xe4 ? left : right) : undefined
        const preset = k.code >= KC_RGB_PRESET && k.code < KC_RGB_PRESET + PRESET_SWATCHES.length ? PRESET_SWATCHES[k.code - KC_RGB_PRESET] : undefined
        return (
          <PaletteCap
            key={k.code}
            code={k.code}
            legend={d.empty ? '+' : d.label}
            description={d.name}
            sublegend={modifierSide ?? (isSideKey(k.code) ? bar : d.empty ? String(k.code - 0x2800 + 1) : undefined)}
            swatch={preset}
            tint={layer ? layerColor(layer.layer) : d.empty ? undefined : d.tint}
            padInput={gamepadInput(k.code) ?? undefined}
            empty={d.empty}
            active={k.code === ctx.current}
            disabled={ctx.current === null}
            onPick={ctx.onPick}
          />
        )
      })}
    </Grid>
  )
}

/** Macros tab: the 32 macro keys, and a way to create one when there are none. */
function MacroGrid({ items, ctx }: { items: readonly KeycodeInfo[]; ctx: CapCtx }) {
  const { t } = useTranslation()
  const none = ctx.macros.every((m) => m === null)
  return (
    <Stack gap="3">
      {none && (
        <HStack gap="3" p="2.5" rounded="md" borderWidth="1px" borderStyle="dashed" borderColor="line.strong">
          <Box color="ink.muted" flexShrink={0}>
            <LuZap />
          </Box>
          <Stack gap="0" flex="1" minW="0">
            <Text fontSize="sm" color="ink.text">
              {t('palette.noMacros')}
            </Text>
            <Text fontSize="xs" color="ink.faint">
              {t('palette.noMacrosHint')}
            </Text>
          </Stack>
          <Button size="xs" colorPalette="brand" onClick={() => navigate('macros', { macroSlot: 0 })}>
            {t('palette.createMacro')}
          </Button>
        </HStack>
      )}
      <CapGrid items={items} ctx={ctx} />
    </Stack>
  )
}

/** Where each note of an octave goes on a piano (half-key columns; sharps on top). */
const PIANO: { step: number; column: number; top: boolean }[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((step) => {
  const top = [1, 3, 6, 8, 10].includes(step)
  const white = [0, 2, 4, 5, 7, 9, 11].indexOf(step)
  const below = [0, 2, 4, 5, 7, 9, 11].filter((w) => w < step).length
  return { step, top, column: top ? 2 * below : 2 * white + 1 }
})
/** Octaves of the MIDI notes: -1 (C-1 = 0) to 9 (G9 = 127). */
const OCTAVE_MIN = -1
const OCTAVE_MAX = 9

/** MIDI tab: one octave as a piano (pick the octave), then the octave and sustain keys. */
function MidiGrid({ items, ctx }: { items: readonly KeycodeInfo[]; ctx: CapCtx }) {
  const { t } = useTranslation()
  const playing = ctx.current === null ? null : midiNote(ctx.current)
  const [chosen, setChosen] = useState<number | null>(null)
  const octave = chosen ?? (playing === null ? 4 : Math.floor(playing / 12) - 1)
  const controls = items.filter((k) => midiNote(k.code) === null)
  const half = (CAP + GAP) / 2
  return (
    <Stack gap="3">
      <HStack gap="2">
        <IconButton size="xs" variant="outline" aria-label={t('palette.midi.octaveDown')} disabled={octave <= OCTAVE_MIN} onClick={() => setChosen(octave - 1)}>
          <LuChevronLeft />
        </IconButton>
        <Text fontSize="sm" color="ink.strong" fontWeight="600" minW="28" textAlign="center">
          {t('palette.midi.octave', { n: octave })}
        </Text>
        <IconButton size="xs" variant="outline" aria-label={t('palette.midi.octaveUp')} disabled={octave >= OCTAVE_MAX} onClick={() => setChosen(octave + 1)}>
          <LuChevronRight />
        </IconButton>
        <Hint>{t('palette.midi.hint')}</Hint>
      </HStack>
      <Grid templateColumns={`repeat(15, ${half}px)`} templateRows={`repeat(2, ${CAP}px)`} rowGap={`${GAP}px`} w="max-content">
        {PIANO.map(({ step, column, top }) => {
          const note = 12 * (octave + 1) + step
          const code = KC_MIDI + note
          return (
            <GridItem key={step} gridColumn={`${column + 1} / span 2`} gridRow={top ? 1 : 2} display="flex" justifyContent="center">
              <Keycap
                size={CAP}
                legend={noteName(note)}
                tint={MIDI_TINT}
                dim={top}
                description={describeKeycode(code).name[ctx.locale]}
                active={code === ctx.current}
                disabled={ctx.current === null || note > 127}
                onClick={() => ctx.onPick(code)}
              />
            </GridItem>
          )
        })}
      </Grid>
      <CapGrid items={controls} ctx={ctx} />
    </Stack>
  )
}

const ACTIONS: LayerAction[] = ['mo', 'tg', 'to', 'df', 'lt']
const BUILDERS: Record<Exclude<LayerAction, 'lt'>, (n: number) => number> = { mo, tg, to, df }
const LAYER_CAP = 32

/** Layer keys as a matrix: one row per action, one keycap per target layer. A click assigns it. */
function LayerMatrix({ ctx, layers }: { ctx: CapCtx; layers: number }) {
  const { t } = useTranslation()
  const { current, locale, onPick } = ctx
  const parsed = current === null ? null : parseLayerCode(current)
  const [tapChoice, setTapChoice] = useState<number | null>(null)
  const tapKey = tapChoice ?? (parsed?.action === 'lt' ? (parsed.key ?? 0x2c) : 0x2c)
  const targets = Array.from({ length: Math.min(layers, 8) }, (_, l) => l)
  const build = (action: LayerAction, n: number) => (action === 'lt' ? lt(n, tapKey) : BUILDERS[action](n))

  const changeTap = (key: number) => {
    setTapChoice(key)
    // A tap/hold key being edited follows the new tap key right away.
    if (parsed?.action === 'lt') onPick(lt(parsed.layer, key))
  }

  return (
    <Stack gap="1.5">
      {ACTIONS.map((action) => {
        const info = LAYER_ACTION_LABELS[action]
        return (
          <HStack key={action} gap="3" h={`${LAYER_CAP}px`}>
            <HStack data-tip={info.description[locale]} gap="2" w="40" flexShrink={0} cursor="default" tabIndex={0} rounded="sm" _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}>
              <Text fontFamily="mono" fontSize="xs" fontWeight="700" color="ink.strong" w="6">
                {info.short}
              </Text>
              <Text fontSize="sm" color="ink.muted" truncate>
                {info.name[locale]}
              </Text>
            </HStack>
            <HStack gap="1.5">
              {targets.map((n) => {
                const code = build(action, n)
                return (
                  <Keycap
                    key={n}
                    size={LAYER_CAP}
                    legend={String(n)}
                    tint={layerColor(n)}
                    description={describeKeycode(code).name[locale]}
                    active={code === current}
                    disabled={current === null}
                    onClick={() => onPick(code)}
                  />
                )
              })}
            </HStack>
            {action === 'lt' ? (
              <HStack gap="2" minW="0">
                <Text fontSize="xs" color="ink.muted" whiteSpace="nowrap">
                  {t('palette.tapKey')}
                </Text>
                <NativeSelect.Root size="xs" w="44">
                  <NativeSelect.Field value={tapKey} onChange={(e) => changeTap(Number(e.currentTarget.value))} aria-label={t('palette.tapKey')}>
                    {TAP_KEYS.map((k) => (
                      <option key={k.code} value={k.code}>
                        {k.name[locale]}
                      </option>
                    ))}
                  </NativeSelect.Field>
                  <NativeSelect.Indicator />
                </NativeSelect.Root>
              </HStack>
            ) : (
              <Text fontSize="xs" color="ink.faint" truncate minW="0" display={{ base: 'none', xl: 'block' }}>
                {info.description[locale]}
              </Text>
            )}
          </HStack>
        )
      })}
    </Stack>
  )
}

export interface KeycodePaletteProps {
  /** Keycode of the key being edited, or null when none is selected (keycaps are disabled). */
  current: number | null
  allowTransparent: boolean
  layers: number
  /** Search text (the input lives in the page toolbar). */
  query: string
  onPick: (code: number) => void
  /** Category shown (controlled: the page shows notices for it). */
  tab: string
  onTab: (tab: string) => void
  /** Changes when the current keycode should be brought into view (its tab is already `tab`). */
  reveal?: number
}

/** All assignable keycodes as keycaps: by category or by search, plus the layer keys. One click assigns. */
export function KeycodePalette({ current, allowTransparent, layers, query, onPick, tab, onTab, reveal }: KeycodePaletteProps) {
  const root = useRef<HTMLDivElement>(null)
  // Scrolls the current keycode into view once its tab has rendered.
  useEffect(() => {
    if (reveal === undefined) return
    const frame = requestAnimationFrame(() => {
      const cap = root.current?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) [aria-pressed="true"]')
      cap?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal])
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const groups = useMemo(() => {
    const map = new Map<KeycodeCategory, KeycodeInfo[]>()
    for (const k of KEYCODES) {
      if (k.category === 'layers') continue
      if (k.code === KC_TRNS && !allowTransparent) continue
      map.set(k.category, [...(map.get(k.category) ?? []), k])
    }
    return ORDER.filter((c) => map.has(c)).map((c) => ({ category: c, items: map.get(c) ?? [] }))
  }, [allowTransparent])
  const results = useMemo(() => searchKeycodes(query, locale, allowTransparent), [query, locale, allowTransparent])
  // Stable pick for the memoized keycaps; calls the latest `onPick`.
  const latestPick = useRef(onPick)
  useLayoutEffect(() => {
    latestPick.current = onPick
  }, [onPick])
  const pick = useCallback((code: number) => latestPick.current(code), [])
  const ctx: CapCtx = { current, locale, macros, onPick: pick }
  // One tooltip for all keycaps (instead of one per keycap).
  const tips = useTooltipScope({ openDelay: 250 })

  if (query.trim()) {
    return (
      <Stack gap="3" h="full" minH="0" {...tips.props}>
        <HStack h="8" gap="3" borderBottomWidth="1px" borderColor="line.subtle" flexShrink={0}>
          <Text fontSize="sm" fontWeight="600" color="ink.strong">
            {t('palette.results', { count: results.length })}
          </Text>
          {results.length > 0 && <Hint>{t('palette.enterHint')}</Hint>}
        </HStack>
        <Box flex="1" minH="0" overflowY="auto">
          {results.length > 0 ? (
            <CapGrid items={results} ctx={ctx} />
          ) : (
            <Text color="ink.muted" fontSize="sm">
              {t('palette.noResults', { query: query.trim() })}
            </Text>
          )}
        </Box>
        {tips.tooltip}
      </Stack>
    )
  }

  return (
    // Categories mount on first visit (not all ~300 keycaps up front) and stay mounted.
    <Tabs.Root ref={root} value={tab} onValueChange={(e) => onTab(e.value)} lazyMount variant="line" size="sm" display="flex" flexDirection="column" h="full" minH="0" gap="3" {...tips.props}>
      <HScroll active={tab}>
        <Tabs.List flexWrap="nowrap" minW="max-content">
          {groups.map((g) => (
            <Tabs.Trigger key={g.category} value={g.category} h="8" px="2.5" fontSize="13px">
              {CATEGORY_LABELS[g.category][locale]}
            </Tabs.Trigger>
          ))}
          <Tabs.Trigger value="layers" h="8" px="2.5" fontSize="13px">
            {CATEGORY_LABELS.layers[locale]}
          </Tabs.Trigger>
        </Tabs.List>
      </HScroll>
      {groups.map((g) => (
        <Tabs.Content key={g.category} value={g.category} flex="1" minH="0" overflowY="auto" p="0.5" m="-0.5">
          {g.category === 'macros' ? <MacroGrid items={g.items} ctx={ctx} /> : g.category === 'midi' ? <MidiGrid items={g.items} ctx={ctx} /> : <CapGrid items={g.items} ctx={ctx} />}
        </Tabs.Content>
      ))}
      <Tabs.Content value="layers" flex="1" minH="0" overflowY="auto" p="0.5" m="-0.5">
        <LayerMatrix ctx={ctx} layers={layers} />
      </Tabs.Content>
      {tips.tooltip}
    </Tabs.Root>
  )
}
