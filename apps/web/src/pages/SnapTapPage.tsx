import { useMemo, useRef, useState } from 'react'
import { Box, Button, Grid, HStack, IconButton, Kbd, Stack, Switch, Text } from '@chakra-ui/react'
import { Trans, useTranslation } from 'react-i18next'
import { LuArrowLeftRight, LuGamepad2, LuMousePointerClick, LuPlus, LuX } from 'react-icons/lu'
import { KEY_LAYOUT, type SocdPair } from '@open-air75he/protocol'
import { keyIndex } from '../app/keys'
import { KeyboardStage } from '../app/stage'
import { Hint, Panel, Section } from '../components/common/Panel'
import { type KeyGesture, type KeyVisual } from '../components/keyboard/KeyboardView'
import { toaster } from '../components/ui/toaster-store'
import { LAYER_COLORS } from '../theme/system'
import { useKeyboard } from '../state/keyboardContext'

const PRESETS: { id: string; pair: [string, string] }[] = [
  { id: 'A · D', pair: ['A', 'D'] },
  { id: 'W · S', pair: ['W', 'S'] },
  { id: '← · →', pair: ['Left Arrow', 'Right Arrow'] },
  { id: '↑ · ↓', pair: ['Up Arrow', 'Down Arrow'] },
]

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const keyLabel = (i: number) => KEY_LAYOUT[i]?.label || KEY_LAYOUT[i]?.name || `#${i}`
const pairColor = (p: number) => LAYER_COLORS[p % LAYER_COLORS.length]

/** Small keycap-like label. */
function Cap({ children, color }: { children: string; color?: string }) {
  return (
    <Box
      as="span"
      display="inline-grid"
      placeItems="center"
      minW="7"
      h="7"
      px="1.5"
      rounded="md"
      borderWidth="1.5px"
      borderColor="line.strong"
      fontSize="sm"
      fontWeight="600"
      color="ink.strong"
      whiteSpace="nowrap"
      style={color ? { borderColor: color } : undefined}
    >
      {children}
    </Box>
  )
}

function PairSlot({ a, b, index, onRemove }: { a: number; b: number; index: number; onRemove: () => void }) {
  const { t } = useTranslation()
  const color = pairColor(index)
  return (
    <HStack gap="2" ps="2.5" pe="1" h="14" rounded="md" borderWidth="1px" borderColor="line.subtle" minW="0">
      <Box w="1" alignSelf="stretch" my="2" rounded="full" flexShrink="0" style={{ background: color }} />
      <HStack gap="1.5" flex="1" minW="0" justify="center">
        <Cap color={color}>{keyLabel(a)}</Cap>
        <Box color="ink.faint" flexShrink="0">
          <LuArrowLeftRight />
        </Box>
        <Cap color={color}>{keyLabel(b)}</Cap>
      </HStack>
      <IconButton size="xs" variant="ghost" color="ink.muted" aria-label={t('snaptap.remove', { a: keyLabel(a), b: keyLabel(b) })} onClick={onRemove}>
        <LuX />
      </IconButton>
    </HStack>
  )
}

/** An empty slot; the first one previews the pair being made. */
function EmptySlot({ from, to, next }: { from: number | null; to: number | null; next: boolean }) {
  const { t } = useTranslation()
  const building = next && from !== null
  return (
    <HStack gap="1.5" px="2.5" h="14" justify="center" rounded="md" borderWidth="1px" borderStyle="dashed" borderColor={building ? 'brand.solid' : 'line.subtle'} color="ink.faint" fontSize="xs" minW="0">
      {building ? (
        <>
          <Cap>{keyLabel(from)}</Cap>
          <Box flexShrink="0">
            <LuArrowLeftRight />
          </Box>
          {to !== null ? <Cap>{keyLabel(to)}</Cap> : <Text color="brand.fg">?</Text>}
        </>
      ) : (
        <Text truncate>{next ? t('snaptap.emptySlot') : ''}</Text>
      )}
    </HStack>
  )
}

