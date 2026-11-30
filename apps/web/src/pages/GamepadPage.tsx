import { useMemo } from 'react'
import { Alert, Box, Button, Grid, HStack, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCircleDot, LuGamepad2, LuKeyboard, LuLock, LuRotateCw } from 'react-icons/lu'
import { KEY_LAYOUT, describeKeycode, gamepadLayout, isGamepadCode, type GamepadLayout, type GamepadSettings } from '@open-air75he/protocol'
import { keyName, resolveKey } from '../app/keys'
import { layerColor, layerNameKey } from '../app/layers'
import { navigate } from '../app/routes'
import { KeyboardStage } from '../app/stage'
import { GamepadIcon } from '../components/common/GamepadIcon'
import { Hint, Panel, Section } from '../components/common/Panel'
import { ToggleCard } from '../components/common/ToggleCard'
import type { KeyVisual } from '../components/keyboard/KeyboardView'
import type { LiveKeys } from '../components/keyboard/LiveKeyLayers'
import { toaster } from '../components/ui/toaster-store'
import { useLocale } from '../i18n'
import { useKeyboard, useKeyboardSelect } from '../state/keyboardContext'
import { useDepthFeed } from '../state/live'
import { useLayerState } from '../state/liveLayerContext'

const PAD_COLOR = '#3e8ed0'
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

interface Binding {
  layer: number
  key: number
  code: number
}

/** HID or XInput: two cards, one selected. */
function InterfaceChoice({ value, disabled, onChange }: { value: boolean; disabled: boolean; onChange: (xinput: boolean) => void }) {
  const { t } = useTranslation()
  const options: { xinput: boolean; id: 'hid' | 'xinput' }[] = [
    { xinput: false, id: 'hid' },
    { xinput: true, id: 'xinput' },
  ]
  return (
    <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="2" role="radiogroup" aria-label={t('gamepad.interface')}>
      {options.map((o) => {
        const on = o.xinput === value
        return (
          <chakra.button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.xinput)}
            textAlign="left"
            p="2.5"
            rounded="md"
            borderWidth="1px"
            borderColor={on ? 'brand.solid' : 'line.subtle'}
            bg={on ? 'brand.subtle' : 'transparent'}
            cursor="pointer"
            _hover={{ borderColor: on ? 'brand.solid' : 'keycap.hover' }}
            _disabled={{ opacity: 0.5, cursor: 'not-allowed' }}
            _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '1px' }}
          >
            <Text fontSize="sm" fontWeight="600" color={on ? 'brand.fg' : 'ink.strong'}>
              {t(`gamepad.${o.id}`)}
            </Text>
            <Text fontSize="xs" color="ink.faint" lineHeight="1.35" mt="0.5">
              {t(`gamepad.${o.id}Hint`)}
            </Text>
          </chakra.button>
        )
      })}
    </Grid>
  )
}

function ApplyNotice({ wanted, current }: { wanted: GamepadLayout; current: GamepadLayout }) {
  const { t } = useTranslation()
  const { info, restartKeyboard } = useKeyboard()
  if (info?.safeMode) {
    return (
      <Alert.Root status="warning" size="sm" rounded="md">
        <Alert.Indicator />
        <Alert.Description fontSize="xs">{t('gamepad.safeMode')}</Alert.Description>
      </Alert.Root>
    )
  }
  if (wanted === current) return null
  const restart = () => restartKeyboard().catch((e: unknown) => toaster.create({ type: 'error', title: t('gamepad.restartError'), description: errorText(e) }))
  return (
    <Alert.Root status="info" size="sm" rounded="md" alignItems="center">
      <Alert.Indicator />
      <Alert.Description fontSize="xs" flex="1">
        {t('gamepad.restartNeeded')}
      </Alert.Description>
      <Button size="xs" colorPalette="brand" onClick={() => void restart()}>
        <LuRotateCw /> {t('gamepad.restart')}
      </Button>
    </Alert.Root>
  )
}

/** Gamepad keys on the active layers, drawn with their live depth (sticks and triggers are analog). */
function useGamepadStage(enabled: boolean) {
  const locale = useLocale()
  const { info, keymaps } = useKeyboard()
  const live = useLayerState()
  const binds = useMemo(
    () =>
      KEY_LAYOUT.map((k) => {
        const { code } = resolveKey(keymaps, live.mask, k.index)
        return isGamepadCode(code) ? code : null
      }),
    [keymaps, live.mask],
  )
  const feed = useDepthFeed(info?.keys ?? KEY_LAYOUT.length, enabled && binds.some((c) => c !== null))
  const visuals = useMemo<KeyVisual[]>(
    () => binds.map((code) => (code === null ? { state: 'dim' } : { legend: describeKeycode(code).label[locale], padInput: code - 0x2600, tint: PAD_COLOR, state: 'idle' })),
    [binds, locale],
  )
  const liveKeys = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: (i) => {
        const depth = binds[i] === null ? 0 : (feed.get()[i] ?? 0)
        return depth > 0 ? { fill: depth, fillColor: PAD_COLOR, sublegend: `${Math.round(depth * 100)}%`, sublegendColor: PAD_COLOR } : null
      },
    }),
    [feed, binds],
  )
  return { visuals, live: liveKeys }
}

