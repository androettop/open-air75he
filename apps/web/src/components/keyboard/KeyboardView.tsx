import { memo, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { Box, chakra, useSlotRecipe } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U, type KeyPosition } from '@open-air75he/protocol'
import type { LiveFeed } from '../../state/live'
import { GamepadIcon } from '../common/GamepadIcon'
import { LedCanvas } from './LedCanvas'
import { LiveKeyLayers, type LiveKeys } from './LiveKeyLayers'
import { useLayerState } from '../../state/liveLayerContext'
import { RENDER, SWITCH_KEY } from './geometry'

/**
 * How a key is drawn (static state, DOM). Everything is optional; defaults to the printed legend.
 * Live state (depth, pressed) goes through `live` instead, drawn on canvas.
 */
export interface KeyVisual {
  legend?: string
  sublegend?: string
  state?: 'idle' | 'selected' | 'dim'
  /** Outline and legend color (e.g. a Snap Tap pair's or a layer's). */
  tint?: string
  /** Marker at that depth, 0..1 from the bottom (actuation point). */
  marker?: number
  /** Faint whole-key wash in this color (a persistent mark, e.g. a key already tested). */
  wash?: string
  /** Gamepad input: drawn as its icon instead of the legend. */
  padInput?: number
}

export type RGB = readonly [number, number, number]

/**
 * A pointer gesture on the keys. `start` fires on pointerdown (or Enter/Space on a focused key);
 * with `drag`, `enter` fires for each further key the pressed pointer crosses; `end` fires on
 * release, with the key under the pointer (or null). All events of one gesture share `stroke`.
 */
export type KeyGesture =
  | { phase: 'start' | 'enter'; index: number; stroke: number }
  | { phase: 'end'; index: number | null; stroke: number }

export interface KeyboardViewProps {
  visuals?: readonly (KeyVisual | undefined)[]
  /** Live colors of the 96 LEDs (0..83 keys, 84..89 left bar, 90..95 right bar), drawn on canvas. */
  leds?: LiveFeed<readonly RGB[]>
  /** Live per-key state (depth fill, pressed outline…), drawn on canvas each frame. */
  live?: LiveKeys
  /** Keys are interactive when set. */
  onKeyGesture?: (gesture: KeyGesture) => void
  /** Report `enter` events while dragging across keys (multi-select, painting). */
  drag?: boolean
  /** The switch on the back can be picked like a key (index `SWITCH_KEY`), in this state. */
  switchState?: 'idle' | 'selected'
  ariaLabel: string
}

const pct = (v: number) => `${v * 100}%`

function geometry(pos: KeyPosition): CSSProperties {
  const g = RENDER.gapU / 2
  return {
    left: pct((pos.x + g) / KEYBOARD_WIDTH_U),
    top: pct((pos.row + g) / KEYBOARD_ROWS),
    width: pct((pos.w - 2 * g) / KEYBOARD_WIDTH_U),
    height: pct((1 - 2 * g) / KEYBOARD_ROWS),
  }
}

const VISUAL_FIELDS = ['legend', 'sublegend', 'state', 'tint', 'marker', 'wash', 'padInput'] as const

/** Views recreate visuals when any key changes, so compare by content. */
function sameVisual(a: KeyVisual | undefined, b: KeyVisual | undefined) {
  if (a === b) return true
  if (!a || !b) return false
  return VISUAL_FIELDS.every((f) => a[f] === b[f])
}

function sameKey(a: KeyCapProps, b: KeyCapProps) {
  return a.pos === b.pos && a.interactive === b.interactive && sameVisual(a.visual, b.visual)
}

interface KeyCapProps {
  pos: KeyPosition
  visual: KeyVisual | undefined
  interactive: boolean
}

