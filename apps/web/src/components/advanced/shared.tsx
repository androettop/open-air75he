import { useState, type ReactNode } from 'react'
import { Box, Button, Grid, HStack, IconButton, NativeSelect, Tabs, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCpu, LuMousePointerClick, LuX } from 'react-icons/lu'
import { CATEGORY_LABELS, KEYCODES, isBindable, type KeycodeCategory, type KeycodeInfo } from '@open-air75he/protocol'
import { keycodeDisplay } from '../../app/keycodeDisplay'
import { isModifier, keyLabel, type Entry } from '../../app/advancedKeys'
import { layerColor, layerNameKey } from '../../app/layers'
import { ADVANCED_TABS, advancedHref, navigate, useAdvancedTab } from '../../app/routes'
import { KeyboardStage } from '../../app/stage'
import { useLocale } from '../../i18n'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { HScroll } from '../common/HScroll'
import { Section } from '../common/Panel'
import { Notice } from '../keymap/FeatureNotice'
import { Keycap } from '../keymap/Keycap'
import { useTooltipScope } from '../ui/tooltip-scope'

const PALETTE_CAP = 44
const PALETTE_ORDER: KeycodeCategory[] = ['letters', 'numbers', 'basic', 'modifiers', 'symbols', 'navigation', 'function', 'numpad', 'media', 'mouse', 'layers', 'lighting', 'settings', 'macros', 'special']
const PALETTE = PALETTE_ORDER.map((category) => ({ category, items: KEYCODES.filter((k) => k.category === category && isBindable(k.code)) })).filter((g) => g.items.length > 0)

/** The functions of the Advanced view, as links. */
export function AdvancedNav() {
  const { t } = useTranslation()
  const tab = useAdvancedTab()
  return (
    <HStack as="nav" aria-label={t('advanced.nav')} gap="1" h="8" flexShrink="0">
      {ADVANCED_TABS.map((id) => (
        <Button key={id} asChild size="sm" variant={id === tab ? 'subtle' : 'ghost'} colorPalette={id === tab ? 'brand' : undefined} color={id === tab ? undefined : 'ink.muted'}>
          <a href={advancedHref(id)} aria-current={id === tab ? 'page' : undefined}>
            {t(`advanced.tabs.${id}`)}
          </a>
        </Button>
      ))}
    </HStack>
  )
}

/** Shown instead of a function the keyboard's firmware doesn't have yet. */
export function OldFirmware({ ariaLabel }: { ariaLabel: string }) {
  const { t } = useTranslation()
  return (
    <>
      <KeyboardStage ariaLabel={ariaLabel} />
      <AdvancedNav />
      <Box maxW="md">
        <Notice icon={<LuCpu />} title={t('advanced.oldFirmware')} text={t('advanced.oldFirmwareText')} action={t('advanced.update')} onAction={() => navigate('firmware')} />
      </Box>
    </>
  )
}

function LayerSelect({ layer, onChange }: { layer: number; onChange: (layer: number) => void }) {
  const { t } = useTranslation()
  const layers = useKeyboardSelect((k) => k.info?.layers ?? 8)
  return (
    <HStack gap="2" flexShrink="0">
      <Box boxSize="2.5" rounded="sm" flexShrink="0" style={{ background: layerColor(layer) }} />
      <NativeSelect.Root size="sm">
        <NativeSelect.Field value={layer} onChange={(e) => onChange(Number(e.currentTarget.value))} aria-label={t('advanced.layer')}>
          {Array.from({ length: layers }, (_, l) => l).map((l) => (
            <option key={l} value={l}>
              {t(layerNameKey(l))}
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
    </HStack>
  )
}

/** A key with an advanced function in the list: its name, what it sends, and a way to remove it. */
function KeyChip({ name, summary, selected, removeLabel, onSelect, onRemove }: { name: string; summary: string; selected: boolean; removeLabel: string; onSelect: () => void; onRemove: () => void }) {
  const { t } = useTranslation()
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
        ps="2.5"
        cursor="pointer"
        textAlign="start"
        aria-pressed={selected}
        onClick={onSelect}
        _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '2px' }}
      >
        <Text fontSize="sm" fontWeight="600" color="ink.strong" flexShrink="0">
          {name}
        </Text>
        <Text fontSize="xs" color="ink.faint" truncate>
          {summary || t('advanced.nothing')}
        </Text>
      </chakra.button>
      <IconButton size="xs" variant="ghost" color="ink.muted" aria-label={removeLabel} onClick={onRemove}>
        <LuX />
      </IconButton>
    </HStack>
  )
}

