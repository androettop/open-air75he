import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { Box, Text } from '@chakra-ui/react'
import { hsvCss } from '../../app/keys'

// Hue across (as the firmware maps 0..255 onto the colour wheel). Down the area: white at the top,
// the full colour in the middle, black at the bottom.
const HUES = 'linear-gradient(90deg, hsl(0 100% 50%), hsl(60 100% 50%), hsl(120 100% 50%), hsl(180 100% 50%), hsl(240 100% 50%), hsl(300 100% 50%), hsl(360 100% 50%))'
const FULL_RANGE = `linear-gradient(180deg, #fff, rgb(255 255 255 / 0) 50%, rgb(0 0 0 / 0) 50%, #000), ${HUES}`

const clamp = (v: number) => Math.min(255, Math.max(0, Math.round(v)))
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** Vertical position (0 top .. 1 bottom) of a colour: saturation in the top half, value in the bottom one. */
function toY(saturation: number, value: number) {
  return value < 255 ? 0.5 + (1 - value / 255) / 2 : saturation / 255 / 2
}

/** Saturation and value at a vertical position. */
function fromY(y: number): [saturation: number, value: number] {
  const p = clamp01(y)
  return p <= 0.5 ? [clamp(p * 2 * 255), 255] : [255, clamp((1 - (p - 0.5) * 2) * 255)]
}

export interface HueSatAreaProps {
  hue: number
  saturation: number
  /** HSV value (255 = full colour). */
  value: number
  /** `gesture` is the same for every change of one drag, so it can be a single undo step (keys coalesce by time). */
  onChange: (hue: number, saturation: number, value: number, gesture?: string) => void
  /** Accessible name and the current value read aloud. */
  label: string
  valueText: string
  /** Shown over a dimmed area when the colour isn't in use (multicolour, an effect with its own colours). */
  caption?: string
}

/** 2D colour picker: hue (x) × saturation and value (y). Draggable and arrow-key operable. */
export function HueSatArea({ hue, saturation, value, onChange, label, valueText, caption }: HueSatAreaProps) {
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  // The drag listens on the window, so it survives fast moves outside the area and re-renders.
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    stop.current?.()
    const rect = e.currentTarget.getBoundingClientRect()
    const id = `color:${e.timeStamp}`
    let frame = 0
    let last = { x: e.clientX, y: e.clientY }
    const apply = () => {
      frame = 0
      const [s, v] = fromY((last.y - rect.top) / rect.height)
      onChangeRef.current(clamp(((last.x - rect.left) / rect.width) * 255), s, v, id)
    }
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      last = { x: ev.clientX, y: ev.clientY }
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const end = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      last = { x: ev.clientX, y: ev.clientY }
      cleanup()
      apply()
    }
    const cleanup = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stop.current = cleanup
    apply()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 16 : 4
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const d = delta[e.key]
    if (!d) return
    e.preventDefault()
    // Vertical steps move through the area's own scale (saturation, then value).
    const [s, v] = fromY(toY(saturation, value) + d[1] / 510)
    onChange((hue + d[0] + 256) % 256, s, v)
  }

  return (
    <Box
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={255}
      aria-valuenow={hue}
      aria-valuetext={valueText}
      position="relative"
      flex="1"
      minH="16"
      rounded="md"
      borderWidth="1px"
      borderColor="line.subtle"
      cursor="crosshair"
      touchAction="none"
      outline="none"
      _focusVisible={{ borderColor: 'brand.solid', outline: '1px solid', outlineColor: 'brand.solid' }}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    >
      <Box position="absolute" inset="0" rounded="md" opacity={caption ? 0.3 : 1} style={{ background: FULL_RANGE }} />
      {caption ? (
        <Text
          position="absolute"
          top="50%"
          left="50%"
          transform="translate(-50%, -50%)"
          maxW="90%"
          px="2"
          py="0.5"
          rounded="sm"
          bg="surface.raised"
          borderWidth="1px"
          borderColor="line.subtle"
          fontSize="xs"
          color="ink.text"
          textAlign="center"
          pointerEvents="none"
        >
          {caption}
        </Text>
      ) : (
        <Box
          position="absolute"
          boxSize="3.5"
          rounded="full"
          borderWidth="2px"
          borderColor="white"
          transform="translate(-50%, -50%)"
          pointerEvents="none"
          style={{ left: `${(hue / 255) * 100}%`, top: `${toY(saturation, value) * 100}%`, background: hsvCss(hue, saturation, value), boxShadow: '0 0 0 1px rgb(0 0 0 / 0.45)' }}
        />
      )}
    </Box>
  )
}
