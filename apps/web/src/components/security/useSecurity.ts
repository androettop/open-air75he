import type { SecurityStatus } from '@open-air75he/protocol'
import { usePoll } from '../../state/live'

const NONE: SecurityStatus = {
  encrypted: false,
  unlocked: false,
  readGranted: false,
  prompting: false,
  enrolling: false,
  working: false,
  lockedOut: false,
  available: true,
  attemptsLeft: 3,
  enroll: 'idle',
  length: 0,
  classes: { lower: false, upper: false, digit: false, symbol: false },
  iterations: 0,
  confirming: null,
}

/** Encryption state, polled while mounted (fast while something is being typed on the keyboard). */
export function useSecurity(fast = false): SecurityStatus {
  return usePoll((api) => api.getSecurity(), fast ? 150 : 500, NONE)
}