/** The list of a layer's keys with a function. */
function KeyChips({ children }: { children: ReactNode }) {
  return (
    <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="2" overflowY="auto" minH="11" flexShrink="1" p="0.5" m="-0.5">
      {children}
    </Grid>
  )
}

/** Keys another key can send, by category; a click picks one. */
function KeyPalette({ current, disabled, onPick }: { current: number; disabled: boolean; onPick: (code: number) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const [tab, setTab] = useState<string>(PALETTE[0].category)
  const tips = useTooltipScope({ openDelay: 250 })
  const cap = (k: KeycodeInfo) => {
    const d = keycodeDisplay(k.code, locale, macros)
    return (
      <Keycap
        key={k.code}
        size={PALETTE_CAP}
        legend={d.label}
        sublegend={isModifier(k.code) ? (k.code < 0xe4 ? t('palette.left') : t('palette.right')) : undefined}
        tint={d.tint}
        dim={d.empty}
        description={d.name}
        active={k.code === current}
        disabled={disabled}
        onClick={() => onPick(k.code)}
      />
    )
  }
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

interface KeyListProps {
  title: string
  /** Slots in use on every layer, and how many there are. */
  count: number
  max: number
  layer: number
  onLayer: (layer: number) => void
  /** Keys of the layer with the function. */
  entries: readonly Entry[]
  selected: Entry | undefined
  /** What the key of a slot sends, in a few words. */
  summary: (slot: number) => string
  onSelect: (key: number) => void
  onRemove: (e: Entry) => void
  /** How to add a key (shown while there is room). */
  addHint: string
  /** Settings of the selected key, under the list. */
  children?: ReactNode
}

/** First column of a per-layer function: the layer, its keys with the function, and how to add one. */
export function KeyList({ title, count, max, layer, onLayer, entries, selected, summary, onSelect, onRemove, addHint, children }: KeyListProps) {
  const { t } = useTranslation()
  return (
    <Section
      title={title}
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
              summary={summary(e.slot)}
              selected={e.key === selected?.key}
              removeLabel={t('advanced.remove', { key: keyLabel(e.key) })}
              onSelect={() => onSelect(e.key)}
              onRemove={() => onRemove(e)}
            />
          ))}
        </KeyChips>
      )}
      {children}
      {/* How to start; once there are keys, only that there is no room for more. */}
      {(entries.length === 0 || count >= max) && (
        <HStack gap="2.5" align="flex-start" color="brand.fg" fontSize="xs" flexShrink="0">
          <Box pt="0.5" flexShrink="0">
            <LuMousePointerClick />
          </Box>
          <Text lineHeight="1.4">{count >= max ? t('advanced.full') : addHint}</Text>
        </HStack>
      )}
    </Section>
  )
}

/** Last column: the palette that changes one of the keys the selected key sends (`code`). */
export function PaletteSection({ title, code, disabled, onPick }: { title: string; code: number; disabled: boolean; onPick: (code: number) => void }) {
  const { t } = useTranslation()
  return (
    <Section
      title={title}
      minH="0"
      aside={
        code !== 0 && (
          <Button size="2xs" variant="ghost" color="ink.muted" onClick={() => onPick(0)}>
            {t('advanced.clearKey')}
          </Button>
        )
      }
    >
      <KeyPalette current={code} disabled={disabled} onPick={onPick} />
    </Section>
  )
}
