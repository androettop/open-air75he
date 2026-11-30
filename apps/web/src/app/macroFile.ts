import { KC_MOUSE, MACRO_REPEATS, describeKeycode, type Macro, type MacroStep } from '@open-air75he/protocol'

/** Codes a macro can press: HID keys, media keys and mouse buttons. */
export const isPlayable = (code: number) => (code >= 0x04 && code <= 0xe7) || (code >= 0x1000 && code <= 0x1fff) || (code >= KC_MOUSE && code <= KC_MOUSE + 4)

export const EMPTY_MACRO: Macro = { name: '', repeat: 'once', fixedDelay: 0, steps: [] }

/** Total play time (ms), with the fixed delay or the recorded waits. */
export function macroDuration(m: Macro): number {
  if (m.fixedDelay > 0) return m.steps.filter((s) => s.kind !== 'wait').length * m.fixedDelay
  return m.steps.reduce((t, s) => t + (s.kind === 'wait' ? s.ms : 0), 0)
}

/** Down + (wait) + up of the same key → one tap (keeps the other waits). */
export function simplifySteps(steps: readonly MacroStep[]): MacroStep[] {
  const out: MacroStep[] = []
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    const next = steps[i + 1]
    const after = next?.kind === 'wait' ? steps[i + 2] : next
    if (s.kind === 'down' && after && after.kind === 'up' && after.code === s.code) {
      out.push({ kind: 'tap', code: s.code })
      i += next?.kind === 'wait' ? 2 : 1
      continue
    }
    out.push(s)
  }
  return out
}

/** Exported macro file (JSON). `key` names are informative; `code` is what counts. */
interface MacroFile {
  format: 'open-air75he-macro'
  version: 1
  name: string
  repeat: Macro['repeat']
  fixedDelay: number
  steps: ({ kind: 'down' | 'up' | 'tap'; code: number; key?: string } | { kind: 'wait'; ms: number })[]
}

export class MacroFileError extends Error {
  constructor(message: 'json' | 'shape') {
    super(message)
    this.name = 'MacroFileError'
  }
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export function parseMacroFile(text: string): Macro {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new MacroFileError('json')
  }
  const f = data as Partial<MacroFile>
  const steps: MacroStep[] = []
  const ok =
    f.format === 'open-air75he-macro' &&
    typeof f.name === 'string' &&
    MACRO_REPEATS.includes(f.repeat as Macro['repeat']) &&
    isInt(f.fixedDelay, 0, 0xffff) &&
    Array.isArray(f.steps) &&
    f.steps.every((s: unknown) => {
      if (typeof s !== 'object' || s === null) return false
      const step = s as Record<string, unknown>
      if (step.kind === 'wait' && isInt(step.ms, 0, 0xffffff)) {
        steps.push({ kind: 'wait', ms: step.ms })
        return true
      }
      if ((step.kind === 'down' || step.kind === 'up' || step.kind === 'tap') && isInt(step.code, 0, 0xffff) && isPlayable(step.code)) {
        steps.push({ kind: step.kind, code: step.code })
        return true
      }
      return false
    })
  if (!ok) throw new MacroFileError('shape')
  return { name: (f.name as string).slice(0, 12), repeat: f.repeat as Macro['repeat'], fixedDelay: f.fixedDelay as number, steps }
}

export function downloadMacro(m: Macro, slot: number) {
  const file: MacroFile = {
    format: 'open-air75he-macro',
    version: 1,
    name: m.name,
    repeat: m.repeat,
    fixedDelay: m.fixedDelay,
    steps: m.steps.map((s) => (s.kind === 'wait' ? s : { ...s, key: describeKeycode(s.code).name.en })),
  }
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const name = m.name.trim().replace(/[^\w-]+/g, '_')
  a.download = `open-air75he-macro-${slot + 1}${name ? `-${name}` : ''}.json`
  a.click()
  URL.revokeObjectURL(url)
}
