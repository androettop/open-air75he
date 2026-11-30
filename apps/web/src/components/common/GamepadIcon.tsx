import type { ReactNode } from 'react'

/** Face button colors, as printed on most controllers. */
const FACE: Record<number, { letter: string; fill: string; ink: string }> = {
  12: { letter: 'A', fill: '#46a758', ink: '#fff' },
  13: { letter: 'B', fill: '#e5484d', ink: '#fff' },
  14: { letter: 'X', fill: '#3e8ed0', ink: '#fff' },
  15: { letter: 'Y', fill: '#f2b70a', ink: '#1c1c1c' },
}

/** Arrow directions: up, down, left, right (as offsets). */
const DIR: [number, number][] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
/** Stick inputs 0x10.. are ←, →, ↑, ↓ (per stick). */
const STICK_DIR: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

/** Text styles go inline: the app's global styles would override SVG font attributes. */
const textStyle = (size: number, weight = 800) => ({ fontSize: `${size}px`, fontWeight: weight, fontFamily: 'inherit', letterSpacing: '-0.02em' })

const label = (x: number, y: number, text: string, size: number) => (
  <text x={x} y={y} textAnchor="middle" dominantBaseline="central" style={textStyle(size)} fill="currentColor" stroke="none">
    {text}
  </text>
)

/** A stick seen from above (smaller, so the L / R fits under it without touching). */
const stick = (cap: ReactNode, side: 'L' | 'R') => (
  <>
    <circle cx="12" cy="8.2" r="6" />
    {cap}
    {label(12, 20.2, side, 9)}
  </>
)

function shape(input: number): ReactNode {
  const face = FACE[input]
  if (face) {
    return (
      <>
        <circle cx="12" cy="12" r="9.5" fill={face.fill} stroke="none" />
        <text x="12" y="12.5" textAnchor="middle" dominantBaseline="central" style={textStyle(11)} fill={face.ink} stroke="none">
          {face.letter}
        </text>
      </>
    )
  }
  if (input <= 3) {
    // D-pad: the cross, with the pressed arm filled.
    const [dx, dy] = DIR[input]
    return (
      <>
        <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" />
        <rect x={9 + dx * 6} y={9 + dy * 6} width="6" height="6" fill="currentColor" stroke="none" />
      </>
    )
  }
  if (input >= 0x10 && input <= 0x17) {
    // Stick moved in a direction: the stick on top with its cap pushed that way, L or R below.
    const [dx, dy] = STICK_DIR[(input - 0x10) % 4]
    return stick(<circle cx={12 + dx * 2.9} cy={8.2 + dy * 2.9} r="2.5" fill="currentColor" stroke="none" />, input < 0x14 ? 'L' : 'R')
  }
  switch (input) {
    case 6:
    case 7:
      // Stick click: the stick pressed in (filled cap), L or R below.
      return stick(<circle cx="12" cy="8.2" r="3.4" fill="currentColor" stroke="none" />, input === 6 ? 'L' : 'R')
    case 8:
    case 9:
      // Bumper.
      return (
        <>
          <path d="M1.5 18.5v-5A6.5 6.5 0 0 1 8 7h8a6.5 6.5 0 0 1 6.5 6.5v5z" />
          {label(12, 13.3, input === 8 ? 'LB' : 'RB', 9)}
        </>
      )
    case 0x18:
    case 0x19:
      // Trigger.
      return (
        <>
          <path d="M4 22.5V9.5a8 8 0 0 1 16 0v13z" />
          {label(12, 14.6, input === 0x18 ? 'LT' : 'RT', 9)}
        </>
      )
    case 4:
      // Start / Menu: three lines.
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 9h8M8 12h8M8 15h8" />
        </>
      )
    case 5:
      // Back / View: two windows.
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <rect x="7.5" y="8" width="6" height="5" rx="1" />
          <rect x="10.5" y="11" width="6" height="5" rx="1" fill="currentColor" stroke="none" />
        </>
      )
    case 10:
      // Guide / Home.
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M7.5 12.5 12 8.5l4.5 4v4h-9z" />
        </>
      )
    default:
      // On / off and anything else: a controller outline.
      return (
        <>
          <path d="M7 7h10a5 5 0 0 1 4.8 6.4l-1.2 4a2.6 2.6 0 0 1-4.4 1L14 16h-4l-2.2 2.4a2.6 2.6 0 0 1-4.4-1l-1.2-4A5 5 0 0 1 7 7z" />
          <path d="M7 10v4M5 12h4" />
          <circle cx="16" cy="11" r="0.6" fill="currentColor" />
          <circle cx="18" cy="13" r="0.6" fill="currentColor" />
        </>
      )
  }
}

/**
 * Icon of a gamepad input (`code - 0x2600`): face buttons in their colors, bumpers, triggers,
 * D-pad and stick directions. Sized in `em`, so it follows the legend's font size.
 */
export function GamepadIcon({ input, size = '2.2em' }: { input: number; size?: string | number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: 'block', flexShrink: 0 }}
    >
      {shape(input)}
    </svg>
  )
}
