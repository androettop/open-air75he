type Job = () => Promise<void>
type Waiter = readonly [resolve: () => void, reject: (e: unknown) => void]

interface Lane {
  busy: boolean
  next: { job: Job; waiters: Waiter[] } | null
}

/**
 * "Latest wins" sends: each lane (e.g. `options`, `lighting`) has at most one send in flight and one
 * pending. Newer jobs replace the pending one, so a dragged slider only sends the values the
 * keyboard can keep up with.
 *
 * Each promise resolves once its value, or a later one that replaced it, has been sent.
 */
export class LatestQueue {
  private readonly lanes = new Map<string, Lane>()
  private idleWaiters: (() => void)[] = []

  /** Resolves when no send is in flight or pending (e.g. before saving). */
  idle(): Promise<void> {
    if (![...this.lanes.values()].some((l) => l.busy)) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  run(lane: string, job: Job): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const l = this.lanes.get(lane) ?? { busy: false, next: null }
      this.lanes.set(lane, l)
      const waiter: Waiter = [resolve, reject]
      if (l.next) {
        l.next.job = job
        l.next.waiters.push(waiter)
      } else {
        l.next = { job, waiters: [waiter] }
      }
      if (!l.busy) void this.pump(l)
    })
  }

  private async pump(l: Lane): Promise<void> {
    l.busy = true
    while (l.next) {
      const { job, waiters } = l.next
      l.next = null
      try {
        await job()
        for (const [resolve] of waiters) resolve()
      } catch (e) {
        for (const [, reject] of waiters) reject(e)
      }
    }
    l.busy = false
    if (![...this.lanes.values()].some((x) => x.busy)) {
      const waiters = this.idleWaiters
      this.idleWaiters = []
      for (const w of waiters) w()
    }
  }
}
