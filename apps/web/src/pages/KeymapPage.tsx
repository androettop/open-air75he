import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Box, Button, Grid, HStack, IconButton, Input, InputGroup, Kbd, Menu, Portal, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCopy, LuEllipsis, LuEraser, LuMousePointerClick, LuSearch, LuX } from 'react-icons/lu'
import { CATEGORY_LABELS, KC_NO, KC_TRNS, KEY_LAYOUT, describeKeycode, parseLayerCode } from '@open-air75he/protocol'
import { layerColor, layerNameKey } from '../app/layers'
import { keyName, resolveKey } from '../app/keys'
import { KeyboardStage } from '../app/stage'
import { Hint, Panel } from '../components/common/Panel'
import { KeycodePalette } from '../components/keymap/KeycodePalette'
import { searchKeycodes } from '../components/keymap/search'
import { Keycap } from '../components/keymap/Keycap'
import { type KeyGesture, type KeyVisual } from '../components/keyboard/KeyboardView'
import { useTooltipScope } from '../components/ui/tooltip-scope'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard } from '../state/keyboardContext'
import { useLayerState } from '../state/liveLayerContext'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Toolbar row height and gap to the panel: the panel takes the rest of the fixed bottom area. */
const PANEL_H = 'calc({sizes.layout.content} - 32px - 32px - 10px)'

/** Keys that do something on a layer (base: not "none"; others: not transparent). */
function assignedCount(codes: readonly number[], layer: number) {
  const empty = layer === 0 ? KC_NO : KC_TRNS
  return codes.reduce((n, c) => (c === empty ? n : n + 1), 0)
}

const ColumnTitle = ({ children }: { children: string }) => (
  <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em" truncate>
    {children}
  </Text>
)

interface LayerBarProps {
  layer: number
  onChange: (l: number) => void
}

/** Horizontal layer switcher: color, name, whether the layer is in use and live-active. */
function LayerBar({ layer, onChange }: LayerBarProps) {
  const { t } = useTranslation()
  const { info, keymaps } = useKeyboard()
  const live = useLayerState()
  const layers = Array.from({ length: info?.layers ?? 8 }, (_, l) => l)
  return (
    <HStack gap="1" role="tablist" aria-label={t('keymap.layers')} minW="0" overflowX="auto" css={{ scrollbarWidth: 'none' }}>
      {layers.map((l) => {
        const selected = l === layer
        const count = assignedCount(keymaps[l] ?? [], l)
        const used = l === 0 || count > 0
        const active = l > 0 && (live.mask & (1 << l)) !== 0
        const color = layerColor(l)
        const tip = [used ? t('keymap.assigned', { count }) : t('keymap.unused'), active ? t('keymap.activeNow') : null].filter(Boolean).join(' · ')
        return (
          <chakra.button
            key={l}
            type="button"
            data-tip={tip}
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(l)}
            display="flex"
            alignItems="center"
            gap="2"
            h="8"
            px="2.5"
            flexShrink={0}
            rounded="md"
            borderWidth="1px"
            borderColor={selected ? undefined : 'transparent'}
            bg={selected ? 'surface.raised' : 'transparent'}
            cursor="pointer"
            _hover={{ bg: selected ? 'surface.raised' : 'surface.hover' }}
            _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '1px' }}
            style={selected ? { borderColor: color } : undefined}
          >
            <Box
              boxSize="2.5"
              rounded="sm"
              borderWidth="1.5px"
              style={{ borderColor: color, background: used ? color : 'transparent' }}
              aria-hidden
            />
            <Text fontSize="sm" whiteSpace="nowrap" fontWeight={selected ? '600' : '500'} color={selected ? 'ink.strong' : used ? 'ink.text' : 'ink.faint'}>
              {t(layerNameKey(l))}
            </Text>
            {active && <Box boxSize="1.5" rounded="full" style={{ background: color }} aria-label={t('keymap.activeNow')} />}
          </chakra.button>
        )
      })}
    </HStack>
  )
}

