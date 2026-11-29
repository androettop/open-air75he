import keysOpus from './keys.webm'
import keysWav from './keys.wav'
import { KEY_SAMPLES } from './keySamples'

/**
 * Key sounds for the 3D showcase, recorded from a real Air75 HE (magnetic switches: a soft,
 * non-clicky press and a lighter release). One sample sheet with a dozen strokes per kind; each
 * stroke plays a random one, slightly varied, so repeats never sound identical. Wide keys
 * (stabilized) have their own recordings, the space bar too.
 *
 * Nothing is loaded until the first stroke: the AudioContext needs a user gesture anyway, and the
 * samples are only fetched for people who actually type. The sheet is Opus (~115 KB); browsers
 * that can't decode it get the same sheet as WAV (~780 KB). Not MP3/AAC: their encoder padding
 * is trimmed differently by each browser and would shift every offset in the sheet.
 */

export type StrokeKind = 'press' | 'release'
export type KeySize = 'normal' | 'wide' | 'space'

const GAIN = 0.8

export class KeySounds {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private sheet: AudioBuffer | null = null
  private loading = false

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx
    if (typeof AudioContext === 'undefined') return null
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const out = ctx.createGain()
    out.gain.value = GAIN
    out.connect(ctx.destination)
    this.ctx = ctx
    this.out = out
    return ctx
  }

  private load(ctx: AudioContext) {
    if (this.sheet || this.loading) return
    this.loading = true
    const decode = (url: string) =>
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
          return r.arrayBuffer()
        })
        .then((data) => ctx.decodeAudioData(data))
    decode(keysOpus)
      .catch(() => decode(keysWav))
      .then((buffer) => {
        if (this.ctx === ctx) this.sheet = buffer
      })
      .catch(() => undefined)
  }

  /** Plays one stroke of a key of the given size. */
  play(kind: StrokeKind, size: KeySize) {
    const ctx = this.ensure()
    if (!ctx || !this.out) return
    if (ctx.state === 'suspended') void ctx.resume()
    this.load(ctx)
    if (!this.sheet) return
    const list = KEY_SAMPLES[`${size}${kind === 'press' ? 'Press' : 'Release'}`]
    const [offset, length] = list[Math.floor(Math.random() * list.length)]
    const src = ctx.createBufferSource()
    src.buffer = this.sheet
    src.playbackRate.value = 0.98 + Math.random() * 0.04
    const gain = ctx.createGain()
    gain.gain.value = 0.85 + Math.random() * 0.15
    src.connect(gain).connect(this.out)
    src.start(0, offset, length)
  }

  dispose() {
    void this.ctx?.close()
    this.ctx = null
    this.out = null
    this.sheet = null
  }
}
