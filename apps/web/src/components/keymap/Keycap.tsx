import type { CSSProperties, ReactNode } from 'react'
import { Box, chakra } from '@chakra-ui/react'

export interface KeycapProps {
  legend: string
  /** Small text at the bottom right (side of a modifier, target layer). */
  sublegend?: string
  /** Side in px (keycaps are square). */
  size: number
  /** Outline and legend color (a layer's). */
  tint?: string
  /** Small color sample at the bottom left (lighting presets). */
  swatch?: string
  /** Drawn centered instead of the legend (e.g. a gamepad button). */
  icon?: ReactNode
  /** The key's current assignment. */
  active?: boolean
  dim?: boolean
  /** Nothing assigned to it yet (dashed outline), e.g. an empty macro slot. */
  empty?: boolean
  disabled?: boolean
  /** Full description: the accessible name and, inside a `useTooltipScope` container, the tooltip. */
  description?: string
  onClick?: () => void
}

const CJK = /[　-鿿]/

/** Font size by legend length, so longer legends ("Effect", "スペース") still fit the cap. */
function legendSize(legend: string, size: number) {
  const len = [...legend].length * (CJK.test(legend) ? 1.7 : 1)
  const ratio = len <= 2 ? 0.3 : len <= 4 ? 0.24 : len <= 6 ? 0.2 : 0.17
  return Math.round(size * ratio)
}

type FaceProps = Pick<KeycapProps, 'legend' | 'sublegend' | 'size' | 'tint' | 'swatch' | 'icon'>

/** What's drawn inside the skirt: the top surface (set back like a real cap), legends and swatch. */
function CapFace({ legend, sublegend, size, tint, swatch, icon }: FaceProps) {
  const inset = Math.max(2, Math.round(size * 0.06))
  const pad = inset + 4
  return (
    <>
      <Box
        aria-hidden
        position="absolute"
        borderWidth="1px"
        borderColor="currentColor"
        rounded="4px"
        opacity={0.22}
        pointerEvents="none"
        style={{ left: inset, right: inset, top: Math.max(1, inset / 2), bottom: inset * 2 }}
      />
      {icon ? (
        <Box position="absolute" display="grid" placeItems="center" style={{ left: inset, right: inset, top: Math.max(1, inset / 2), bottom: inset * 2, fontSize: Math.round(size * 0.27) }}>
          {icon}
        </Box>
      ) : (
      <chakra.span
        position="absolute"
        fontWeight="500"
        lineHeight="1.1"
        whiteSpace="nowrap"
        overflow="hidden"
        textOverflow="ellipsis"
        style={{ left: pad, top: inset + 2, maxWidth: size - 2 * inset - 6, fontSize: legendSize(legend, size) }}
      >
        {legend}
      </chakra.span>
      )}
      {sublegend && (
        <chakra.span
          position="absolute"
          fontFamily="mono"
          lineHeight="1"
          color={tint ? undefined : 'ink.muted'}
          style={{ right: pad, bottom: inset * 2 + 3, fontSize: Math.max(9, Math.round(size * 0.17)) }}
        >
          {sublegend}
        </chakra.span>
      )}
      {swatch && (
        <Box
          aria-hidden
          position="absolute"
          boxSize="2"
          rounded="full"
          borderWidth="1px"
          borderColor="line.strong"
          style={{ left: pad, bottom: inset * 2 + 4, background: swatch }}
        />
      )}
    </>
  )
}

function skirt(active: boolean, dim: boolean, empty: boolean) {
  return {
    position: 'relative',
    flexShrink: 0,
    rounded: '6px',
    borderWidth: active ? '2px' : '1px',
    borderStyle: empty && !active ? 'dashed' : 'solid',
    borderColor: active ? 'brand.solid' : 'keycap.border',
    color: active ? 'brand.fg' : dim || empty ? 'ink.faint' : 'keycap.legend',
    bg: active ? 'brand.subtle' : 'transparent',
  } as const
}

/**
 * A keycap seen from above, in the same outline style as the keyboard drawing: the skirt and the
 * smaller top surface, legend at the top left. Clickable when `onClick` is set.
 */
export function Keycap({ size, tint, active = false, dim = false, empty = false, disabled, description, onClick, ...face }: KeycapProps) {
  const style: CSSProperties = { width: size, height: size, ...(tint && !active ? { borderColor: tint, color: tint } : null) }
  const inner = <CapFace size={size} tint={tint} {...face} />

  if (!onClick) {
    return (
      <Box {...skirt(active, dim, empty)} style={style} aria-label={description} role={description ? 'img' : undefined}>
        {inner}
      </Box>
    )
  }
  return (
    <chakra.button
      type="button"
      data-tip={description}
      {...skirt(active, dim, empty)}
      style={style}
      aria-label={description ?? face.legend}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      cursor="pointer"
      transitionProperty="border-color, color, background-color"
      transitionDuration="100ms"
      _hover={{ borderColor: active ? 'brand.solid' : 'keycap.hover', bg: active ? 'brand.subtle' : 'surface.hover' }}
      _focusVisible={{ outline: '2px solid {colors.brand.solid}', outlineOffset: '2px' }}
      _disabled={{ opacity: 0.4, cursor: 'not-allowed', _hover: { bg: 'transparent', borderColor: 'keycap.border' } }}
    >
      {inner}
    </chakra.button>
  )
}