/** Less frequent layer actions: copy another layer here, clear this layer. */
function LayerMenu({ layer }: { layer: number }) {
  const { t } = useTranslation()
  const { info, keymaps, setLayer } = useKeyboard()
  const layers = Array.from({ length: info?.layers ?? 8 }, (_, l) => l)
  const name = t(layerNameKey(layer))

  const copyFrom = async (source: number) => {
    try {
      await setLayer(layer, keymaps[source] ?? [])
      toaster.create({ type: 'success', title: t('keymap.copied', { from: source, to: layer }) })
    } catch (e) {
      toaster.create({ type: 'error', title: t('keymap.copyError'), description: errorText(e) })
    }
  }
  const clear = async () => {
    try {
      await setLayer(layer, (keymaps[layer] ?? []).map(() => (layer === 0 ? KC_NO : KC_TRNS)))
    } catch (e) {
      toaster.create({ type: 'error', title: t('keymap.clearError'), description: errorText(e) })
    }
  }

  return (
    <Menu.Root positioning={{ placement: 'bottom-start' }}>
      <Menu.Trigger asChild>
        <IconButton size="sm" variant="ghost" color="ink.muted" aria-label={t('keymap.layerActions', { name })}>
          <LuEllipsis />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="52">
            <Menu.ItemGroup>
              <Menu.ItemGroupLabel>
                <HStack gap="1.5">
                  <LuCopy /> {t('keymap.copyInto', { name })}
                </HStack>
              </Menu.ItemGroupLabel>
              {layers
                .filter((l) => l !== layer)
                .map((l) => (
                  <Menu.Item key={l} value={`copy-${l}`} onSelect={() => void copyFrom(l)}>
                    <Box boxSize="2" rounded="sm" style={{ background: layerColor(l) }} />
                    {t(layerNameKey(l))}
                  </Menu.Item>
                ))}
            </Menu.ItemGroup>
            <Menu.Separator />
            <Menu.Item value="clear" color="fg.error" _hover={{ bg: 'bg.error', color: 'fg.error' }} onSelect={() => void clear()}>
              <LuEraser /> {t('keymap.clearLayer', { name })}
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  )
}

interface SearchProps {
  query: string
  onQuery: (q: string) => void
  onSubmit: () => void
}

