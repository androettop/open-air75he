import { useState } from 'react'
import { Box, Button, Grid, HStack, IconButton, Link, SegmentGroup, Stack, Switch, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { LuArrowLeftRight, LuLink, LuMousePointerClick, LuPaintBucket, LuPlug, LuSun, LuTimer, LuUnlink } from 'react-icons/lu'
import { KEY_EFFECTS, KEY_MODE_CUSTOM, KEY_MODE_DIRECT, SIDE_EFFECTS, type ColorMode, type KeyLighting, type Lighting, type SideLighting } from '@open-air75he/protocol'
import { hsvCss, hsvToRgb } from '../app/keys'
import { KeyboardStage } from '../app/stage'
import type { KeyGesture } from '../components/keyboard/KeyboardView'
import { KeyCapture } from '../components/common/KeyCapture'
import { Hint, Panel, Section } from '../components/common/Panel'
import { EffectTile, PercentSlider, SwatchRow } from '../components/lighting/controls'
import { KEY_EFFECT_ICONS, KEY_EFFECT_ORDER, SIDE_EFFECT_ICONS } from '../components/lighting/effectIcons'
import { HueSatArea } from '../components/lighting/HueSatArea'
import { Tooltip } from '../components/ui/tooltip'
import { useTooltipScope } from '../components/ui/tooltip-scope'
import { toaster } from '../components/ui/toaster-store'
import { useKeyboard } from '../state/keyboardContext'
import { useLedFeed } from '../state/live'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

type ApplyLighting = (next: Lighting, group?: string) => void

interface Paint {
  hue: number
  saturation: number
  value: number
}

const keyEffect = (mode: number) => KEY_EFFECTS.find((e) => e.mode === mode)
const sideEffect = (mode: number) => SIDE_EFFECTS.find((e) => e.mode === mode)

/** Keys and bars show the same colour (white ignores the hue). */
const sameColor = ({ key, side }: Lighting) =>
  key.rainbow === side.rainbow && key.saturation === side.saturation && key.value === side.value && (key.saturation === 0 || key.hue === side.hue)

interface KeyOptionsProps {
  light: KeyLighting
  apply: (k: Partial<KeyLighting>) => void
  /** Brush colour (CSS) of the per-key mode. */
  brush: string
  onPaintAll: () => void
}

function KeyOptions({ light: k, apply, brush, onPaintAll }: KeyOptionsProps) {
  const { t } = useTranslation()
  if (k.mode === KEY_MODE_DIRECT) {
    return (
      <Stack gap="2">
        <HStack gap="2" fontWeight="600" fontSize="sm" color="ink.strong">
          <LuPlug /> OpenRGB
        </HStack>
        <Hint>
          {t('lighting.openrgbBefore')}{' '}
          <Link href="https://openrgb.org" target="_blank" rel="noreferrer" color="brand.fg">
            OpenRGB
          </Link>
          {t('lighting.openrgbAfter')}
        </Hint>
      </Stack>
    )
  }
  const effect = keyEffect(k.mode)
  if (!effect) return null
  const Icon = KEY_EFFECT_ICONS[effect.id]
  return (
    <Stack gap="3">
      <Stack gap="1">
        <HStack gap="2" fontWeight="600" fontSize="sm" color="ink.strong">
          <Icon /> {t(`lighting.keyEffects.${effect.id}`)}
        </HStack>
        {k.mode !== KEY_MODE_CUSTOM && <Hint>{t(`lighting.keyEffectHints.${effect.id}`)}</Hint>}
      </Stack>
      {k.mode === KEY_MODE_CUSTOM && (
        // Paint workflow: the brush (set in the colour column), how to paint, and paint all.
        <Stack gap="2.5">
          <HStack gap="2" fontSize="sm" color="ink.text">
            <Box boxSize="5" rounded="full" borderWidth="2px" borderColor="line.strong" flexShrink="0" style={{ background: brush }} aria-hidden />
            {t('lighting.targetBrush')}
          </HStack>
          <HStack gap="2" align="flex-start" fontSize="xs" color="brand.fg" lineHeight="1.45">
            <Box pt="0.5" flexShrink="0">
              <LuMousePointerClick />
            </Box>
            <Text>{t('lighting.paintHint')}</Text>
          </HStack>
          <Button size="xs" variant="outline" alignSelf="flex-start" onClick={onPaintAll}>
            <LuPaintBucket /> {t('lighting.paintAll')}
          </Button>
        </Stack>
      )}
      {effect.speed && <PercentSlider icon={<LuTimer />} label={t('lighting.speed')} value={k.speed} onChange={(speed) => apply({ speed })} />}
      {effect.direction && (
        <Switch.Root size="sm" checked={k.reverse} onCheckedChange={(e) => apply({ reverse: e.checked })} colorPalette="brand" justifyContent="space-between" w="full">
          <Switch.HiddenInput />
          <Switch.Label display="flex" alignItems="center" gap="2" fontWeight="normal">
            <LuArrowLeftRight /> {t('lighting.reverse')}
          </Switch.Label>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Root>
      )}
    </Stack>
  )
}

/** Key effect grid plus the settings of the selected one. */
function KeysSection({ light, apply, brush, onPaintAll }: KeyOptionsProps) {
  const { t } = useTranslation()
  const tips = useTooltipScope({ openDelay: 350 })
  return (
    <Section title={t('lighting.keysTitle')} aside={<KeyCapture />} minH="0">
      <HStack align="stretch" gap="4" flex="1" minH="0">
        <Grid role="group" aria-label={t('lighting.effectsAria')} flex="1" minW="0" alignContent="start" gap="1.5" templateColumns={{ base: 'repeat(auto-fill, minmax(80px, 1fr))', '2xl': 'repeat(auto-fill, minmax(90px, 1fr))' }} minH="0" overflowY="auto" p="0.5" m="-0.5" {...tips.props}>
          {KEY_EFFECT_ORDER.map((id) => {
            const fx = KEY_EFFECTS.find((e) => e.id === id)
            if (!fx) return null
            return (
              <EffectTile
                key={id}
                icon={KEY_EFFECT_ICONS[id]}
                label={t(`lighting.keyEffects.${id}`)}
                hint={t(`lighting.keyEffectHints.${id}`)}
                active={fx.mode === light.mode}
                onPick={() => apply({ mode: fx.mode })}
              />
            )
          })}
        </Grid>
        {tips.tooltip}
        <Box w={{ base: '140px', '2xl': '220px' }} flexShrink="0" overflowY="auto">
          <KeyOptions light={light} apply={apply} brush={brush} onPaintAll={onPaintAll} />
        </Box>
      </HStack>
    </Section>
  )
}

/** Side bar effect and speed (its colour is in the colour column). */
function SideSection({ side, apply }: { side: SideLighting; apply: (s: Partial<SideLighting>) => void }) {
  const { t } = useTranslation()
  const effect = sideEffect(side.mode)
  const tips = useTooltipScope({ openDelay: 350 })
  return (
    <Section title={t('lighting.sideTitle')} minH="0">
      <Stack role="group" aria-label={t('lighting.sideEffectsAria')} gap="1" {...tips.props}>
        {SIDE_EFFECTS.map((e) => (
          <EffectTile
            key={e.id}
            layout="row"
            icon={SIDE_EFFECT_ICONS[e.id]}
            label={t(`lighting.sideEffects.${e.id}`)}
            hint={t(`lighting.sideEffectHints.${e.id}`)}
            active={e.mode === side.mode}
            onPick={() => apply({ mode: e.mode })}
          />
        ))}
      </Stack>
      {tips.tooltip}
      {effect?.speed && <PercentSlider icon={<LuTimer />} label={t('lighting.speed')} value={side.speed} onChange={(speed) => apply({ speed })} />}
    </Section>
  )
}

/** Global brightness, with the colour mode (precise / bright) beside its label. */
function BrightnessControl() {
  const { t } = useTranslation()
  const { mode, colorMode, setOptions, setColorMode } = useKeyboard()
  if (!mode) return null
  const brightness = (b: number) =>
    void setOptions({ gameMode: mode.gameMode, brightness: b }).catch((e: unknown) => toaster.create({ type: 'error', title: t('lighting.brightnessError'), description: errorText(e) }))
  const changeMode = (m: ColorMode) => void setColorMode(m).catch((e: unknown) => toaster.create({ type: 'error', title: t('lighting.error'), description: errorText(e) }))
  const modes = colorMode && (
    <Tooltip openDelay={350} content={<Box maxW="64">{t(`lighting.colorModes.${colorMode}Hint`)}</Box>}>
      <SegmentGroup.Root size="xs" value={colorMode} onValueChange={(e) => e.value && changeMode(e.value as ColorMode)} aria-label={t('lighting.colorModes.label')}>
        <SegmentGroup.Indicator />
        <SegmentGroup.Items
          items={[
            { value: 'precise', label: t('lighting.colorModes.preciseShort') },
            { value: 'bright', label: t('lighting.colorModes.brightShort') },
          ]}
        />
      </SegmentGroup.Root>
    </Tooltip>
  )
  return <PercentSlider icon={<LuSun />} label={t('lighting.brightness')} value={mode.brightness} onChange={brightness} aside={modes || undefined} />
}

type Target = 'keys' | 'side'

type ColorFields = Partial<Pick<KeyLighting, 'hue' | 'saturation' | 'value' | 'rainbow'>>

/** `l` with `color` applied to the keys and/or the bars. */
const withColor = (l: Lighting, scope: Record<Target, boolean>, { value, ...color }: ColorFields): Lighting => ({
  key: scope.keys ? { ...l.key, ...color, ...(value === undefined ? null : { value }) } : l.key,
  side: scope.side ? { ...l.side, ...color, ...(value === undefined ? null : { value }) } : l.side,
})

/** Text over the picker when its colour isn't shown: multicolour, or effects with their own colours. */
function colorCaption(t: TFunction, { key, side }: Lighting, o: { split: boolean; editing: Target; brush: boolean; rainbow: boolean }): string | undefined {
  const keyFx = keyEffect(key.mode)
  const sideFx = sideEffect(side.mode)
  const keyUses = o.brush || !!keyFx?.color
  const sideUses = !!sideFx?.color
  if (o.editing === 'side' && !sideUses) return t('lighting.ownColors', { effect: t(`lighting.sideEffects.${sideFx?.id ?? 'off'}`) })
  if (o.editing === 'keys' && o.split && !keyUses) return t('lighting.ownColors', { effect: keyFx ? t(`lighting.keyEffects.${keyFx.id}`) : 'OpenRGB' })
  if (!o.split && !keyUses && !sideUses) return t('lighting.ownColorsBoth')
  return o.rainbow ? t('lighting.rainbow') : undefined
}

interface ColorSectionProps {
  lighting: Lighting
  apply: ApplyLighting
  paint: Paint
  setPaint: (p: Paint) => void
}

interface ColorTargetsProps {
  split: boolean
  brush: boolean
  editing: Target
  onTarget: (t: Target) => void
  linked: boolean
  onToggleLink: () => void
}

/** Which colour the picker edits (when not linked) and the link toggle. */
function ColorTargets({ split, brush, editing, onTarget, linked, onToggleLink }: ColorTargetsProps) {
  const { t } = useTranslation()
  return (
    <HStack gap="1.5">
      {split && (
        <SegmentGroup.Root size="xs" value={editing} onValueChange={(e) => e.value && onTarget(e.value as Target)} aria-label={t('lighting.colorTarget')}>
          <SegmentGroup.Indicator />
          <SegmentGroup.Items
            items={[
              { value: 'keys', label: t(brush ? 'lighting.targetBrush' : 'lighting.targetKeys') },
              { value: 'side', label: t('lighting.targetSide') },
            ]}
          />
        </SegmentGroup.Root>
      )}
      {!brush && (
        <Tooltip openDelay={300} content={t(linked ? 'lighting.linkedHint' : 'lighting.unlinkedHint')}>
          <IconButton
            size="xs"
            variant={linked ? 'subtle' : 'ghost'}
            colorPalette={linked ? 'brand' : undefined}
            color={linked ? 'brand.fg' : 'ink.muted'}
            aria-pressed={linked}
            aria-label={t('lighting.link')}
            onClick={onToggleLink}
          >
            {linked ? <LuLink /> : <LuUnlink />}
          </IconButton>
        </Tooltip>
      )}
    </HStack>
  )
}

/**
 * One 2D picker for keys and bars. Linked (the default when both show the same colour), every edit
 * goes to both in one step; unlinked, a segment picks which one is edited. In Custom mode the keys
 * colour is the brush.
 */
function ColorSection({ lighting, apply, paint, setPaint }: ColorSectionProps) {
  const { t } = useTranslation()
  const [linked, setLinked] = useState(() => sameColor(lighting))
  const [target, setTarget] = useState<Target>('keys')
  const { key, side } = lighting
  const brush = key.mode === KEY_MODE_CUSTOM
  const split = brush || !linked
  const editing: Target = split ? target : 'keys'
  const scope = { keys: !split || editing === 'keys', side: !split || editing === 'side' }
  const paintsBrush = editing === 'keys' && brush

  // What the picker shows and edits.
  const shown = editing === 'side' ? side : paintsBrush ? { ...paint, rainbow: false } : key
  const setColor = (hue: number, saturation: number, value: number, group?: string) =>
    paintsBrush ? setPaint({ hue, saturation, value }) : apply(withColor(lighting, scope, { hue, saturation, value, rainbow: false }), group)
  const setRainbow = () => apply(withColor(lighting, scope, { rainbow: true }))
  const toggleLink = () => {
    // Linking copies the colour being edited to the other one.
    if (!linked && !sameColor(lighting)) {
      const { hue, saturation, value, rainbow } = editing === 'side' ? side : key
      apply(withColor(lighting, { keys: true, side: true }, { hue, saturation, value, rainbow }))
    }
    setLinked(!linked)
  }
  const caption = colorCaption(t, lighting, { split, editing, brush, rainbow: shown.rainbow })

  const huePct = Math.round((shown.hue / 255) * 360)
  const satPct = Math.round((shown.saturation / 255) * 100)

  return (
    <Section
      title={t('lighting.color')}
      minH="0"
      aside={<ColorTargets split={split} brush={brush} editing={editing} onTarget={setTarget} linked={linked} onToggleLink={toggleLink} />}
    >
      <HueSatArea
        hue={shown.hue}
        saturation={shown.saturation}
        value={shown.value}
        onChange={setColor}
        label={t('lighting.colorArea')}
        valueText={t('lighting.colorAreaValue', { hue: huePct, sat: satPct })}
        caption={caption}
      />
      <SwatchRow
        hue={shown.hue}
        saturation={shown.saturation}
        value={shown.value}
        rainbow={shown.rainbow}
        onRainbow={paintsBrush ? undefined : setRainbow}
        onPick={(h, s, v) => setColor(h, s, v)}
      />
      <BrightnessControl />
    </Section>
  )
}

export default function LightingPage() {
  const { t } = useTranslation()
  const { info, mode, lighting, setLighting, setCustomColors } = useKeyboard()
  const leds = useLedFeed(info?.leds ?? 96)
  const [paint, setPaint] = useState<Paint>({ hue: 0, saturation: 0, value: 255 })
  if (!lighting) return null

  const apply: ApplyLighting = (next, group) =>
    void setLighting(next, { group }).catch((e: unknown) => toaster.create({ type: 'error', title: t('lighting.error'), description: errorText(e) }))
  const paintColor = hsvToRgb(paint.hue, paint.saturation, paint.value)
  const paintKeys = (indices: number[], group?: string) =>
    void setCustomColors(new Map(indices.map((i) => [i, paintColor] as const)), { group }).catch((e: unknown) =>
      toaster.create({ type: 'error', title: t('lighting.error'), description: errorText(e) }),
    )
  // Paints while dragging; a whole stroke is one undo step.
  const onKeyGesture = (g: KeyGesture) => {
    if (g.phase !== 'end') paintKeys([g.index], `paint:${g.stroke}`)
  }
  const painting = lighting.key.mode === KEY_MODE_CUSTOM

  return (
    <>
      <KeyboardStage ariaLabel={t('lighting.keyboardAria')} leds={leds} onKeyGesture={painting ? onKeyGesture : undefined} drag />
      <Panel columns="minmax(0, 7.8fr) minmax(0, 3fr) minmax(0, 2.2fr)" h={{ lg: 'calc({sizes.layout.content} - {spacing.8})' }}>
        <KeysSection
          light={lighting.key}
          apply={(k) => apply({ ...lighting, key: { ...lighting.key, ...k } })}
          brush={hsvCss(paint.hue, paint.saturation, paint.value)}
          onPaintAll={() => paintKeys(Array.from({ length: info?.keys ?? 84 }, (_, i) => i))}
        />
        {/* Re-evaluates the link when the switch selects another mode. */}
        <ColorSection key={mode?.index ?? 0} lighting={lighting} apply={apply} paint={paint} setPaint={setPaint} />
        <SideSection side={lighting.side} apply={(s) => apply({ ...lighting, side: { ...lighting.side, ...s } })} />
      </Panel>
    </>
  )
}
