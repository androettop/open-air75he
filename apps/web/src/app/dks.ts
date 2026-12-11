import { DKS_POINTS, type DksAction, type DksBinding } from '@open-air75he/protocol'

type Actions = DksBinding['actions']

/**
 * What a binding does, as the editor shows it: a tap at one point (`from === to`) or the key held
 * from one point to a later one. Points are indices into `DKS_POINTS`.
 */
export interface DksSegment {
  from: number
  to: number
}

const LAST = DKS_POINTS.length - 1

/** A binding's actions as segments, in travel order. */
export function segmentsOf(actions: Actions): DksSegment[] {
  const out: DksSegment[] = []
  for (let p = 0; p <= LAST; p++) {
    if (actions[p] === 'tap') out.push({ from: p, to: p })
    if (actions[p] !== 'press') continue
    // Held until its release; with none, until the key is back up (the last point).
    const release = actions.indexOf('release', p + 1)
    const to = release < 0 ? LAST : release
    out.push({ from: p, to })
    p = to
  }
  return out
}

export function actionsOf(segments: readonly DksSegment[]): Actions {
  const actions: DksAction[] = DKS_POINTS.map(() => 'none')
  for (const s of segments) {
    if (s.from === s.to) actions[s.from] = 'tap'
    else {
      actions[s.from] = 'press'
      actions[s.to] = 'release'
    }
  }
  return actions as unknown as Actions
}

export const segmentAt = (segments: readonly DksSegment[], point: number) => segments.find((s) => s.from <= point && point <= s.to)

/** Adds a segment, replacing the ones it overlaps. */
export function withSegment(segments: readonly DksSegment[], seg: DksSegment): DksSegment[] {
  return [...segments.filter((s) => s.to < seg.from || s.from > seg.to), seg].sort((a, b) => a.from - b.from)
}
