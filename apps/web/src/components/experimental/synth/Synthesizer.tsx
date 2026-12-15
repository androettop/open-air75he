import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Box, Button, Grid, HStack, IconButton, NativeSelect, Slider, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuMinus, LuPlay, LuPlus, LuSquare, LuTrash2, LuVolume2, LuVolumeX } from 'react-icons/lu'
import { KEY_LAYOUT, KEY_MODE_DIRECT, type Air75Device, type Lighting } from '@open-air75he/protocol'
import { KeyboardStage } from '../../../app/stage'
import { fieldScene } from '../../../demo/fieldScene'
import { SONG_BPM } from '../../../demo/synthSong'
import { useKeyboardSelect } from '../../../state/keyboardContext'
import { useFieldFeed, type LiveFeed } from '../../../state/live'
import { usePageActive } from '../../../state/pageActive'
import { KeyCapture } from '../../common/KeyCapture'
import { Panel, Section } from '../../common/Panel'
import type { KeyVisual } from '../../keyboard/KeyboardView'
import type { LiveKeys } from '../../keyboard/LiveKeyLayers'
import { Detector, type Frame } from './detect'
import { ARP_MODES, LIGHT_MODES, Synth, type SynthState, type TrackView } from './engine'
import { DRUMS, ROLES, isBlack } from './keys'
import { DRUM_COLOR, EFFECT_COLORS, EMPTY_TRACK, LED_COUNT, Lights, SOUND_COLORS, TRACK_COLORS, type RGB } from './lights'
import { paintMagnet } from './magnetView'
import { EFFECTS, SOUNDS } from './sounds'

/** Counts for a full magnet, from most to least sensitive. */
const SCALES = [100, 200, 300, 400, 600, 800]
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
/** LED frames sent to the keyboard per second. */
const LED_MS = 33