/** Keycode search; `/` focuses it from anywhere on the page, Enter assigns the best match. */
function KeycodeSearch({ query, onQuery, onSubmit }: SearchProps) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      onSubmit()
      e.currentTarget.select()
    } else if (e.key === 'Escape' && query) {
      e.preventDefault()
      onQuery('')
    }
  }
  return (
    <InputGroup
      startElement={<LuSearch />}
      endElement={
        query ? (
          <IconButton size="2xs" variant="ghost" aria-label={t('palette.clearSearch')} onClick={() => onQuery('')} me="-1">
            <LuX />
          </IconButton>
        ) : (
          <Kbd size="sm">/</Kbd>
        )
      }
      w={{ base: '56', xl: '72', '2xl': '80' }}
      flexShrink={0}
    >
      <Input
        ref={input}
        size="sm"
        h="8"
        placeholder={t('palette.search')}
        aria-label={t('palette.searchLabel')}
        value={query}
        onChange={(e) => onQuery(e.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
    </InputGroup>
  )
}

interface KeyCardProps {
  layer: number
  selected: number | null
  onLayer: (l: number) => void
  onAssign: (code: number) => void
}

/** The key being edited: its current assignment, quick actions and what it does on every layer. */
function KeyCard({ layer, selected, onLayer, onAssign }: KeyCardProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { keymaps } = useKeyboard()
  if (selected === null) {
    return (
      <Stack gap="3" p="3" justify="center" align="center" textAlign="center" h="full" color="ink.muted">
        <LuMousePointerClick size="20" />
        <Text fontSize="sm" color="ink.text">
          {t('keymap.empty')}
        </Text>
        <Hint>{layer === 0 ? t('keymap.baseHint') : t('keymap.upperHint')}</Hint>
      </Stack>
    )
  }
  const pos = KEY_LAYOUT[selected]
  const current = keymaps[layer]?.[selected] ?? KC_NO
  const info = describeKeycode(current)
  const below = current === KC_TRNS && layer > 0 ? describeKeycode(resolveKey(keymaps, (1 << layer) - 1, selected).code) : null
  const target = parseLayerCode(current)?.layer
  const layers = keymaps.length || 8
  return (
    <Stack gap="2.5" p="3" h="full" minH="0">
      <HStack justify="space-between" gap="2" minH="5">
        <ColumnTitle>{t('keymap.keyTitle', { name: pos ? keyName(pos.name, locale) : selected })}</ColumnTitle>
        <HStack gap="1.5" flexShrink={0}>
          <Box boxSize="2" rounded="sm" style={{ background: layerColor(layer) }} />
          <Text fontSize="xs" color="ink.muted">
            {t(layerNameKey(layer))}
          </Text>
        </HStack>
      </HStack>
      <HStack gap="3" align="center">
        <Keycap
          size={60}
          legend={current === KC_TRNS ? '▽' : info.label[locale]}
          sublegend={target !== undefined ? `L${target}` : undefined}
          tint={target !== undefined ? layerColor(target) : undefined}
          dim={current === KC_TRNS || current === KC_NO}
        />
        <Stack gap="0.5" minW="0">
          <Text fontSize="sm" fontWeight="600" color="ink.strong" lineClamp={2} lineHeight="1.3">
            {info.name[locale]}
          </Text>
          <Text fontSize="xs" color="ink.muted" lineClamp={2}>
            {below ? t('keymap.fallsTo', { name: below.name[locale] }) : CATEGORY_LABELS[info.category][locale]}
          </Text>
        </Stack>
      </HStack>
      <HStack gap="1.5">
        {layer > 0 && (
          <Button size="2xs" variant="outline" onClick={() => onAssign(KC_TRNS)} disabled={current === KC_TRNS}>
            {t('keymap.transparent')}
          </Button>
        )}
        <Button size="2xs" variant="outline" onClick={() => onAssign(KC_NO)} disabled={current === KC_NO}>
          {t('keymap.disable')}
        </Button>
      </HStack>
      <Stack gap="1.5" mt="auto">
        <Text fontSize="xs" color="ink.faint">
          {t('keymap.acrossLayers')}
        </Text>
        <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="1">
          {Array.from({ length: layers }, (_, l) => {
            const code = keymaps[l]?.[selected] ?? KC_TRNS
            const legend = code === KC_TRNS ? '▽' : code === KC_NO ? '—' : describeKeycode(code).label[locale]
            const on = l === layer
            return (
              <chakra.button
                key={l}
                type="button"
                data-tip={`${t(layerNameKey(l))}: ${describeKeycode(code).name[locale]}`}
                onClick={() => onLayer(l)}
                aria-pressed={on}
                display="flex"
                alignItems="center"
                gap="1.5"
                h="6"
                px="1.5"
                rounded="sm"
                borderWidth="1px"
                borderColor={on ? undefined : 'line.subtle'}
                cursor="pointer"
                _hover={{ bg: 'surface.hover' }}
                _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
                style={on ? { borderColor: layerColor(l) } : undefined}
              >
                <Box w="2px" h="3" rounded="full" flexShrink={0} style={{ background: layerColor(l) }} />
                <Text fontSize="xs" truncate color={code === KC_TRNS || code === KC_NO ? 'ink.faint' : 'ink.text'}>
                  {legend}
                </Text>
              </chakra.button>
            )
          })}
        </Grid>
      </Stack>
    </Stack>
  )
}

interface LayerRef {
  layer: number
  key: number
  code: number
}

interface LayerLinksProps {
  layer: number
  onJump: (layer: number, key: number) => void
}

/** One layer key in the links column: where it is and what it does. */
function LinkItem({ item, dot, onJump }: { item: LayerRef; dot: number; onJump: LayerLinksProps['onJump'] }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const pos = KEY_LAYOUT[item.key]
  const key = pos ? keyName(pos.name, locale) : String(item.key)
  return (
    <chakra.button
      type="button"
      onClick={() => onJump(item.layer, item.key)}
      display="flex"
      alignItems="center"
      gap="2.5"
      px="2"
      py="1"
      rounded="md"
      textAlign="left"
      cursor="pointer"
      flexShrink={0}
      _hover={{ bg: 'surface.hover' }}
      _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
    >
      <Box w="2px" h="6" rounded="full" flexShrink={0} style={{ background: layerColor(dot) }} />
      <Stack gap="0" minW="0">
        <Text fontSize="sm" color="ink.text" truncate>
          {describeKeycode(item.code).name[locale]}
        </Text>
        <Text fontSize="xs" color="ink.muted" truncate>
          {t('keymap.onLayer', { key, layer: t(layerNameKey(item.layer)) })}
        </Text>
      </Stack>
    </chakra.button>
  )
}

/** Wide screens: how the layer is reached and which layer keys it holds. Clicking one selects it. */
function LayerLinks({ layer, onJump }: LayerLinksProps) {
  const { t } = useTranslation()
  const { keymaps } = useKeyboard()
  const { incoming, outgoing } = useMemo(() => {
    const incoming: LayerRef[] = []
    const outgoing: LayerRef[] = []
    keymaps.forEach((codes, l) =>
      codes.forEach((code, key) => {
        const target = parseLayerCode(code)?.layer
        if (target === undefined) return
        if (l === layer) outgoing.push({ layer: l, key, code })
        // A key on the layer itself can't reach it.
        else if (target === layer) incoming.push({ layer: l, key, code })
      }),
    )
    return { incoming, outgoing }
  }, [keymaps, layer])
  return (
    <Stack gap="2" p="3" h="full" minH="0" overflowY="auto" display={{ base: 'none', '2xl': 'flex' }}>
      <ColumnTitle>{t('keymap.reach')}</ColumnTitle>
      {layer === 0 ? (
        <Hint>{t('keymap.reachBase')}</Hint>
      ) : incoming.length === 0 ? (
        <Hint>{t('keymap.reachNone')}</Hint>
      ) : (
        incoming.map((r) => <LinkItem key={`${r.layer}-${r.key}`} item={r} dot={r.layer} onJump={onJump} />)
      )}
      <Box mt="2">
        <ColumnTitle>{t('keymap.outgoing')}</ColumnTitle>
      </Box>
      {outgoing.length === 0 ? (
        <Hint>{t('keymap.outgoingNone')}</Hint>
      ) : (
        outgoing.map((r) => <LinkItem key={`${r.layer}-${r.key}`} item={r} dot={parseLayerCode(r.code)?.layer ?? r.layer} onJump={onJump} />)
      )}
    </Stack>
  )
}

export default function KeymapPage() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { info, keymaps, setKey } = useKeyboard()
  const [layer, setLayerIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const layers = info?.layers ?? 8
  const codes = useMemo(() => keymaps[layer] ?? [], [keymaps, layer])

  const visuals = useMemo<KeyVisual[]>(
    () =>
      codes.map((code, i) => {
        // Transparent keys show the underlying layers' keycode, dimmed.
        if (code === KC_TRNS && layer > 0) {
          const below = resolveKey(keymaps, (1 << layer) - 1, i)
          return { legend: describeKeycode(below.code).label[locale], sublegend: '▽', state: i === selected ? 'selected' : 'dim' }
        }
        const target = parseLayerCode(code)?.layer
        return {
          legend: code === KC_NO ? '' : describeKeycode(code).label[locale],
          sublegend: target !== undefined ? `L${target}` : undefined,
          tint: target !== undefined ? layerColor(target) : undefined,
          state: i === selected ? 'selected' : 'idle',
        }
      }),
    [codes, keymaps, layer, selected, locale],
  )

  const assign = async (code: number) => {
    if (selected === null) return
    try {
      await setKey(layer, selected, code)
    } catch (e) {
      toaster.create({ type: 'error', title: t('keymap.assignError'), description: errorText(e) })
    }
  }
  // Stable: the shared keyboard isn't updated on every render of this page.
  const onKeyGesture = useCallback((g: KeyGesture) => {
    if (g.phase === 'start') setSelected((s) => (s === g.index ? null : g.index))
  }, [])
  const tips = useTooltipScope({ openDelay: 300 })

  const current = selected !== null ? (codes[selected] ?? KC_NO) : null
  const submitSearch = () => {
    const best = searchKeycodes(query, locale, layer > 0)[0]
    if (best) void assign(best.code)
  }

  return (
    <>
      <KeyboardStage
        ariaLabel={t('keymap.keyboardAria', { n: layer })}
        visuals={visuals}
        onKeyGesture={onKeyGesture}
      />
      <Stack gap="10px" {...tips.props}>
        <HStack h="8" gap="2" justify="space-between">
          <HStack gap="1" minW="0">
            <LayerBar layer={layer} onChange={setLayerIndex} />
            <LayerMenu layer={layer} />
          </HStack>
          <KeycodeSearch query={query} onQuery={setQuery} onSubmit={submitSearch} />
        </HStack>
        <Panel
          columns="248px minmax(0, 1fr)"
          templateColumns={{ base: '1fr', lg: '248px minmax(0, 1fr)', '2xl': '272px minmax(0, 1fr) 280px' }}
          h={{ lg: PANEL_H }}
        >
          <KeyCard
            layer={layer}
            selected={selected}
            onLayer={setLayerIndex}
            onAssign={(c) => void assign(c)}
          />
          <Box p="3" minH="0" h="full">
            <KeycodePalette current={current} allowTransparent={layer > 0} layers={layers} query={query} onPick={(c) => void assign(c)} />
          </Box>
          <LayerLinks
            layer={layer}
            onJump={(l, key) => {
              setLayerIndex(l)
              setSelected(key)
            }}
          />
        </Panel>
        {tips.tooltip}
      </Stack>
    </>
  )
}
