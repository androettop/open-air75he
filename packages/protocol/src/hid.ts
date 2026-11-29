/** WebHID transport: 64-byte reports without a report ID, with serialized request/response. */

export const VENDOR_ID = 0x19f5
/** open-air75he and the stock firmware in normal mode. */
export const PRODUCT_ID_APP = 0x6120
/** NuPhy bootloader (update mode). */
export const PRODUCT_ID_IAP = 0x6f10

export const REPORT_SIZE = 64

export class HidTimeoutError extends Error {
  constructor(command: number) {
    super(`The keyboard did not respond to command 0x${command.toString(16).padStart(2, '0')}`)
    this.name = 'HidTimeoutError'
  }
}

export function isWebHidAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator
}

/**
 * Request/response channel over an open `HIDDevice`. Operations are queued so that at most one
 * request is ever awaiting a response.
 */
export class HidChannel {
  readonly device: HIDDevice
  private queue: Promise<unknown> = Promise.resolve()

  constructor(device: HIDDevice) {
    this.device = device
  }

  async open(): Promise<void> {
    if (!this.device.opened) await this.device.open()
  }

  async close(): Promise<void> {
    if (this.device.opened) await this.device.close()
  }

  /** Sends a report without waiting for a response. */
  send(payload: ArrayLike<number>): Promise<void> {
    return this.enqueue(() => this.rawSend(payload))
  }

  /**
   * Sends a report and waits for the response. `match` is the first byte the response must have
   * (by default, the request's first byte), or `'any'` to accept any response.
   */
  request(payload: ArrayLike<number>, timeoutMs = 1000, match: number | 'any' = payload[0]): Promise<Uint8Array> {
    return this.enqueue(
      () =>
        new Promise<Uint8Array>((resolve, reject) => {
          const timer = setTimeout(() => {
            this.device.removeEventListener('inputreport', onReport)
            reject(new HidTimeoutError(payload[0] ?? 0))
          }, timeoutMs)
          const onReport = (event: HIDInputReportEvent) => {
            const data = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)
            if (match !== 'any' && data[0] !== match) return
            clearTimeout(timer)
            this.device.removeEventListener('inputreport', onReport)
            resolve(data.slice())
          }
          this.device.addEventListener('inputreport', onReport)
          this.rawSend(payload).catch((error: unknown) => {
            clearTimeout(timer)
            this.device.removeEventListener('inputreport', onReport)
            reject(error instanceof Error ? error : new Error(String(error)))
          })
        }),
    )
  }

  private rawSend(payload: ArrayLike<number>): Promise<void> {
    const report = new Uint8Array(REPORT_SIZE)
    report.set(Array.from(payload).slice(0, REPORT_SIZE))
    return this.device.sendReport(0, report)
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job)
    this.queue = run.catch(() => undefined)
    return run
  }
}

/** Whether the device has a collection with the given usage page. */
export function hasUsagePage(device: HIDDevice, usagePage: number): boolean {
  return device.collections.some((c) => c.usagePage === usagePage)
}
