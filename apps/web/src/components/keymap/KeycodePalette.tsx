import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box, Grid, HStack, NativeSelect, Stack, Tabs, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import {
  CATEGORY_LABELS,
  KC_RGB_PRESET,
  KC_TRNS,
  KEYCODES,
  LAYER_ACTION_LABELS,
  describeKeycode,
  df,
  lt,
  mo,
  parseLayerCode,
  tg,
  to,
  type KeycodeCategory,
  type KeycodeInfo,
  type LayerAction,
  type Locale,
} from '@open-air75he/protocol'
import { layerColor } from '../../app/layers'
import { useLocale } from '../../i18n'
import { Hint } from '../common/Panel'
import { useTooltipScope } from '../ui/tooltip-scope'
import { Keycap } from './Keycap'
import { searchKeycodes } from './search'

const ORDER: KeycodeCategory[] = ['letters', 'numbers', 'basic', 'modifiers', 'symbols', 'navigation', 'function', 'numpad', 'media', 'lighting', 'special']

/** Side of a palette keycap (px). Three rows fit the bottom panel. */
const CAP = 54
const GAP = 8

/** Colors of the lighting presets (RGB0..RGB9: off, red, orange, yellow, green, teal, blue, purple, pink, white). */
const PRESET_SWATCHES = ['transparent', '#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f', '#ffffff']

const TAP_KEYS = KEYCODES.filter((k) => k.code >= 0x04 && k.code <= 0xe7)

interface CapCtx {
  current: number | null
  locale: Locale
  /** Stable across renders (memoized keycaps don't re-render for it). */
  onPick: (code: number) => void
}

interface PaletteCapProps {
  info: KeycodeInfo
  locale: Locale
  active: boolean
  disabled: boolean
  left: string
  right: string
  onPick: (code: number) => void
}

/** Only the keycaps whose state changed re-render (e.g. the old and new assignment). */
const PaletteCap = memo(function PaletteCap({ info, locale, active, disabled, left, right, onPick }: PaletteCapProps) {
  const layer = parseLayerCode(info.code)
  const modifierSide = info.code >= 0xe0 && info.code <= 0xe7 ? (info.code < 0xe4 ? left : right) : undefined
  const preset = info.code >= KC_RGB_PRESET && info.code < KC_RGB_PRESET + PRESET_SWATCHES.length ? PRESET_SWATCHES[info.code - KC_RGB_PRESET] : undefined
  return (
    <Keycap
      size={CAP}
      legend={info.label[locale] || '∅'}
      sublegend={modifierSide}
      swatch={preset}
      tint={layer ? layerColor(layer.layer) : undefined}
      description={info.name[locale]}
      active={active}
      disabled={disabled}
      onClick={() => onPick(info.code)}
    />
  )
})

function CapGrid({ items, ctx }: { items: readonly KeycodeInfo[]; ctx: CapCtx }) {
  const { t } = useTranslation()
  const left = t('palette.left')
  const right = t('palette.right')
  return (
    <Grid templateColumns={`repeat(auto-fill, ${CAP}px)`} gap={`${GAP}px`} alignContent="start">
      {items.map((k) => (
        <PaletteCap
          key={k.code}
          info={k}
          locale={ctx.locale}
          active={k.code === ctx.current}
          disabled={ctx.current === null}
          left={left}
          right={right}
          onPick={ctx.onPick}
        />
      ))}
    </Grid>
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
}

/** All assignable keycodes as keycaps: by category or by search, plus the layer keys. One click assigns. */
export function KeycodePalette({ current, allowTransparent, layers, query, onPick }: KeycodePaletteProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const [tab, setTab] = useState<string>('letters')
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
  const ctx: CapCtx = { current, locale, onPick: pick }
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
    <Tabs.Root value={tab} onValueChange={(e) => setTab(e.value)} lazyMount variant="line" size="sm" display="flex" flexDirection="column" h="full" minH="0" gap="3" {...tips.props}>
      <Box overflowX="auto" flexShrink={0} css={{ scrollbarWidth: 'none' }}>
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
      </Box>
      {groups.map((g) => (
        <Tabs.Content key={g.category} value={g.category} flex="1" minH="0" overflowY="auto" p="0.5" m="-0.5">
          <CapGrid items={g.items} ctx={ctx} />
        </Tabs.Content>
      ))}
      <Tabs.Content value="layers" flex="1" minH="0" overflowY="auto" p="0.5" m="-0.5">
        <LayerMatrix ctx={ctx} layers={layers} />
      </Tabs.Content>
      {tips.tooltip}
    </Tabs.Root>
  )
}
