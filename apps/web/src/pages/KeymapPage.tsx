import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Box, Button, Grid, HStack, IconButton, Input, InputGroup, Kbd, Menu, Portal, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuBan, LuCopy, LuEllipsis, LuEraser, LuGamepad2, LuMousePointerClick, LuSearch, LuX, LuZap } from 'react-icons/lu'
import { CATEGORY_LABELS, DEFAULT_SWITCH_KEYS, KC_NO, KC_TRNS, KEY_LAYOUT, describeKeycode, isGamepadCode, isMidiCode, macroSlot, parseLayerCode, type SwitchState } from '@open-air75he/protocol'
import { gamepadIdle, gamepadInput, keycodeDisplay } from '../app/keycodeDisplay'
import { GamepadIcon } from '../components/common/GamepadIcon'
import { HScroll } from '../components/common/HScroll'
import { navigate, takeIntent } from '../app/routes'
import { GamepadNotice, MacroNotice, MidiNotice } from '../components/keymap/FeatureNotice'
import { layerColor, layerNameKey } from '../app/layers'
import { keyName, resolveKey } from '../app/keys'
import { KeyboardStage } from '../app/stage'
import { Hint, Panel } from '../components/common/Panel'
import { KeycodePalette } from '../components/keymap/KeycodePalette'
import { searchKeycodes } from '../components/keymap/search'
import { Keycap } from '../components/keymap/Keycap'
import { type KeyGesture, type KeyVisual } from '../components/keyboard/KeyboardView'
import { SWITCH_KEY } from '../components/keyboard/geometry'
import { SwitchCard } from '../components/keymap/SwitchCard'
import { useTooltipScope } from '../components/ui/tooltip-scope'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard, useKeyboardSelect } from '../state/keyboardContext'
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
    <HScroll active={layer} fade="surface.canvas">
    <HStack gap="1" role="tablist" aria-label={t('keymap.layers')} w="max-content">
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
    </HScroll>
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
  /** Every key of the layer to `code` (transparent or disabled); one undo step. */
  const fill = async (code: number) => {
    try {
      await setLayer(layer, (keymaps[layer] ?? []).map(() => code))
      toaster.create({ type: 'success', title: t(code === KC_TRNS ? 'keymap.allTransparentDone' : 'keymap.allDisabledDone', { name }), description: t('keymap.undoHint') })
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
            {layer > 0 && (
              <Menu.Item value="transparent" onSelect={() => void fill(KC_TRNS)}>
                <LuEraser /> {t('keymap.allTransparent')}
              </Menu.Item>
            )}
            <Menu.Item value="disable" color="fg.error" _hover={{ bg: 'bg.error', color: 'fg.error' }} onSelect={() => void fill(KC_NO)}>
              <LuBan /> {t('keymap.allDisabled')}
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
  /** Palette category on screen (its notice shows when no key needs one). */
  tab: string
  onLayer: (l: number) => void
  onAssign: (code: number) => void
}

/** Warning for the key's assignment or the palette category: gamepad off, or macro missing. */
function useNotice(code: number | null, tab: string) {
  const gamepad = useKeyboardSelect((k) => k.gamepad)
  const macros = useKeyboardSelect((k) => k.macros)
  const midi = useKeyboardSelect((k) => k.info?.midi ?? true)
  const idle = gamepadIdle(gamepad)
  if (!midi && ((code !== null && isMidiCode(code)) || tab === 'midi')) return <MidiNotice />
  if (code !== null) {
    if (idle && isGamepadCode(code)) return <GamepadNotice reason={idle} />
    const slot = macroSlot(code)
    if (slot !== null && !macros[slot]) return <MacroNotice slot={slot} />
  }
  if (tab === 'gamepad' && idle) return <GamepadNotice reason={idle} />
  if (tab === 'macros' && macros.every((m) => m === null)) return <MacroNotice slot={null} />
  return null
}

/** No key selected: what to do, or the notice of the palette category. */
function NoKey({ layer, notice }: { layer: number; notice: ReactNode }) {
  const { t } = useTranslation()
  if (notice) {
    return (
      <Stack gap="3" p="3" justify="center" h="full">
        {notice}
      </Stack>
    )
  }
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

/** What the key does on every layer; clicking one goes to that layer. */
function AcrossLayers({ layer, selected, onLayer }: { layer: number; selected: number; onLayer: (l: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { keymaps, macros } = useKeyboard()
  const layers = keymaps.length || 8
  return (
    <Stack gap="1.5" mt="auto">
      <Text fontSize="xs" color="ink.faint">
        {t('keymap.acrossLayers')}
      </Text>
      <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="1">
        {Array.from({ length: layers }, (_, l) => {
          const code = keymaps[l]?.[selected] ?? KC_TRNS
          const d = keycodeDisplay(code, locale, macros)
          const blank = code === KC_TRNS || code === KC_NO
          const on = l === layer
          return (
            <chakra.button
              key={l}
              type="button"
              data-tip={`${t(layerNameKey(l))}: ${d.name}`}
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
              <Text fontSize="xs" truncate color={blank ? 'ink.faint' : 'ink.text'}>
                {code === KC_TRNS ? '▽' : code === KC_NO ? '—' : d.label}
              </Text>
            </chakra.button>
          )
        })}
      </Grid>
    </Stack>
  )
}

/** The key's current assignment: keycap, name, and what it falls to or its category. */
function Assignment({ layer, selected, code }: { layer: number; selected: number; code: number }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { keymaps, macros } = useKeyboard()
  const shown = keycodeDisplay(code, locale, macros)
  const below = code === KC_TRNS && layer > 0 ? keycodeDisplay(resolveKey(keymaps, (1 << layer) - 1, selected).code, locale, macros) : null
  const target = parseLayerCode(code)?.layer
  const pad = gamepadInput(code)
  return (
    <HStack gap="3" align="center">
      <Keycap
        size={60}
        icon={pad !== null ? <GamepadIcon input={pad} /> : undefined}
        legend={code === KC_TRNS ? '▽' : shown.label}
        sublegend={target !== undefined ? `L${target}` : shown.sub}
        tint={target !== undefined ? layerColor(target) : shown.tint}
        dim={code === KC_TRNS || code === KC_NO}
        empty={shown.empty}
      />
      <Stack gap="0.5" minW="0">
        <Text fontSize="sm" fontWeight="600" color="ink.strong" lineClamp={2} lineHeight="1.3">
          {shown.name}
        </Text>
        <Text fontSize="xs" color="ink.muted" lineClamp={2}>
          {below ? t('keymap.fallsTo', { name: below.name }) : CATEGORY_LABELS[describeKeycode(code).category][locale]}
        </Text>
      </Stack>
    </HStack>
  )
}

/** The key being edited: its current assignment, quick actions and what it does on every layer. */
function KeyCard({ layer, selected, tab, onLayer, onAssign }: KeyCardProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { keymaps } = useKeyboard()
  const code = selected === null ? null : (keymaps[layer]?.[selected] ?? KC_NO)
  const notice = useNotice(code, tab)
  if (selected === null || code === null) return <NoKey layer={layer} notice={notice} />
  const pos = KEY_LAYOUT[selected]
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
      <Assignment layer={layer} selected={selected} code={code} />
      <HStack gap="1.5" w="full">
        {layer > 0 && (
          <Button size="2xs" variant="outline" flex="1" minW="0" px="2" onClick={() => onAssign(KC_TRNS)} disabled={code === KC_TRNS} title={t('keymap.transparentHint')}>
            {t('keymap.transparent')}
            <Kbd size="sm" ms="0.5">
              ⌫
            </Kbd>
          </Button>
        )}
        <Button size="2xs" variant="outline" flex="1" minW="0" px="2" onClick={() => onAssign(KC_NO)} disabled={code === KC_NO} title={t('keymap.disableHint')}>
          {t('keymap.disable')}
          <Kbd size="sm" ms="0.5">
            {t('keymap.deleteKey')}
          </Kbd>
        </Button>
      </HStack>
      {notice ? <Box mt="auto">{notice}</Box> : <AcrossLayers layer={layer} selected={selected} onLayer={onLayer} />}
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

/** Wide screens, gamepad category: whether the gamepad works and where to set it up. */
function GamepadContext() {
  const { t } = useTranslation()
  const gamepad = useKeyboardSelect((k) => k.gamepad)
  const idle = gamepadIdle(gamepad)
  return (
    <Stack gap="2.5" p="3" h="full" minH="0" display={{ base: 'none', '2xl': 'flex' }}>
      <ColumnTitle>{t('keymap.gamepadTitle')}</ColumnTitle>
      <HStack gap="2" color={idle ? 'ink.muted' : 'brand.fg'} fontSize="sm">
        <LuGamepad2 />
        <Text>{idle ? t(`keymap.gamepad_${idle}`) : t('keymap.gamepadReady', { kind: gamepad?.settings.xinput ? 'XInput' : 'HID' })}</Text>
      </HStack>
      <Hint>{t('keymap.gamepadHint')}</Hint>
      <Button size="xs" variant="outline" alignSelf="flex-start" mt="auto" onClick={() => navigate('gamepad')}>
        {t('keymap.gamepadSetup')}
      </Button>
    </Stack>
  )
}

/** Wide screens, macros category: the macros that exist, each opens in the editor. */
function MacroContext() {
  const { t } = useTranslation()
  const macros = useKeyboardSelect((k) => k.macros)
  const defined = macros.flatMap((m, slot) => (m ? [{ slot, name: m.name || t('macros.unnamed', { n: slot + 1 }), steps: m.stepCount }] : []))
  return (
    <Stack gap="2" p="3" h="full" minH="0" display={{ base: 'none', '2xl': 'flex' }}>
      <ColumnTitle>{t('keymap.macrosTitle', { count: defined.length, max: macros.length })}</ColumnTitle>
      <Stack gap="0.5" flex="1" minH="0" overflowY="auto" mx="-1.5">
        {defined.length === 0 ? (
          <Hint>{t('keymap.noMacrosText')}</Hint>
        ) : (
          defined.map((m) => (
            <chakra.button
              key={m.slot}
              type="button"
              onClick={() => navigate('macros', { macroSlot: m.slot })}
              display="flex"
              alignItems="center"
              gap="2"
              px="1.5"
              py="1"
              rounded="md"
              textAlign="left"
              cursor="pointer"
              flexShrink={0}
              _hover={{ bg: 'surface.hover' }}
              _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
            >
              <Box color="ink.faint" flexShrink={0}>
                <LuZap size="12" />
              </Box>
              <Text fontSize="sm" color="ink.text" flex="1" truncate>
                {m.name}
              </Text>
              <Text fontSize="xs" fontFamily="mono" color="ink.faint">
                {m.steps}
              </Text>
            </chakra.button>
          ))
        )}
      </Stack>
      <Button size="xs" variant="outline" alignSelf="flex-start" onClick={() => navigate('macros')}>
        {t('keymap.manageMacros')}
      </Button>
    </Stack>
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

/** Palette tab where a keycode is: layer keys have their own tab, the rest go by category. */
function tabOf(code: number): string {
  return parseLayerCode(code) ? 'layers' : describeKeycode(code).category
}

/** What the switch on the back does at each position (read from the keyboard), and how to change it. */
function useSwitchKeys() {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  const [state, setState] = useState<SwitchState | null>(null)
  useEffect(() => {
    if (!api) return
    let cancelled = false
    void api.getSwitch().then((s) => !cancelled && setState(s), () => undefined)
    return () => {
      cancelled = true
    }
  }, [api])
  const set = async (keys: [number, number, number]) => {
    if (!api) return
    try {
      setState(await api.setSwitch(keys))
    } catch (e) {
      toaster.create({ type: 'error', title: t('switch.error'), description: errorText(e) })
    }
  }
  return { state, set }
}

export default function KeymapPage() {
  const { t } = useTranslation()
  const locale = useLocale()
  const { info, keymaps, macros, setKey } = useKeyboard()
  const [layer, setLayerIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const switchKeys = useSwitchKeys()
  const switchPosition = useLayerState().switchPosition
  /** Position of the switch the palette assigns to (while the switch is selected). */
  const [switchEdit, setSwitchEdit] = useState(0)
  const onSwitch = selected === SWITCH_KEY
  const [tab, setTab] = useState(() => takeIntent('keymap').category ?? 'letters')
  /** Bumped to scroll the palette to the current keycode. */
  const [reveal, setReveal] = useState(0)
  /** Shows `code` in the palette: its tab, scrolled to its keycap. */
  const show = useCallback((code: number | undefined) => {
    if (code === undefined) return
    setTab(tabOf(code))
    setReveal((r) => r + 1)
  }, [])
  const layers = info?.layers ?? 8
  const codes = useMemo(() => keymaps[layer] ?? [], [keymaps, layer])

  const visuals = useMemo<KeyVisual[]>(
    () =>
      codes.map((code, i) => {
        // Transparent keys show the underlying layers' keycode, dimmed.
        if (code === KC_TRNS && layer > 0) {
          const below = resolveKey(keymaps, (1 << layer) - 1, i)
          return { legend: keycodeDisplay(below.code, locale, macros).label, sublegend: '▽', state: i === selected ? 'selected' : 'dim' }
        }
        const target = parseLayerCode(code)?.layer
        const d = keycodeDisplay(code, locale, macros)
        return {
          legend: code === KC_NO ? '' : d.label,
          padInput: gamepadInput(code) ?? undefined,
          sublegend: target !== undefined ? `L${target}` : d.empty ? '∅' : d.sub,
          tint: target !== undefined ? layerColor(target) : d.tint,
          state: i === selected ? 'selected' : d.empty ? 'dim' : 'idle',
        }
      }),
    [codes, keymaps, layer, selected, locale, macros],
  )

  const assign = async (code: number) => {
    if (selected === null) return
    if (selected === SWITCH_KEY) {
      const keys = [...(switchKeys.state?.keys ?? DEFAULT_SWITCH_KEYS)] as [number, number, number]
      keys[switchEdit] = code
      return switchKeys.set(keys)
    }
    try {
      await setKey(layer, selected, code)
    } catch (e) {
      toaster.create({ type: 'error', title: t('keymap.assignError'), description: errorText(e) })
    }
  }
  // Stable: the shared keyboard isn't updated on every render of this page.
  // Picking the switch edits the position it is in now.
  const positionRef = useRef(switchPosition)
  useEffect(() => {
    positionRef.current = switchPosition
  }, [switchPosition])
  const latest = useRef({ codes, switchKeys: switchKeys.state?.keys, selected })
  useEffect(() => {
    latest.current = { codes, switchKeys: switchKeys.state?.keys, selected }
  })
  const onKeyGesture = useCallback(
    (g: KeyGesture) => {
      if (g.phase !== 'start') return
      const { codes: now, switchKeys: keys, selected: was } = latest.current
      if (was === g.index) {
        setSelected(null)
        return
      }
      setSelected(g.index)
      if (g.index === SWITCH_KEY) {
        setSwitchEdit(positionRef.current)
        show(keys?.[positionRef.current])
      } else {
        show(now[g.index])
      }
    },
    [show],
  )
  /** Another layer: shows where the selected key's assignment is on it. */
  const changeLayer = (l: number) => {
    setLayerIndex(l)
    if (selected !== null && selected !== SWITCH_KEY) show(keymaps[l]?.[selected])
  }
  const editSwitch = (position: number) => {
    setSwitchEdit(position)
    show(switchKeys.state?.keys[position])
  }
  const tips = useTooltipScope({ openDelay: 300 })

  // Shortcuts for the selected key: Delete disables it, Backspace makes it transparent, Esc
  // deselects. Not while typing in a field.
  const onShortcut = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (selected === null || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return
    const code = selected === SWITCH_KEY ? (switchKeys.state?.keys[switchEdit] ?? KC_NO) : (codes[selected] ?? KC_NO)
    if (e.key === 'Delete') {
      e.preventDefault()
      if (code !== KC_NO) void assign(KC_NO)
    } else if (e.key === 'Backspace' && layer > 0 && selected !== SWITCH_KEY) {
      e.preventDefault()
      if (code !== KC_TRNS) void assign(KC_TRNS)
    } else if (e.key === 'Escape') {
      setSelected(null)
    }
  })
  useEffect(() => {
    const listener = (e: globalThis.KeyboardEvent) => onShortcut(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const current = onSwitch ? (switchKeys.state?.keys[switchEdit] ?? null) : selected !== null ? (codes[selected] ?? KC_NO) : null
  const submitSearch = () => {
    const best = searchKeycodes(query, locale, layer > 0 && !onSwitch)[0]
    if (best) void assign(best.code)
  }

  return (
    <>
      <KeyboardStage
        ariaLabel={t('keymap.keyboardAria', { n: layer })}
        visuals={visuals}
        onKeyGesture={onKeyGesture}
        switchState={onSwitch ? 'selected' : 'idle'}
      />
      <Stack gap="10px" {...tips.props}>
        <HStack h="8" gap="2" justify="space-between">
          <HStack gap="1" minW="0">
            <LayerBar layer={layer} onChange={changeLayer} />
            <LayerMenu layer={layer} />
          </HStack>
          <KeycodeSearch query={query} onQuery={setQuery} onSubmit={submitSearch} />
        </HStack>
        <Panel
          columns="248px minmax(0, 1fr)"
          templateColumns={{ base: '1fr', lg: '248px minmax(0, 1fr)', '2xl': '272px minmax(0, 1fr) 280px' }}
          h={{ lg: PANEL_H }}
        >
          {onSwitch && switchKeys.state ? (
            <SwitchCard
              state={{ ...switchKeys.state, position: switchPosition }}
              editing={switchEdit}
              onEdit={editSwitch}
              onReset={() => void switchKeys.set([...DEFAULT_SWITCH_KEYS])}
            />
          ) : (
            <KeyCard
              layer={layer}
              selected={onSwitch ? null : selected}
              tab={tab}
              onLayer={changeLayer}
              onAssign={(c) => void assign(c)}
            />
          )}
          <Box p="3" minH="0" h="full">
            <KeycodePalette current={current} allowTransparent={layer > 0 && !onSwitch} layers={layers} query={query} onPick={(c) => void assign(c)} tab={tab} onTab={setTab} reveal={reveal} />
          </Box>
          {tab === 'gamepad' ? (
            <GamepadContext />
          ) : tab === 'macros' ? (
            <MacroContext />
          ) : (
            <LayerLinks
              layer={layer}
              onJump={(l, key) => {
                setLayerIndex(l)
                setSelected(key)
                show(keymaps[l]?.[key])
              }}
            />
          )}
        </Panel>
        {tips.tooltip}
      </Stack>
    </>
  )
}
