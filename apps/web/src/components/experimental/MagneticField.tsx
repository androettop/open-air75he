import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Box, Button, HStack, Slider, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuLightbulb } from 'react-icons/lu'
import { KEY_LAYOUT } from '@open-air75he/protocol'
import { keyLabel } from '../../app/advancedKeys'
import { KeyboardStage } from '../../app/stage'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { useFieldFeed, type LiveFeed } from '../../state/live'
import { KeyCapture } from '../common/KeyCapture'
import { Hint, Panel, Section } from '../common/Panel'
import { ToggleCard } from '../common/ToggleCard'
import type { LiveKeys } from '../keyboard/LiveKeyLayers'
import { keyRect } from '../keyboard/geometry'

/** Field that pulls a key's reading up (red) or down, as a pressed key does (blue). */
const UP = [229, 72, 77] as const
const DOWN = [62, 155, 245] as const
/** Counts for full colour, from most to least sensitive. */
const SCALES = [25, 50, 100, 200, 400, 800, 1600]
/** Below this (counts) it is sensor noise (±2). */
const NOISE = 6

const rgba = ([r, g, b]: readonly number[], a: number) => `rgba(${r}, ${g}, ${b}, ${a})`

/** Size (CSS px) of a cell of the interpolated field; drawn smoothed, so it looks continuous. */
const CELL = 8
/** Reach of each sensor in the interpolation, in key heights (Gaussian sigma). */
const SIGMA = 0.5
let buffer: HTMLCanvasElement | null = null

/**
 * The field across the whole keyboard, continuous: at each point the sensors' readings weighted
 * by a Gaussian of the distance to them (normalized, so between two keys it blends their values),
 * in the colour of the polarity and as opaque as it is strong.
 */
function paintField(ctx: CanvasRenderingContext2D, w: number, h: number, field: readonly number[], full: number) {
  const cols = Math.ceil(w / CELL)
  const rows = Math.ceil(h / CELL)
  if (!cols || !rows) return
  const keyH = keyRect(KEY_LAYOUT[0], w, h).h
  const inv = 1 / (2 * (SIGMA * keyH) ** 2)
  const reach2 = (3 * SIGMA * keyH) ** 2
  const sensors = KEY_LAYOUT.map((k) => {
    const r = keyRect(k, w, h)
    return { x: r.x + r.w / 2, y: r.y + r.h / 2, f: field[k.index] ?? 0 }
  })
  const image = new ImageData(cols, rows)
  const px = image.data
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) * CELL
    for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * CELL
      let sw = 0
      let swf = 0
      for (const s of sensors) {
        const d2 = (s.x - x) ** 2 + (s.y - y) ** 2
        if (d2 > reach2) continue
        const wgt = Math.exp(-d2 * inv)
        sw += wgt
        swf += wgt * s.f
      }
      if (sw < 1e-3) continue
      const v = swf / sw
      const level = Math.min(1, Math.max(0, (Math.abs(v) - NOISE) / (full - NOISE)))
      if (level <= 0) continue
      // Fades out past the keys (few sensors near).
      const edge = Math.min(1, sw / 0.35)
      const [r, g, b] = v > 0 ? UP : DOWN
      const o = 4 * (row * cols + col)
      px[o] = r
      px[o + 1] = g
      px[o + 2] = b
      px[o + 3] = Math.round(215 * level ** 0.8 * edge)
    }
  }
  buffer ??= document.createElement('canvas')
  buffer.width = cols
  buffer.height = rows
  buffer.getContext('2d')?.putImageData(image, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(buffer, 0, 0, cols * CELL, rows * CELL)
}

/** The field with the zero taken off (`zero` per key). */
function corrected(raw: readonly number[], zero: readonly number[]) {
  return raw.map((f, i) => f - (zero[i] ?? 0))
}

/** The strongest point now (refreshed a few times a second, not on every reading). */
function useStrongest(feed: LiveFeed<readonly number[]>, zero: readonly number[]) {
  const [peak, setPeak] = useState<{ key: number; value: number } | null>(null)
  useEffect(() => {
    const update = () => {
      const field = corrected(feed.get(), zero)
      let best: { key: number; value: number } | null = null
      for (const [key, value] of field.entries()) if (Math.abs(value) >= NOISE && (!best || Math.abs(value) > Math.abs(best.value))) best = { key, value }
      setPeak((old) => (old?.key === best?.key && old?.value === best?.value ? old : best))
    }
    const timer = setInterval(update, 150)
    return () => clearInterval(timer)
  }, [feed, zero])
  return peak
}