function GameModeSection() {
  const { t } = useTranslation()
  const { mode, setOptions } = useKeyboard()
  if (!mode) return null
  const change = (gameMode: boolean) =>
    setOptions({ gameMode }).catch((err: unknown) => toaster.create({ type: 'error', title: t('snaptap.gameModeError'), description: errorText(err) }))
  return (
    <Section
      title={t('snaptap.gameMode')}
      aside={
        <HStack gap="1" fontSize="xs">
          <Kbd size="sm">Fn</Kbd>+<Kbd size="sm">G</Kbd>
        </HStack>
      }
    >
      <Stack gap="3" p="3" rounded="md" borderWidth="1px" borderColor={mode.gameMode ? 'brand.solid' : 'line.subtle'}>
        <HStack gap="3">
          <Box display="grid" placeItems="center" boxSize="9" rounded="md" borderWidth="1px" borderColor="line.subtle" color={mode.gameMode ? 'brand.fg' : 'ink.muted'} flexShrink="0" fontSize="lg">
            <LuGamepad2 />
          </Box>
          <Stack gap="0" flex="1" minW="0">
            <Text fontSize="sm" fontWeight="600" color="ink.strong">
              {t('snaptap.gameModeSwitch')}
            </Text>
            <Text fontSize="xs" color={mode.gameMode ? 'brand.fg' : 'ink.faint'}>
              {mode.gameMode ? t('snaptap.gameModeOn') : t('snaptap.gameModeOff')}
            </Text>
          </Stack>
          <Switch.Root checked={mode.gameMode} onCheckedChange={(e) => void change(e.checked)} colorPalette="brand">
            <Switch.HiddenInput />
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Label srOnly>{t('snaptap.gameModeSwitch')}</Switch.Label>
          </Switch.Root>
        </HStack>
      </Stack>
      <Hint>{t('snaptap.gameModeText')}</Hint>
    </Section>
  )
}