/** A keycap seen from above: the skirt (outline) and the smaller top surface, set back like a real cap. */
const KeyCap = memo(function KeyCap({ pos, visual, interactive }: KeyCapProps) {
  const recipe = useSlotRecipe({ key: 'keycap' })
  const styles = recipe({ interactive, state: visual?.state ?? 'idle' })
  const legend = visual?.legend ?? pos.label
  const style: CSSProperties = visual?.tint ? { ...geometry(pos), borderColor: visual.tint, color: visual.tint } : geometry(pos)
  const content = (
    <>
      {visual?.wash && <Box position="absolute" inset="0" opacity={0.14} pointerEvents="none" aria-hidden style={{ background: visual.wash }} />}
      <Box css={styles.top} aria-hidden />
      {visual?.marker !== undefined && <Box css={styles.marker} aria-hidden style={{ bottom: pct(visual.marker) }} />}
      <chakra.span css={styles.legend}>{visual?.padInput !== undefined ? <GamepadIcon input={visual.padInput} size="1.7em" /> : legend}</chakra.span>
      {visual?.sublegend && <chakra.span css={styles.sublegend}>{visual.sublegend}</chakra.span>}
    </>
  )
  if (!interactive) {
    return (
      <Box css={styles.root} style={style}>
        {content}
      </Box>
    )
  }
  return (
    <chakra.button
      type="button"
      data-key={pos.index}
      css={styles.root}
      style={style}
      aria-label={`${pos.name}: ${legend || '—'}`}
      aria-pressed={visual?.state === 'selected'}
    >
      {content}
    </chakra.button>
  )
}, sameKey)

const INSERT = KEY_LAYOUT.find((k) => k.name === 'Insert')
/** Width of the switch's slot, in keys. */
const SWITCH_W = 1.25

/**
 * The 3-position switch on the back wall, seen from above: its slot ends where the Insert key ends,
 * and the knob shows where it is now (live).
 */
function SwitchSlot({ state }: { state?: 'idle' | 'selected' }) {
  const { t } = useTranslation()
  const position = useLayerState().switchPosition
  const { plate, gapU } = RENDER
  const right = ((INSERT?.x ?? 14) + (INSERT?.w ?? 1) - gapU / 2) / KEYBOARD_WIDTH_U
  const width = (SWITCH_W - gapU / 2) / KEYBOARD_WIDTH_U
  const selected = state === 'selected'
  const labels = ['M1', 'M2', 'M3']
  const style: CSSProperties = {
    left: pct(plate.left + plate.width * (right - width)),
    width: pct(plate.width * width),
    top: pct(plate.top * 0.2),
    height: pct(plate.top * 0.55),
  }
  const body = (
    <>
      <Box
        position="absolute"
        top="1px"
        bottom="1px"
        rounded="full"
        bg={selected ? 'brand.solid' : 'ink.faint'}
        transition="left 0.15s ease"
        aria-hidden
        style={{ left: `calc(${(position * 100) / 3}% + 1px)`, width: 'calc(33.33% - 2px)' }}
      />
      {labels.map((l, i) => (
        <chakra.span
          key={l}
          position="relative"
          flex="1"
          textAlign="center"
          fontFamily="mono"
          fontWeight="600"
          lineHeight="1"
          color={i === position ? (selected ? 'white' : 'keyboard.bg') : 'ink.faint'}
          style={{ fontSize: '0.62cqw' }}
          aria-hidden
        >
          {l}
        </chakra.span>
      ))}
    </>
  )
  const common = {
    position: 'absolute' as const,
    display: 'flex',
    alignItems: 'center',
    rounded: 'full',
    borderWidth: '1px',
    borderColor: selected ? 'brand.solid' : 'keyboard.frame',
    style,
  }
  const label = t('switch.aria', { position: labels[position] ?? '' })
  if (state === undefined) {
    return (
      <Box {...common} role="img" aria-label={label}>
        {body}
      </Box>
    )
  }
  return (
    <chakra.button type="button" data-key={SWITCH_KEY} cursor="pointer" _hover={{ borderColor: 'brand.fg' }} aria-label={label} aria-pressed={selected} {...common}>
      {body}
    </chakra.button>
  )
}

/** Unlit side bar (lit LEDs are drawn by `LedCanvas`). */
function LightBar({ side }: { side: 'left' | 'right' }) {
  const { bar } = RENDER
  return (
    <Box
      aria-hidden
      position="absolute"
      rounded="full"
      bg="keyboard.bar"
      style={{ top: pct(bar.top), height: pct(bar.height), width: pct(bar.width), [side]: pct(bar.inset) }}
    />
  )
}