const css = (c: RGB) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`

/** A value outside React that canvases read on their own frame. */
class Feed<T> implements LiveFeed<T> {
  private readonly listeners = new Set<() => void>()
  private value: T
  constructor(value: T) {
    this.value = value
  }
  get = () => this.value
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }
  push(v: T) {
    this.value = v
    for (const l of this.listeners) l()
  }
}

const EMPTY_FRAME: Frame = { down: [], up: [], depth: new Map(), magnet: null, field: [] }

function useSynthState(synth: Synth | null): SynthState | null {
  return useSyncExternalStore(synth?.subscribe ?? noSubscribe, synth?.getState ?? noState)
}
const noSubscribe = () => () => undefined
const noState = () => null

/** Re-renders every animation frame while mounted (meters). */
function useAnimationFrame(): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    let id = requestAnimationFrame(function loop() {
      setN((x) => (x + 1) % 1e6)
      id = requestAnimationFrame(loop)
    })
    return () => cancelAnimationFrame(id)
  }, [])
  return n
}

/**
 * Reads the field, tells presses from the magnet and plays them. Without readings for a while
 * (page in the background), every key goes up.
 */
function usePlayer(synth: Synth | null, detector: Detector, keys: number) {
  const feed = useFieldFeed(keys, null)
  const [frames] = useState(() => new Feed<Frame>(EMPTY_FRAME))
  useEffect(() => {
    let lastAt = performance.now()
    const off = feed.subscribe(() => {
      const now = performance.now()
      lastAt = now
      const f = detector.read(feed.get(), now)
      if (synth) {
        for (const i of f.up) synth.release(i)
        for (const d of f.down) synth.press(d.index, d.velocity)
        for (const [i, depth] of f.depth) synth.pressure(i, depth)
        synth.setMagnet(f.magnet)
      }
      frames.push(f)
    })
    const watchdog = setInterval(() => {
      if (performance.now() - lastAt < 400) return
      detector.reset()
      synth?.releaseAll()
      synth?.setMagnet(null)
      frames.push(EMPTY_FRAME)
    }, 200)
    return () => {
      off()
      clearInterval(watchdog)
      for (const i of detector.reset()) synth?.release(i)
    }
  }, [feed, detector, synth, frames])
  return frames
}

/**
 * The keyboard's LEDs while the synthesizer is on (Direct mode); its own effect back when it
 * stops, the lights are set to the keyboard's or the page goes to the background.
 */
function useLights(synth: Synth | null, state: SynthState | null, detector: Detector, frames: Feed<Frame>, api: Air75Device | null, lighting: Lighting | null) {
  const [leds] = useState(() => new Feed<readonly RGB[]>(Array.from({ length: LED_COUNT }, () => [0, 0, 0] as const)))
  const active = usePageActive()
  const drive = state !== null && state.lights !== 'keyboard'
  // The lighting to give back: read once, when the lights are taken.
  const saved = useRef<Lighting | null>(null)
  saved.current ??= lighting

  useEffect(() => {
    if (!synth || !drive) return
    const lights = new Lights(synth)
    const back = saved.current
    const send = api && active && back && !back.host
    let busy = false
    if (send) void api.setLighting({ ...back, key: { ...back.key, mode: KEY_MODE_DIRECT } }).catch(() => undefined)
    const timer = setInterval(() => {
      const f = frames.get()
      const frame = lights.frame(f.depth, f.field, detector.threshold, detector.full)
      leds.push(frame)
      if (!send || busy) return
      busy = true
      void api
        .setDirectLeds(frame)
        .catch(() => undefined)
        .finally(() => {
          busy = false
        })
    }, LED_MS)
    const giveBack = () => {
      if (send) void api.setLighting(back).catch(() => undefined)
    }
    window.addEventListener('pagehide', giveBack)
    return () => {
      clearInterval(timer)
      lights.dispose()
      window.removeEventListener('pagehide', giveBack)
      giveBack()
    }
  }, [synth, drive, api, active, frames, detector, leds])
  return drive ? leds : undefined
}

/** What each key does, on the keyboard drawing. */
function useKeyVisuals(state: SynthState | null, t: (k: string) => string): KeyVisual[] {
  const octave = state?.octave ?? 4
  const tracks = state?.tracks
  return useMemo(
    () =>
      KEY_LAYOUT.map((k): KeyVisual => {
        const role = ROLES[k.index]
        if (!role) return { state: 'dim' }
        switch (role.kind) {
          case 'note': {
            const n = octave + Math.floor(role.semitone / 12)
            return { sublegend: `${NOTE_NAMES[role.semitone % 12]}${n}`, tint: isBlack(role.semitone) ? '#5b6cff' : undefined }
          }
          case 'drum':
            return { sublegend: t(`experimental.synth.drums.${DRUMS[role.drum]}`), tint: css(DRUM_COLOR) }
          case 'loop':
            return { sublegend: `${t('experimental.synth.loop')} ${role.track + 1}`, tint: (tracks?.[role.track]?.state ?? 'empty') === 'empty' ? EMPTY_TRACK : css(TRACK_COLORS[tracks?.[role.track]?.state ?? 'empty']) }
          case 'mute':
            return { sublegend: `${t('experimental.synth.muteShort')} ${role.track + 1}`, tint: '#8a8f98' }
          case 'control':
            return { sublegend: t(`experimental.synth.controls.${role.control}`), tint: '#2bb5d8' }
        }
      }),
    [octave, tracks, t],
  )
}

function Meter({ value, color }: { value: number; color: string }) {
  return (
    <Box h="1" rounded="full" bg="line.subtle" overflow="hidden" flex="1">
      <Box h="full" rounded="full" style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`, background: color }} />
    </Box>
  )
}

