import { chakra } from '@chakra-ui/react'

/**
 * Backdrop of the landing page and the keyboard stage: two coherent point sources and their
 * circular wavefronts, whose overlap draws interference fringes (moiré). Static SVG, very faint,
 * and masked out around `focusY` (where the keyboard is) so it never competes with it.
 */
const W = 1920
const H = 1080
const SPACING = 34
const SOURCES: readonly [number, number][] = [
  [W * 0.5 - 520, -140],
  [W * 0.5 + 520, -140],
]
const RINGS = Array.from({ length: 44 }, (_, i) => (i + 1) * SPACING)

/** Fades the pattern out around the keyboard (vertical centre of the fade, in % of the box). */
const mask = (focusY: number) => `radial-gradient(ellipse 58% 62% at 50% ${focusY}%, transparent 35%, black 92%)`

export function InterferenceBackdrop({ focusY = 50 }: { focusY?: number }) {
  const m = mask(focusY)
  return (
    <chakra.svg
      aria-hidden
      position="absolute"
      inset="0"
      w="full"
      h="full"
      pointerEvents="none"
      color="stage.pattern"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      style={{ maskImage: m, WebkitMaskImage: m }}
    >
      <g fill="none" stroke="currentColor" strokeWidth="1" opacity="0.4">
        {SOURCES.map(([x, y]) => RINGS.map((r) => <circle key={`${x}-${r}`} cx={x} cy={y} r={r} vectorEffect="non-scaling-stroke" />))}
      </g>
    </chakra.svg>
  )
}
