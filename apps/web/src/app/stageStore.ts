import { useSyncExternalStore, type ReactNode } from 'react'
import type { KeyboardViewProps } from '../components/keyboard/KeyboardView'

/**
 * What each view shows on the shared top keyboard (a single instance that never unmounts), or
 * `content` to use the whole stage area instead (the keyboard is hidden meanwhile).
 */
export type StageProps = KeyboardViewProps & { content?: ReactNode }

const DEFAULT: StageProps = { ariaLabel: 'Air75 HE' }

let current: StageProps = DEFAULT
const listeners = new Set<() => void>()

export const stageStore = {
  get: (): StageProps => current,
  set(next: StageProps) {
    current = next
    for (const l of listeners) l()
  },
  reset() {
    stageStore.set(DEFAULT)
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export function useStageProps(): StageProps {
  return useSyncExternalStore(stageStore.subscribe, stageStore.get)
}