/** A compact dropdown. */
function Select<T extends string | number>({ items, value, onChange, label, aria, grow = true }: { items: readonly T[]; value: T; onChange: (v: T) => void; label: (v: T) => string; aria: string; grow?: boolean }) {
  return (
    <NativeSelect.Root size="xs" flex={grow ? '1' : undefined} minW="0">
      <NativeSelect.Field value={String(value)} aria-label={aria} onChange={(e) => onChange(items.find((it) => String(it) === e.currentTarget.value) ?? value)}>
        {items.map((it) => (
          <option key={String(it)} value={String(it)}>
            {label(it)}
          </option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  )
}

/** An on/off button with its key. */
function Toggle({ on, label, onClick, hotkey }: { on: boolean; label: string; onClick: () => void; hotkey: string }) {
  return (
    <Button size="2xs" px="2" variant={on ? 'solid' : 'outline'} colorPalette={on ? 'brand' : undefined} color={on ? undefined : 'ink.muted'} onClick={onClick} aria-pressed={on} title={hotkey}>
      {label}
      <Text as="span" fontFamily="mono" fontSize="2xs" opacity="0.65">
        {hotkey}
      </Text>
    </Button>
  )
}

/** − value + */
function Stepper({ value, onStep, down, up }: { value: string; onStep: (d: -1 | 1) => void; down: string; up: string }) {
  return (
    <HStack gap="1" flexShrink="0">
      <IconButton size="2xs" variant="outline" aria-label={down} onClick={() => onStep(-1)}>
        <LuMinus />
      </IconButton>
      <Text fontFamily="mono" fontSize="xs" minW="12" textAlign="center">
        {value}
      </Text>
      <IconButton size="2xs" variant="outline" aria-label={up} onClick={() => onStep(1)}>
        <LuPlus />
      </IconButton>
    </HStack>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <HStack gap="2" justify="space-between">
      <Text fontSize="xs" color="ink.muted" flexShrink="0">
        {label}
      </Text>
      {children}
    </HStack>
  )
}

/** A small oscilloscope of the output. */
function Scope({ synth }: { synth: Synth }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const data = new Uint8Array(synth.analyser.fftSize)
    let id = requestAnimationFrame(function draw() {
      const w = (canvas.width = canvas.clientWidth * devicePixelRatio)
      const h = (canvas.height = canvas.clientHeight * devicePixelRatio)
      synth.analyser.getByteTimeDomainData(data)
      ctx.clearRect(0, 0, w, h)
      ctx.lineWidth = 1.5 * devicePixelRatio
      ctx.strokeStyle = css(SOUND_COLORS[SOUNDS[synth.getState().sound].id])
      ctx.beginPath()
      const n = 512
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * w
        const y = (data[i * 2] / 255) * h
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      }
      ctx.stroke()
      id = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(id)
  }, [synth])
  return (
    <Box asChild h="9" w="full" rounded="md" bg="bg.subtle" borderWidth="1px" borderColor="line.subtle" flexShrink="0">
      <canvas ref={ref} />
    </Box>
  )
}

const GAP = '2'

function SoundSection({ synth, state }: { synth: Synth; state: SynthState }) {
  const { t } = useTranslation()
  return (
    <Section title={t('experimental.synth.soundTitle')} aside={<KeyCapture />} gap={GAP}>
      <Scope synth={synth} />
      <HStack gap="2">
        <Box boxSize="2.5" rounded="full" flexShrink="0" style={{ background: css(SOUND_COLORS[SOUNDS[state.sound].id]) }} />
        <Select items={SOUNDS.map((_, i) => i)} value={state.sound} onChange={(i) => synth.setSound(i)} label={(i) => `${t(`experimental.synth.sounds.${SOUNDS[i].id}`)}`} aria={t('experimental.synth.soundTitle')} />
        <Stepper value={`C${state.octave}`} onStep={(d) => synth.setOctave(state.octave + d)} down={t('experimental.synth.controls.octaveDown')} up={t('experimental.synth.controls.octaveUp')} />
      </HStack>
      <HStack gap="1" wrap="wrap">
        <Toggle on={state.arp} label={t('experimental.synth.arp')} hotkey="Tab" onClick={() => synth.setArp(!state.arp)} />
        <Toggle on={state.chord} label={t('experimental.synth.chord')} hotkey="K" onClick={() => synth.setChord(!state.chord)} />
        <Toggle on={state.latch} label={t('experimental.synth.latch')} hotkey="Caps" onClick={() => synth.setLatch(!state.latch)} />
        <Toggle on={state.drone} label={t('experimental.synth.drone')} hotkey="F" onClick={() => synth.setDrone(!state.drone)} />
      </HStack>
      <HStack gap="2">
        <Select items={ARP_MODES} value={state.arpMode} onChange={(m) => synth.setArpMode(m)} label={(m) => `${t('experimental.synth.arp')}: ${t(`experimental.synth.arpModes.${m}`)}`} aria={t('experimental.synth.arp')} />
        <Slider.Root size="sm" flex="1" value={[state.volume * 100]} min={0} max={100} step={5} colorPalette="brand" onValueChange={(e) => synth.setVolume(e.value[0] / 100)} aria-label={[t('experimental.synth.volume')]}>
          <Slider.Control>
            <Slider.Track>
              <Slider.Range />
            </Slider.Track>
            <Slider.Thumbs />
          </Slider.Control>
        </Slider.Root>
      </HStack>
    </Section>
  )
}

function MagnetReadout({ synth, frames }: { synth: Synth; frames: Feed<Frame> }) {
  const { t } = useTranslation()
  useAnimationFrame()
  const live = frames.get().magnet
  const m = synth.activeMagnet
  const state = synth.getState()
  const effect = m ? (m.polarity > 0 ? state.effects.plus : state.effects.minus) : null
  const color = effect ? css(EFFECT_COLORS[effect]) : undefined
  return (
    <Stack gap="1">
      <HStack gap="2">
        <Text fontSize="sm" fontWeight="700" truncate style={{ color }} color={effect ? undefined : 'ink.faint'}>
          {m && effect ? `${m.polarity > 0 ? '+' : '−'} ${t(`experimental.synth.effects.${effect}`)}` : t('experimental.synth.noMagnet')}
          {state.freeze && !live && m ? ` · ${t('experimental.synth.frozen')}` : ''}
        </Text>
        <Meter value={m?.strength ?? 0} color={color ?? 'transparent'} />
        <Text fontSize="xs" fontFamily="mono" color="ink.muted" minW="9" textAlign="right">
          {m ? `${Math.round(m.strength * 100)}%` : ''}
        </Text>
      </HStack>
    </Stack>
  )
}

function MagnetSection({ synth, state, detector, frames }: { synth: Synth; state: SynthState; detector: Detector; frames: Feed<Frame> }) {
  const { t } = useTranslation()
  const [scale, setScale] = useState(SCALES.length - 1 - SCALES.indexOf(detector.full))
  const face = (f: 'plus' | 'minus') => (
    <HStack gap="2">
      <Box boxSize="2.5" rounded="full" flexShrink="0" style={{ background: css(EFFECT_COLORS[state.effects[f]]) }} />
      <Text fontSize="xs" color="ink.muted" w="14" flexShrink="0" title={t(f === 'plus' ? 'experimental.synth.facePlus' : 'experimental.synth.faceMinus')}>
        {t('experimental.synth.face', { sign: f === 'plus' ? '+' : '−' })}
      </Text>
      <Select items={EFFECTS} value={state.effects[f]} onChange={(e) => synth.setEffect(f, e)} label={(e) => t(`experimental.synth.effects.${e}`)} aria={t(f === 'plus' ? 'experimental.synth.facePlus' : 'experimental.synth.faceMinus')} />
      <Text fontFamily="mono" fontSize="2xs" color="ink.faint" w="10" flexShrink="0">
        {f === 'plus' ? 'Ins' : 'PrtSc'}
      </Text>
    </HStack>
  )
  return (
    <Section title={t('experimental.synth.magnetTitle')} gap={GAP} aside={<Toggle on={state.freeze} label={t('experimental.synth.freeze')} hotkey="Enter" onClick={() => synth.setFreeze(!state.freeze)} />}>
      <MagnetReadout synth={synth} frames={frames} />
      {face('minus')}
      {face('plus')}
      <Row label={t('experimental.field.sensitivity')}>
        <Slider.Root
          size="sm"
          flex="1"
          value={[scale]}
          min={0}
          max={SCALES.length - 1}
          step={1}
          colorPalette="brand"
          aria-label={[t('experimental.field.sensitivity')]}
          onValueChange={(e) => {
            setScale(e.value[0])
            detector.setFull(SCALES[SCALES.length - 1 - e.value[0]])
          }}
        >
          <Slider.Control>
            <Slider.Track>
              <Slider.Range />
            </Slider.Track>
            <Slider.Thumbs />
          </Slider.Control>
        </Slider.Root>
      </Row>
      <Text fontSize="xs" color="ink.faint" lineHeight="1.35" lineClamp={2} title={t('experimental.synth.magnetHint')}>
        {t('experimental.synth.magnetShort')}
      </Text>
    </Section>
  )
}

function TrackCard({ synth, index, track }: { synth: Synth; index: number; track: TrackView }) {
  const { t } = useTranslation()
  useAnimationFrame()
  const recording = synth.recordProgress(index)
  const phase = track.state === 'playing' || track.state === 'overdub' ? synth.loopPhase() : (recording ?? 0)
  return (
    <Stack gap="1" px="2" py="1.5" rounded="md" borderWidth="1px" borderColor="line.subtle" opacity={track.muted ? 0.5 : 1} minW="0">
      <HStack gap="1.5" minW="0">
        <Box boxSize="2" rounded="full" flexShrink="0" style={{ background: css(TRACK_COLORS[track.state]) }} />
        <Text fontSize="xs" fontWeight="600" color="ink.strong" flexShrink="0">
          F{index + 9}
        </Text>
        <Text fontSize="xs" color="ink.muted" truncate flex="1">
          {t(`experimental.synth.trackStates.${track.state}`)}
          {track.layers > 1 ? ` ×${track.layers}` : ''}
        </Text>
        <IconButton size="2xs" h="5" minW="5" variant="ghost" color="ink.muted" disabled={track.state === 'empty'} aria-label={t(track.muted ? 'experimental.synth.unmute' : 'experimental.synth.mute')} onClick={() => synth.setMuted(index, !track.muted)}>
          {track.muted ? <LuVolumeX /> : <LuVolume2 />}
        </IconButton>
        <IconButton size="2xs" h="5" minW="5" variant="ghost" color="ink.muted" disabled={track.state === 'empty'} aria-label={t('experimental.synth.clear')} onClick={() => synth.clearTrack(index)}>
          <LuTrash2 />
        </IconButton>
      </HStack>
      <Meter value={track.state === 'empty' || track.state === 'armed' ? 0 : phase} color={css(TRACK_COLORS[track.state])} />
    </Stack>
  )
}

function LoopSection({ synth, state }: { synth: Synth; state: SynthState }) {
  const { t } = useTranslation()
  const empty = state.tracks.every((tr) => tr.state === 'empty')
  return (
    <Section
      title={t('experimental.synth.loopsTitle')}
      gap={GAP}
      aside={
        <Button size="2xs" px="2" variant={state.playing ? 'solid' : 'outline'} colorPalette={state.playing ? 'green' : undefined} onClick={() => (state.playing ? synth.stop() : synth.play())}>
          {state.playing ? <LuSquare /> : <LuPlay />} {t(state.playing ? 'experimental.synth.stop' : 'experimental.synth.play')}
          <Text as="span" fontFamily="mono" fontSize="2xs" opacity="0.65">
            Esc
          </Text>
        </Button>
      }
    >
      <HStack gap="2" justify="space-between">
        <Stepper value={`${state.bpm} BPM`} onStep={(d) => synth.setBpm(state.bpm + 5 * d)} down={t('experimental.synth.controls.tempoDown')} up={t('experimental.synth.controls.tempoUp')} />
        <HStack gap="0.5">
          {[1, 2, 4].map((b) => (
            <Button key={b} size="2xs" px="1.5" variant={b === state.bars ? 'subtle' : 'ghost'} colorPalette={b === state.bars ? 'brand' : undefined} disabled={!empty && b !== state.bars} onClick={() => synth.setBars(b)}>
              {t('experimental.synth.bars', { count: b })}
            </Button>
          ))}
        </HStack>
      </HStack>
      <HStack gap="1">
        <Toggle on={state.metronome} label={t('experimental.synth.metronome')} hotkey="`" onClick={() => synth.setMetronome(!state.metronome)} />
        <Toggle on={state.quantize} label={t('experimental.synth.quantize')} hotkey="End" onClick={() => synth.setQuantize(!state.quantize)} />
      </HStack>
      <Grid templateColumns="1fr 1fr" gap="1.5">
        {state.tracks.map((tr, i) => (
          <TrackCard key={i} synth={synth} index={i} track={tr} />
        ))}
      </Grid>
    </Section>
  )
}

function MoreSection({ synth, state, demo }: { synth: Synth; state: SynthState; demo: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Section title={t('experimental.synth.lightsTitle')} gap={GAP}>
      <Select items={LIGHT_MODES} value={state.lights} onChange={(m) => synth.setLights(m)} label={(m) => t(`experimental.synth.lightModes.${m}`)} aria={t('experimental.synth.lightsTitle')} grow={false} />
      {demo}
      <Text fontSize="xs" color="ink.faint" lineHeight="1.35" lineClamp={5}>
        {t('experimental.synth.loopsHint')}
      </Text>
    </Section>
  )
}

/**
 * A synthesizer played on the keyboard, in the browser: the letters are a piano, the F keys drums
 * and loops, and a magnet over the keys bends the sound. Every key has a fixed function.
 */
export function Synthesizer({ nav }: { nav: ReactNode }) {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  const demo = useKeyboardSelect((k) => k.demo)
  const lighting = useKeyboardSelect((k) => k.lighting)
  const keys = useKeyboardSelect((k) => k.info?.keys ?? KEY_LAYOUT.length)
  const [synth, setSynth] = useState<Synth | null>(null)
  const [detector] = useState(() => new Detector())
  const [song, setSong] = useState(false)
  const state = useSynthState(synth)
  const frames = usePlayer(synth, detector, keys)
  const leds = useLights(synth, state, detector, frames, api, lighting)
  const visuals = useKeyVisuals(state, t)

  useEffect(() => () => synth?.close(), [synth])

  // The demo keyboard plays its song (from the start, at its tempo, with the loops empty).
  useEffect(() => {
    if (!demo || !synth || !song) return
    synth.stop()
    synth.clearAll()
    synth.setBpm(SONG_BPM)
    synth.setSound(0)
    synth.setOctave(4)
    fieldScene.song = { since: performance.now() + 600 }
    return () => {
      fieldScene.song = null
      synth.panic()
    }
  }, [demo, synth, song])

  const start = () => {
    const s = new Synth()
    void s.ctx.resume()
    setSynth(s)
    if (demo) setSong(true)
  }

  // Pressed keys filled; the magnet drawn over the keys in its effect's colour.
  const live = useMemo<LiveKeys>(
    () => ({
      subscribe: frames.subscribe,
      look: (i) => {
        const d = frames.get().depth.get(i)
        return d === undefined ? null : { fill: Math.max(0.2, d), fillColor: ROLES[i]?.kind === 'drum' ? css(DRUM_COLOR) : '#3e9bf5', outline: 'currentColor' }
      },
      overlay: (ctx, w, h) => {
        if (!synth) return
        const s = synth.getState()
        paintMagnet(ctx, w, h, frames.get().field, detector.threshold, detector.full, s.effects, synth.params(), synth.ctx.currentTime)
      },
    }),
    [frames, synth, detector],
  )

  const demoControls =
    demo && synth ? (
      <HStack justify="space-between" gap="2">
        <Text fontSize="xs" color="ink.muted">
          {t('experimental.synth.demoSong')}
        </Text>
        <Button size="2xs" px="2" variant="outline" onClick={() => setSong(!song)}>
          {song ? <LuSquare /> : <LuPlay />} {t(song ? 'experimental.synth.demoStop' : 'experimental.synth.demoPlay')}
        </Button>
      </HStack>
    ) : null

  return (
    <>
      <KeyboardStage ariaLabel={t('experimental.synth.keyboardAria')} visuals={visuals} live={live} leds={leds} />
      {nav}
      {synth && state ? (
        <Panel columns="minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 0.8fr)" flex="1" minH="0">
          <SoundSection synth={synth} state={state} />
          <MagnetSection synth={synth} state={state} detector={detector} frames={frames} />
          <LoopSection synth={synth} state={state} />
          <MoreSection synth={synth} state={state} demo={demoControls} />
        </Panel>
      ) : (
        <Panel columns="minmax(0, 1fr)" flex="1" minH="0">
          <Section title={t('experimental.synth.introTitle')}>
            <Text fontSize="sm" color="ink.text" lineHeight="1.5" maxW="3xl">
              {t('experimental.synth.introText')}
            </Text>
            <Button size="sm" alignSelf="flex-start" colorPalette="brand" onClick={start}>
              <LuPlay /> {t(demo ? 'experimental.synth.startDemo' : 'experimental.synth.start')}
            </Button>
          </Section>
        </Panel>
      )}
    </>
  )
}