const keyOf = (el: Element | null): number | null => {
  const key = el?.closest<HTMLElement>('[data-key]')
  return key ? Number(key.dataset.key) : null
}

/** Distance between samples when interpolating a fast drag, so no key in between is skipped. */
const DRAG_STEP_PX = 6

interface Stroke {
  id: number
  pointer: number
  last: number
  x: number
  y: number
}

let strokeSeq = 0

/** Pointer handling for key gestures: one listener on the keyboard instead of one per key. */
function useKeyGestures(onKeyGesture: KeyboardViewProps['onKeyGesture'], drag: boolean) {
  const stroke = useRef<Stroke | null>(null)
  if (!onKeyGesture) return {}

  const finish = (index: number | null) => {
    const s = stroke.current
    if (!s) return
    stroke.current = null
    onKeyGesture({ phase: 'end', index, stroke: s.id })
  }

  return {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (e.button !== 0 || stroke.current) return
      const index = keyOf(e.target as Element)
      if (index === null) return
      // No text selection or native drag; the capture keeps the gesture alive outside the keyboard.
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      strokeSeq += 1
      stroke.current = { id: strokeSeq, pointer: e.pointerId, last: index, x: e.clientX, y: e.clientY }
      onKeyGesture({ phase: 'start', index, stroke: strokeSeq })
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const s = stroke.current
      if (!s || s.pointer !== e.pointerId || !drag) return
      // With capture, the event target is the keyboard: find the keys under the path walked.
      const steps = Math.max(1, Math.ceil(Math.hypot(e.clientX - s.x, e.clientY - s.y) / DRAG_STEP_PX))
      for (let k = 1; k <= steps; k++) {
        const x = s.x + ((e.clientX - s.x) * k) / steps
        const y = s.y + ((e.clientY - s.y) * k) / steps
        const index = keyOf(document.elementFromPoint(x, y))
        if (index !== null && index !== s.last) {
          s.last = index
          onKeyGesture({ phase: 'enter', index, stroke: s.id })
        }
      }
      s.x = e.clientX
      s.y = e.clientY
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      if (stroke.current?.pointer === e.pointerId) finish(keyOf(document.elementFromPoint(e.clientX, e.clientY)))
    },
    onPointerCancel() {
      finish(null)
    },
    onLostPointerCapture() {
      finish(null)
    },
    // Enter/Space on a focused key (a pointer click has `detail` > 0 and was handled on pointerdown).
    onClick(e: MouseEvent<HTMLDivElement>) {
      if (e.detail !== 0) return
      const index = keyOf(e.target as Element)
      if (index === null) return
      strokeSeq += 1
      onKeyGesture({ phase: 'start', index, stroke: strokeSeq })
      onKeyGesture({ phase: 'end', index, stroke: strokeSeq })
    },
  }
}

/** The Air75 HE drawn as outlines: frame, 84 keys and the light bars. */
export function KeyboardView({ visuals, leds, live, onKeyGesture, drag = false, switchState, ariaLabel, brightness = 255 }: KeyboardViewProps & { brightness?: number }) {
  const { plate } = RENDER
  const interactive = onKeyGesture !== undefined
  const handlers = useKeyGestures(onKeyGesture, drag)
  return (
    <Box
      role="group"
      aria-label={ariaLabel}
      position="relative"
      w="full"
      containerType="inline-size"
      bg="keyboard.bg"
      borderWidth="1px"
      borderColor="keyboard.frame"
      rounded="0.9cqw"
      touchAction={interactive ? 'none' : undefined}
      style={{ aspectRatio: String(RENDER.aspect) }}
      {...handlers}
    >
      <LightBar side="left" />
      <LightBar side="right" />
      <SwitchSlot state={interactive ? switchState : undefined} />
      <LiveKeyLayers live={live}>
        <Box position="absolute" style={{ left: pct(plate.left), top: pct(plate.top), width: pct(plate.width), height: pct(plate.height) }}>
          {KEY_LAYOUT.map((pos) => (
            <KeyCap key={pos.index} pos={pos} visual={visuals?.[pos.index]} interactive={interactive} />
          ))}
        </Box>
      </LiveKeyLayers>
      {leds && <LedCanvas feed={leds} brightness={brightness} />}
    </Box>
  )
}
