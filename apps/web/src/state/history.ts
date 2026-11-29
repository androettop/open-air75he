import { mergePatch, samePatch, type Patch } from './patch'

/** Consecutive changes in the same group closer than this become one undo step. */
export const COALESCE_MS = 600
const LIMIT = 200

export interface HistoryEntry {
  group: string
  /** Explicit groups (a paint stroke) merge regardless of time. */
  explicit: boolean
  at: number
  before: Patch
  after: Patch
}

/**
 * Undo/redo stacks of patches. Each entry stores the values a change overwrote (`before`) and the
 * ones it wrote (`after`); undo applies `before`, redo applies `after`.
 */
export class History {
  private past: HistoryEntry[] = []
  private future: HistoryEntry[] = []
  private listeners = new Set<() => void>()
  private snapshot = { canUndo: false, canRedo: false }

  record(group: string, explicit: boolean, before: Patch, after: Patch) {
    const now = Date.now()
    const top = this.past.at(-1)
    const merge = top && top.group === group && (explicit || now - top.at < COALESCE_MS)
    // A change that changes nothing keeps both stacks as they are.
    if (!merge && samePatch(before, after)) return
    if (merge) {
      top.before = mergePatch(top.before, before, true)
      top.after = mergePatch(top.after, after, false)
      top.at = now
      // A drag that ends where it started leaves nothing to undo.
      if (samePatch(top.before, top.after)) this.past.pop()
    } else {
      this.past.push({ group, explicit, at: now, before, after })
      if (this.past.length > LIMIT) this.past.shift()
    }
    this.future = []
    this.emit()
  }

  /** Takes the entry to undo (moved to the redo stack). */
  takeUndo(): HistoryEntry | undefined {
    const e = this.past.pop()
    if (e) this.future.push(e)
    // The next change starts a new step even if it is in the same group.
    const top = this.past.at(-1)
    if (top) {
      top.at = 0
      top.explicit = false
    }
    this.emit()
    return e
  }

  takeRedo(): HistoryEntry | undefined {
    const e = this.future.pop()
    if (e) {
      // A redone step never merges with the next change.
      e.at = 0
      e.explicit = false
      this.past.push(e)
    }
    this.emit()
    return e
  }

  clear() {
    if (this.past.length === 0 && this.future.length === 0) return
    this.past = []
    this.future = []
    this.emit()
  }

  get = () => this.snapshot

  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }

  private emit() {
    const canUndo = this.past.length > 0
    const canRedo = this.future.length > 0
    if (canUndo !== this.snapshot.canUndo || canRedo !== this.snapshot.canRedo) this.snapshot = { canUndo, canRedo }
    for (const l of this.listeners) l()
  }
}