/** Every gamepad key of the mode, by layer. */
function BoundKeys() {
  const { t } = useTranslation()
  const locale = useLocale()
  const keymaps = useKeyboardSelect((k) => k.keymaps)
  const bindings = useMemo<Binding[]>(
    () => keymaps.flatMap((codes, layer) => codes.flatMap((code, key) => (isGamepadCode(code) ? [{ layer, key, code }] : []))),
    [keymaps],
  )
  return (
    <Section
      title={t('gamepad.bound')}
      aside={
        <Text fontSize="xs" fontFamily="mono" color="ink.faint">
          {bindings.length}
        </Text>
      }
      minH="0"
    >
      {bindings.length === 0 ? (
        <Hint>{t('gamepad.noneBound')}</Hint>
      ) : (
        <Stack gap="0.5" flex="1" minH="0" overflowY="auto" mx="-2">
          {bindings.map((b) => {
            const pos = KEY_LAYOUT[b.key]
            return (
              <HStack key={`${b.layer}-${b.key}`} gap="2.5" px="2" py="1" rounded="md">
                <Box w="2px" h="6" rounded="full" flexShrink={0} style={{ background: layerColor(b.layer) }} />
                <Box color={PAD_COLOR}>
                  <GamepadIcon input={b.code - 0x2600} size="22px" />
                </Box>
                <Stack gap="0" minW="0">
                  <Text fontSize="sm" color="ink.text" truncate>
                    {describeKeycode(b.code).name[locale]}
                  </Text>
                  <Text fontSize="xs" color="ink.muted" truncate>
                    {t('keymap.onLayer', { key: pos ? keyName(pos.name, locale) : b.key, layer: t(layerNameKey(b.layer)) })}
                  </Text>
                </Stack>
              </HStack>
            )
          })}
        </Stack>
      )}
      <Button size="xs" variant="outline" alignSelf="flex-start" flexShrink={0} onClick={() => navigate('keymap', { category: 'gamepad' })}>
        {t('gamepad.assign')}
      </Button>
    </Section>
  )
}

/** On / off from the keyboard's own key, shown while the interface is up. */
function LiveStatus() {
  const { t } = useTranslation()
  const on = useLayerState().gamepadOn
  return (
    <HStack gap="1.5" fontSize="xs" color={on ? 'brand.fg' : 'ink.faint'}>
      <Box boxSize="1.5" rounded="full" bg={on ? 'brand.solid' : 'ink.faint'} />
      {on ? t('gamepad.onNow') : t('gamepad.offNow')}
    </HStack>
  )
}

export default function GamepadPage() {
  const { t } = useTranslation()
  const { gamepad, setGamepad } = useKeyboard()
  const settings = gamepad?.settings
  const enabled = settings?.enabled ?? false
  const stage = useGamepadStage(enabled)

  if (!settings || !gamepad) return null
  const update = (patch: Partial<GamepadSettings>) =>
    void setGamepad({ ...settings, ...patch }).catch((e: unknown) => toaster.create({ type: 'error', title: t('gamepad.error'), description: errorText(e) }))
  const on = (key: 'withKeyboard' | 'exclusive' | 'circular') => (settings[key] ? `gamepad.${key}On` : `gamepad.${key}Off`)

  return (
    <>
      <KeyboardStage ariaLabel={t('gamepad.keyboardAria')} visuals={stage.visuals} live={stage.live} />
      <Panel columns="minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 1fr)" flex="1" minH="0">
        <Section title={t('gamepad.title')} aside={enabled && gamepad.usbLayout !== 'none' ? <LiveStatus /> : undefined} overflowY="auto">
          <ToggleCard
            icon={<LuGamepad2 />}
            title={t('gamepad.enable')}
            status={enabled ? t('gamepad.enabledText') : t('gamepad.disabledText')}
            checked={enabled}
            onChange={(v) => update({ enabled: v })}
          />
          <InterfaceChoice value={settings.xinput} disabled={!enabled} onChange={(xinput) => update({ xinput })} />
          <ApplyNotice wanted={gamepadLayout(settings)} current={gamepad.usbLayout} />
        </Section>
        <Section title={t('gamepad.behaviour')} overflowY="auto">
          <ToggleCard icon={<LuKeyboard />} title={t('gamepad.withKeyboard')} status={t(on('withKeyboard'))} checked={settings.withKeyboard} disabled={!enabled} onChange={(v) => update({ withKeyboard: v })} />
          <ToggleCard icon={<LuLock />} title={t('gamepad.exclusive')} status={t(on('exclusive'))} checked={settings.exclusive} disabled={!enabled} onChange={(v) => update({ exclusive: v })} />
          <ToggleCard icon={<LuCircleDot />} title={t('gamepad.circular')} status={t(on('circular'))} checked={settings.circular} disabled={!enabled} onChange={(v) => update({ circular: v })} />
          <Hint>{t('gamepad.toggleHint')}</Hint>
        </Section>
        <BoundKeys />
      </Panel>
    </>
  )
}