function Readout({ feed, zero, full }: { feed: LiveFeed<readonly number[]>; zero: readonly number[]; full: number }) {
  const { t } = useTranslation()
  const peak = useStrongest(feed, zero)
  const share = peak ? Math.min(100, Math.round((100 * Math.abs(peak.value)) / full)) : 0
  return (
    <Stack gap="1.5">
      <HStack justify="space-between" align="baseline">
        <Text fontSize="sm" color="ink.muted">
          {t('experimental.field.strongest')}
        </Text>
        <Text fontSize="2xl" fontWeight="700" fontFamily="mono" color={peak ? (peak.value > 0 ? 'red.fg' : 'blue.fg') : 'ink.faint'}>
          {peak ? `${peak.value > 0 ? '+' : '−'}${Math.abs(peak.value)}` : '0'}
        </Text>
      </HStack>
      <Text fontSize="xs" color="ink.faint">
        {peak ? t(peak.value > 0 ? 'experimental.field.atUp' : 'experimental.field.atDown', { key: keyLabel(peak.key), share }) : t('experimental.field.none')}
      </Text>
    </Stack>
  )
}

function Legend() {
  const { t } = useTranslation()
  const dot = (c: readonly number[]) => <Box boxSize="2.5" rounded="full" flexShrink="0" style={{ background: rgba(c, 1) }} />
  return (
    <Stack gap="1">
      <HStack gap="2">
        {dot(DOWN)}
        <Text fontSize="xs" color="ink.muted">
          {t('experimental.field.down')}
        </Text>
      </HStack>
      <HStack gap="2">
        {dot(UP)}
        <Text fontSize="xs" color="ink.muted">
          {t('experimental.field.up')}
        </Text>
      </HStack>
    </Stack>
  )
}

function ScaleSlider({ scale, onScale }: { scale: number; onScale: (i: number) => void }) {
  const { t } = useTranslation()
  return (
    <Slider.Root size="sm" value={[scale]} min={0} max={SCALES.length - 1} step={1} colorPalette="brand" onValueChange={(e) => onScale(e.value[0])}>
      <HStack justify="space-between">
        <Slider.Label color="ink.text" fontWeight="normal">
          {t('experimental.field.sensitivity')}
        </Slider.Label>
        <Text fontSize="xs" fontFamily="mono" color="ink.muted">
          {t('experimental.field.fullAt', { n: SCALES[scale] })}
        </Text>
      </HStack>
      <Slider.Control>
        <Slider.Track>
          <Slider.Range />
        </Slider.Track>
        <Slider.Thumbs />
      </Slider.Control>
    </Slider.Root>
  )
}

/**
 * The keyboard's Hall sensors as a magnetometer: a magnet over the keys shows up as a map, in the
 * colour of its polarity. While open the keyboard types nothing and holds its rest readings.
 */
export function MagneticField({ nav }: { nav: ReactNode }) {
  const { t } = useTranslation()
  const keys = useKeyboardSelect((k) => k.info?.keys ?? KEY_LAYOUT.length)
  // Most to least sensitive: reversed, so the slider goes up with sensitivity.
  const [scale, setScale] = useState(SCALES.length - 1 - SCALES.indexOf(200))
  const full = SCALES[SCALES.length - 1 - scale]
  const [lights, setLights] = useState(true)
  const [zero, setZero] = useState<readonly number[]>([])
  const feed = useFieldFeed(keys, lights ? { full } : null)

  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: feed.subscribe,
      look: () => null,
      overlay: (ctx, w, h) => paintField(ctx, w, h, corrected(feed.get(), zero), full),
    }),
    [feed, zero, full],
  )

  return (
    <>
      <KeyboardStage ariaLabel={t('experimental.field.keyboardAria')} live={live} />
      {nav}
      <Panel columns="minmax(0, 1fr) minmax(0, 1fr)" flex="1" minH="0">
        <Section title={t('experimental.field.readingTitle')} aside={<KeyCapture />}>
          <Readout feed={feed} zero={zero} full={full} />
          <Legend />
          <Hint>{t('experimental.field.hint')}</Hint>
        </Section>
        <Section title={t('experimental.field.settingsTitle')}>
          <ScaleSlider scale={scale} onScale={setScale} />
          <ToggleCard icon={<LuLightbulb />} title={t('experimental.field.lights')} status={t(lights ? 'experimental.field.lightsOn' : 'experimental.field.lightsOff')} checked={lights} onChange={setLights} />
          <HStack gap="2">
            <Button size="sm" variant="outline" onClick={() => setZero([...feed.get()])}>
              {t('experimental.field.zero')}
            </Button>
            {zero.length > 0 && (
              <Button size="sm" variant="ghost" color="ink.muted" onClick={() => setZero([])}>
                {t('experimental.field.unzero')}
              </Button>
            )}
          </HStack>
          <Hint>{t('experimental.field.zeroHint')}</Hint>
        </Section>
      </Panel>
    </>
  )
}