export default function SnapTapPage() {
  const { t } = useTranslation()
  const { info, socd, mode, setSocd, setOptions } = useKeyboard()
  const enabled = mode?.snapTap ?? true
  const setEnabled = (snapTap: boolean) =>
    setOptions({ snapTap }).catch((err: unknown) => toaster.create({ type: 'error', title: t('snaptap.saveError'), description: errorText(err) }))
  const [pending, setPending] = useState<number | null>(null)
  /** Key under the pointer while dragging from the pending key (preview of the pair). */
  const [target, setTarget] = useState<number | null>(null)
  /** The current gesture started on this key, which was already pending before it. */
  const gesture = useRef<{ from: number; wasPending: boolean } | null>(null)
  const max = info?.socdPairs ?? 8

  const save = async (pairs: readonly SocdPair[]) => {
    try {
      await setSocd(pairs)
    } catch (e) {
      toaster.create({ type: 'error', title: t('snaptap.saveError'), description: errorText(e) })
    }
  }

  const used = useMemo(() => new Map(socd.flatMap(([a, b], p) => [[a, p] as const, [b, p] as const])), [socd])
  const full = socd.length >= max

  const addPair = (a: number, b: number) => {
    if (a === b || used.has(a) || used.has(b) || full) {
      toaster.create({ type: 'warning', title: t('snaptap.invalid'), description: t('snaptap.invalidText', { max }) })
      return
    }
    void save([...socd, [a, b]])
  }

  // Click two keys, or press on one and release on the other.
  const onKeyGesture = (g: KeyGesture) => {
    if (g.phase === 'start') {
      if (used.has(g.index)) return
      if (pending === null || pending === g.index) {
        gesture.current = { from: g.index, wasPending: pending === g.index }
        setPending(g.index)
      } else {
        addPair(pending, g.index)
        setPending(null)
      }
      return
    }
    const from = gesture.current
    if (!from) return
    if (g.phase === 'enter') {
      setTarget(g.index !== from.from && !used.has(g.index) ? g.index : null)
      return
    }
    gesture.current = null
    setTarget(null)
    if (g.index !== null && g.index !== from.from) {
      addPair(from.from, g.index)
      setPending(null)
    } else if (g.index === from.from && from.wasPending) setPending(null)
  }

  const visuals = useMemo<KeyVisual[]>(
    () =>
      KEY_LAYOUT.map((pos) => {
        const p = used.get(pos.index)
        if (p !== undefined) {
          const [a, b] = socd[p]
          return { tint: pairColor(p), sublegend: `⇄ ${keyLabel(a === pos.index ? b : a)}` }
        }
        if (pos.index === pending || pos.index === target) return { state: 'selected' }
        return { state: 'idle' }
      }),
    [used, socd, pending, target],
  )

  const slots = Array.from({ length: max }, (_, i) => i)

  return (
    <>
      <KeyboardStage ariaLabel={t('snaptap.keyboardAria')} visuals={visuals} onKeyGesture={onKeyGesture} drag />
      <Panel columns="minmax(0, 2.4fr) minmax(0, 1fr) minmax(0, 1.1fr)" flex="1" minH="0">
        <Section
          title={t('snaptap.title')}
          aside={
            <HStack gap="3">
              <Switch.Root size="sm" colorPalette="brand" checked={enabled} onCheckedChange={(e) => void setEnabled(e.checked)}>
                <Switch.HiddenInput />
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Switch.Label fontSize="xs" color={enabled ? 'brand.fg' : 'ink.muted'}>
                  {enabled ? t('snaptap.on') : t('snaptap.off')}
                </Switch.Label>
              </Switch.Root>
              <Text fontSize="xs" fontFamily="mono" color="ink.faint">
                {t('snaptap.of', { count: socd.length, max })}
              </Text>
              {socd.length > 0 && (
                <Button size="2xs" variant="ghost" color="ink.muted" onClick={() => void save([])}>
                  {t('snaptap.clear')}
                </Button>
              )}
            </HStack>
          }
        >
          <HStack gap="2.5" minH="6" color={pending !== null ? 'brand.fg' : 'ink.muted'} fontSize="sm">
            <Box flexShrink="0">
              <LuMousePointerClick />
            </Box>
            <Text flex="1" minW="0" truncate>
              {pending !== null ? <Trans i18nKey="snaptap.pending" values={{ key: keyLabel(pending) }} components={{ b: <b /> }} /> : full ? t('snaptap.full') : t('snaptap.hint')}
            </Text>
            {pending !== null && (
              <Button size="xs" variant="ghost" onClick={() => setPending(null)}>
                {t('snaptap.cancel')}
              </Button>
            )}
          </HStack>
          <Grid templateColumns="repeat(4, minmax(0, 1fr))" gap="2" opacity={enabled ? 1 : 0.5} title={enabled ? undefined : t('snaptap.offHint')}>
            {slots.map((i) => {
              const pair = socd[i]
              if (pair) return <PairSlot key={`${pair[0]}-${pair[1]}`} a={pair[0]} b={pair[1]} index={i} onRemove={() => void save(socd.filter((_, j) => j !== i))} />
              return <EmptySlot key={`empty-${i}`} from={pending} to={target} next={i === socd.length} />
            })}
          </Grid>
        </Section>
        <Section title={t('snaptap.quickTitle')}>
          <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="1.5">
            {PRESETS.map((pr) => {
              const a = keyIndex(pr.pair[0])
              const b = keyIndex(pr.pair[1])
              if (a === undefined || b === undefined) return null
              return (
                <Button key={pr.id} size="sm" variant="outline" disabled={used.has(a) || used.has(b) || full} onClick={() => addPair(a, b)}>
                  <LuPlus /> {pr.id}
                </Button>
              )
            })}
          </Grid>
          <Hint>{enabled ? t('snaptap.description') : t('snaptap.offHint')}</Hint>
        </Section>
        <GameModeSection />
      </Panel>
    </>
  )
}
