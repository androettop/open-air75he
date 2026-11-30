import { ROUTINE_MAX_NODES, nodeType, type Routine, type RoutineNode } from '@open-air75he/protocol'

/** Exported routine file (JSON): nodes as stored, links by index (node 0 is the trigger). */
interface RoutineFile {
  format: 'open-air75he-routine'
  version: 1
  name: string
  enabled: boolean
  nodes: RoutineNode[]
}

export class RoutineFileError extends Error {
  constructor(message: 'json' | 'shape') {
    super(message)
    this.name = 'RoutineFileError'
  }
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

export function parseRoutineFile(text: string): Routine {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new RoutineFileError('json')
  }
  const f = data as Partial<RoutineFile>
  const nodes = Array.isArray(f.nodes) ? f.nodes : []
  const count = nodes.length
  const link = (v: unknown) => v === null || isInt(v, 0, count - 1)
  const ok =
    f.format === 'open-air75he-routine' &&
    typeof f.name === 'string' &&
    typeof f.enabled === 'boolean' &&
    count > 0 &&
    count <= ROUTINE_MAX_NODES &&
    nodeType(nodes[0]?.type)?.category === 'trigger' &&
    nodes.every(
      (n) =>
        typeof n === 'object' &&
        n !== null &&
        nodeType(n.type) !== undefined &&
        link(n.next) &&
        link(n.alt) &&
        isInt(n.x, 0, 4080) &&
        isInt(n.y, 0, 4080) &&
        Array.isArray(n.args) &&
        n.args.length <= 3 &&
        n.args.every((a) => isInt(a, -32768, 32767) || (typeof a === 'object' && a !== null && isInt(a.ref, 0, count - 1))),
    )
  if (!ok) throw new RoutineFileError('shape')
  return { name: (f.name as string).slice(0, 12), enabled: f.enabled as boolean, nodes }
}

export function downloadRoutine(r: Routine, slot: number) {
  const file: RoutineFile = { format: 'open-air75he-routine', version: 1, name: r.name, enabled: r.enabled, nodes: r.nodes }
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const name = r.name.trim().replace(/[^\w-]+/g, '_')
  a.download = `open-air75he-routine-${slot + 1}${name ? `-${name}` : ''}.json`
  a.click()
  URL.revokeObjectURL(url)
}
