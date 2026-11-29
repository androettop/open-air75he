import { chakra } from '@chakra-ui/react'

/**
 * Stage backdrop: bubble-chamber tracks. Pair production leaves two spirals curling in opposite
 * directions (opposite charges in a magnetic field) that tighten as the particles lose energy;
 * a few high-energy tracks cross the chamber almost straight. Deterministic, thin and faint.
 */
const W = 1920
const H = 1080

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return s / 0x7fffffff
  }
}

/** Spiral from (x, y) with initial heading `a`, curling with `dir` (±1) and shrinking radius. */
function spiral(x: number, y: number, a: number, dir: number, r0: number, turns: number): string {
  const steps = Math.round(turns * 48)
  const pts: string[] = []
  let px = x
  let py = y
  let heading = a
  for (let i = 0; i <= steps; i++) {
    const r = r0 * Math.exp((-2.2 * i) / steps)
    const step = (2 * Math.PI * r) / 48
    px += Math.cos(heading) * step
    py += Math.sin(heading) * step
    heading += (dir * 2 * Math.PI) / 48
    pts.push(`${px.toFixed(1)},${py.toFixed(1)}`)
  }
  return `M${x.toFixed(1)},${y.toFixed(1)}L${pts.join(' ')}`
}

function tracks(): string[] {
  const rand = rng(0x5eed)
  const paths: string[] = []
  for (let i = 0; i < 9; i++) {
    const x = 80 + rand() * (W - 160)
    const y = 60 + rand() * (H - 120)
    const a = rand() * Math.PI * 2
    const r0 = 40 + rand() * 90
    const turns = 2 + rand() * 2.5
    paths.push(spiral(x, y, a, 1, r0, turns), spiral(x, y, a + (rand() - 0.5) * 0.3, -1, r0 * (0.6 + rand() * 0.6), turns))
  }
  for (let i = 0; i < 6; i++) {
    const y0 = rand() * H
    const y1 = rand() * H
    const bend = (rand() - 0.5) * 260
    paths.push(`M-20,${y0.toFixed(1)}Q${W / 2},${((y0 + y1) / 2 + bend).toFixed(1)} ${W + 20},${y1.toFixed(1)}`)
  }
  return paths
}

const PATHS = tracks()

export function QuantumBackdrop() {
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
    >
      <g fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" opacity="0.55">
        {PATHS.map((d) => (
          <path key={d} d={d} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </chakra.svg>
  )
}
