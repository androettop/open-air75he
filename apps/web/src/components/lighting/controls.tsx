import type { ReactNode } from 'react'
import { HStack, Slider, Text, chakra } from '@chakra-ui/react'
import type { IconType } from 'react-icons'
import { useTranslation } from 'react-i18next'
import { hsvCss } from '../../app/keys'

const RAINBOW = 'conic-gradient(from 90deg, #ff3b3b, #ffb13b, #f5ff3b, #3bff6b, #3bd8ff, #6b3bff, #ff3bd8, #ff3b3b)'

const SWATCHES = [
  { id: 'red', h: 0, s: 255 },
  { id: 'amber', h: 18, s: 255 },
  { id: 'yellow', h: 36, s: 255 },
  { id: 'green', h: 85, s: 255 },
  { id: 'teal', h: 120, s: 255 },
  { id: 'blue', h: 160, s: 255 },
  { id: 'purple', h: 192, s: 255 },
  { id: 'pink', h: 230, s: 220 },
  { id: 'white', h: 0, s: 0 },
] as const

/** Black as a quick colour. */
const BLACK = { id: 'black', h: 0, s: 255, v: 0 } as const

interface EffectTileProps {
  icon: IconType
  label: string
  hint: string
  active: boolean
  onPick: () => void
  /** `tile`: icon over the label (grid); `row`: icon beside it (list). */
  layout?: 'tile' | 'row'
}

const LAYOUTS = {
  tile: {
    button: { flexDirection: 'column', justifyContent: 'center', gap: '1', h: { base: '52px', '2xl': '68px' }, px: '1' },
    icon: { base: 'lg', '2xl': 'xl' },
    label: { fontSize: { base: '11px', '2xl': 'xs' }, textAlign: 'center', lineClamp: 2 },
  },
  row: {
    button: { flexDirection: 'row', justifyContent: 'flex-start', gap: '2.5', h: '7', px: '2.5' },
    icon: 'md',
    label: { fontSize: 'sm', textAlign: 'start', lineClamp: 1 },
  },
} as const

const STATES = {
  on: { borderColor: 'brand.solid', bg: 'brand.subtle', color: 'brand.fg', _hover: { borderColor: 'brand.solid', bg: 'brand.subtle' } },
  off: { borderColor: 'line.subtle', bg: 'transparent', color: 'ink.text', _hover: { borderColor: 'line.strong', bg: 'surface.hover' } },
} as const

/** One effect: icon and short label; the tooltip (from a `useTooltipScope` container) adds what it does. */
export function EffectTile({ icon: Icon, label, hint, active, onPick, layout = 'tile' }: EffectTileProps) {
  const l = LAYOUTS[layout]
  return (
    <chakra.button
      type="button"
      data-tip={hint}
      data-tip-title={label}
      onClick={onPick}
      aria-pressed={active}
      display="flex"
      alignItems="center"
      rounded="md"
      borderWidth="1px"
      cursor="pointer"
      transition="border-color 0.12s, background 0.12s"
      _focusVisible={{ outline: '2px solid', outlineColor: 'brand.focusRing', outlineOffset: '1px' }}
      {...l.button}
      {...STATES[active ? 'on' : 'off']}
    >
      <chakra.span fontSize={l.icon} color={active ? 'brand.fg' : 'ink.muted'} flexShrink="0">
        <Icon />
      </chakra.span>
      <chakra.span fontWeight={active ? '600' : '500'} lineHeight="1.15" css={{ textWrap: 'balance' }} {...l.label}>
        {label}
      </chakra.span>
    </chakra.button>
  )
}

interface PercentSliderProps {
  icon: ReactNode
  label: string
  value: number
  onChange: (v: number) => void
  /** Element at the right of the label row (replaces the percentage, which then goes after the track). */
  aside?: ReactNode
}

/** Compact 0..255 slider shown as a percentage. */
export function PercentSlider({ icon, label, value, onChange, aside }: PercentSliderProps) {
  const pct = (
    <Text fontFamily="mono" fontSize="xs" color="ink.muted" minW="9" textAlign="end">
      {Math.round((value / 255) * 100)}%
    </Text>
  )
  return (
    <Slider.Root size="sm" value={[value]} min={0} max={255} colorPalette="brand" onValueChange={(e) => onChange(e.value[0])} gap="1.5">
      <HStack justify="space-between" gap="2" rowGap="1.5" minH="6" wrap="wrap">
        <Slider.Label display="flex" alignItems="center" gap="2" color="ink.text" fontWeight="normal" fontSize="sm">
          {icon} {label}
        </Slider.Label>
        {aside ?? pct}
      </HStack>
      <HStack gap="2">
        <Slider.Control flex="1">
          <Slider.Track>
            <Slider.Range />
          </Slider.Track>
          <Slider.Thumbs />
        </Slider.Control>
        {aside && pct}
      </HStack>
    </Slider.Root>
  )
}

interface SwatchRowProps {
  hue: number
  saturation: number
  rainbow: boolean
  /** HSV value (255 = full colour). */
  value: number
  /** Undefined hides the multicolour swatch. */
  onRainbow?: () => void
  onPick: (hue: number, saturation: number, value: number) => void
}

/** Multicolour plus a few quick colours. */
export function SwatchRow({ hue, saturation, value, rainbow, onRainbow, onPick }: SwatchRowProps) {
  const { t } = useTranslation()
  const swatch = (key: string, label: string, active: boolean, background: string, onClick: () => void) => (
    <chakra.button
      key={key}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      boxSize="5"
      flexShrink="0"
      rounded="full"
      cursor="pointer"
      borderWidth="2px"
      borderColor={active ? 'ink.strong' : 'line.subtle'}
      outline={active ? '2px solid' : 'none'}
      outlineColor="surface.raised"
      outlineOffset="-4px"
      _focusVisible={{ outline: '2px solid', outlineColor: 'brand.focusRing', outlineOffset: '1px' }}
      style={{ background }}
    />
  )
  return (
    <HStack gap="1.5" wrap="wrap" rowGap="1">
      {onRainbow && swatch('rainbow', t('lighting.rainbow'), rainbow, RAINBOW, onRainbow)}
      {SWATCHES.map((sw) =>
        swatch(
          sw.id,
          t(`lighting.swatches.${sw.id}`),
          !rainbow && value === 255 && saturation === sw.s && (sw.s === 0 || hue === sw.h),
          hsvCss(sw.h, sw.s, 255),
          () => onPick(sw.h, sw.s, 255),
        ),
      )}
      {swatch(BLACK.id, t('lighting.swatches.black'), !rainbow && value === 0, hsvCss(BLACK.h, BLACK.s, BLACK.v), () => onPick(BLACK.h, BLACK.s, BLACK.v))}
    </HStack>
  )
}
