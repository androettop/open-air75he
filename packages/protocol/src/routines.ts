/** Routines: node graphs run by the keyboard (docs/CONFIG_PROTOCOL.md#routines). */

export const ROUTINE_SLOTS = 8
export const ROUTINE_MAX_NODES = 40
export const ROUTINE_NAME_LEN = 12
export const ROUTINE_VARS = 8
/** Editor grid unit (px): node positions are stored as bytes in this unit. */
export const ROUTINE_GRID = 16

export type NodeCategory = 'trigger' | 'action' | 'condition' | 'sensor'

/** What a parameter holds, which decides its editor. */
export type ParamKind =
  | 'key'
  | 'keycode'
  | 'layer'
  | 'mode'
  | 'modeAny'
  | 'ms'
  | 'seconds'
  | 'percent'
  | 'byte'
  | 'hue'
  | 'hueWhite'
  | 'effect'
  | 'variable'
  | 'number'
  | 'compare'
  | 'math'
  | 'macro'
  | 'routine'
  | 'lock'
  | 'onOff'
  | 'layerHow'
  | 'switchHow'

export interface ParamDef {
  /** i18n id (`routines.params.<id>`). */
  id: string
  kind: ParamKind
  default: number
  /** Can take a sensor's value instead of a constant. */
  input?: boolean
}

export interface NodeTypeDef {
  type: number
  /** i18n id (`routines.nodes.<id>`). */
  id: string
  category: NodeCategory
  params: ParamDef[]
}

const p = (id: string, kind: ParamKind, def: number, input = false): ParamDef => ({ id, kind, default: def, input })
const def = (type: number, id: string, category: NodeCategory, params: ParamDef[] = []): NodeTypeDef => ({ type, id, category, params })

/** Every node type, in palette order. */
export const ROUTINE_NODE_TYPES: readonly NodeTypeDef[] = [
  def(1, 'keyPress', 'trigger', [p('key', 'key', 0)]),
  def(2, 'keyRelease', 'trigger', [p('key', 'key', 0)]),
  def(3, 'keyHold', 'trigger', [p('key', 'key', 0), p('time', 'ms', 1000)]),
  def(14, 'doubleTap', 'trigger', [p('key', 'key', 0), p('window', 'ms', 300)]),
  def(4, 'keyDepth', 'trigger', [p('key', 'key', 0), p('depth', 'percent', 80)]),
  def(5, 'combo', 'trigger', [p('key', 'key', 0), p('key2', 'key', 1)]),
  def(6, 'layerOn', 'trigger', [p('layer', 'layer', 1)]),
  def(7, 'layerOff', 'trigger', [p('layer', 'layer', 1)]),
  def(8, 'modeChange', 'trigger', [p('mode', 'modeAny', -1)]),
  def(9, 'boot', 'trigger'),
  def(10, 'timer', 'trigger', [p('every', 'seconds', 60)]),
  def(11, 'idle', 'trigger', [p('after', 'seconds', 300)]),
  def(12, 'active', 'trigger', [p('after', 'seconds', 300)]),
  def(13, 'lockLed', 'trigger', [p('lock', 'lock', 1), p('state', 'onOff', 1)]),

  def(32, 'tap', 'action', [p('keycode', 'keycode', 0x04, true)]),
  def(33, 'press', 'action', [p('keycode', 'keycode', 0xe1, true)]),
  def(34, 'release', 'action', [p('keycode', 'keycode', 0xe1, true)]),
  def(35, 'wait', 'action', [p('time', 'ms', 500, true)]),
  def(36, 'macro', 'action', [p('macro', 'macro', 0)]),
  def(41, 'flashKey', 'action', [p('key', 'key', 0, true), p('hue', 'hueWhite', 0, true), p('time', 'ms', 500, true)]),
  def(50, 'flashAll', 'action', [p('hue', 'hueWhite', 85, true), p('time', 'ms', 300, true)]),
  def(37, 'brightness', 'action', [p('value', 'byte', 128, true)]),
  def(38, 'keyEffect', 'action', [p('effect', 'effect', 3, true)]),
  def(39, 'keyColor', 'action', [p('hue', 'hue', 0, true), p('saturation', 'byte', 255, true)]),
  def(40, 'sideColor', 'action', [p('hue', 'hue', 0, true), p('saturation', 'byte', 255, true)]),
  def(49, 'speed', 'action', [p('value', 'byte', 128, true)]),
  def(44, 'layer', 'action', [p('layer', 'layer', 1, true), p('how', 'layerHow', 2, true)]),
  def(45, 'mode', 'action', [p('mode', 'mode', 0, true)]),
  def(46, 'gamepad', 'action', [p('how', 'switchHow', 2, true)]),
  def(42, 'setVar', 'action', [p('variable', 'variable', 0), p('value', 'number', 0, true)]),
  def(43, 'addVar', 'action', [p('variable', 'variable', 0), p('value', 'number', 1, true)]),
  def(48, 'run', 'action', [p('routine', 'routine', 0, true)]),
  def(51, 'lock', 'action'),
  def(47, 'stop', 'action'),

  def(64, 'compare', 'condition', [p('a', 'number', 0, true), p('op', 'compare', 0), p('b', 'number', 0, true)]),
  def(65, 'chance', 'condition', [p('percent', 'percent', 50, true)]),

  def(96, 'keyDepthValue', 'sensor', [p('key', 'key', 0, true)]),
  def(97, 'keyDown', 'sensor', [p('key', 'key', 0, true)]),
  def(98, 'layerActive', 'sensor', [p('layer', 'layer', 1, true)]),
  def(99, 'currentMode', 'sensor'),
  def(100, 'uptime', 'sensor'),
  def(101, 'idleTime', 'sensor'),
  def(102, 'typingSpeed', 'sensor'),
  def(103, 'lockState', 'sensor', [p('lock', 'lock', 1, true)]),
  def(104, 'currentBrightness', 'sensor'),
  def(109, 'currentEffect', 'sensor'),
  def(107, 'gamepadOn', 'sensor'),
  def(105, 'variable', 'sensor', [p('variable', 'variable', 0, true)]),
  def(106, 'random', 'sensor', [p('max', 'number', 100, true)]),
  def(108, 'math', 'sensor', [p('a', 'number', 0, true), p('op', 'math', 0), p('b', 'number', 0, true)]),
]

const BY_TYPE = new Map(ROUTINE_NODE_TYPES.map((t) => [t.type, t]))
export const nodeType = (type: number): NodeTypeDef | undefined => BY_TYPE.get(type)

/** A node as stored: flow links and sensor references are node indices. */
export interface RoutineNode {
  type: number
  /** Next node, or null (end). */
  next: number | null
  /** Conditions: where to go when false. */
  alt: number | null
  /** Per argument: a constant, or `{ ref }` the index of a sensor node. */
  args: (number | { ref: number })[]
  x: number
  y: number
}

export interface Routine {
  name: string
  enabled: boolean
  /** Node 0 is the trigger. */
  nodes: RoutineNode[]
}

export interface RoutineSummary {
  name: string
  enabled: boolean
  nodeCount: number
}

export interface RoutineStatus {
  /** Bit i: routine i is running. */
  running: number
  /** Safe mode: routines don't run. */
  disabled: boolean
  vars: number[]
}

const NONE = 0xff
const i16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v))) & 0xffff
const s16 = (v: number) => (v & 0x8000 ? v - 0x10000 : v)

export function encodeNode(n: RoutineNode): number[] {
  let refs = 0
  const raw = [0, 1, 2].map((k) => {
    const a = n.args[k] ?? 0
    if (typeof a === 'object') {
      refs |= 1 << k
      return a.ref
    }
    return a
  })
  const x = Math.max(0, Math.min(255, Math.round(n.x / ROUTINE_GRID)))
  const y = Math.max(0, Math.min(255, Math.round(n.y / ROUTINE_GRID)))
  const a = i16(raw[0])
  const b = i16(raw[1])
  const c = i16(raw[2])
  return [n.type, n.next ?? NONE, n.alt ?? NONE, refs, a & 0xff, a >> 8, b & 0xff, b >> 8, c & 0xff, c >> 8, x, y]
}

export function decodeNode(b: ArrayLike<number>, o = 0): RoutineNode {
  const refs = b[o + 3]
  const raw = [0, 1, 2].map((k) => b[o + 4 + 2 * k] | (b[o + 5 + 2 * k] << 8))
  return {
    type: b[o],
    next: b[o + 1] === NONE ? null : b[o + 1],
    alt: b[o + 2] === NONE ? null : b[o + 2],
    args: raw.map((v, k) => (refs & (1 << k) ? { ref: v } : s16(v))),
    x: b[o + 10] * ROUTINE_GRID,
    y: b[o + 11] * ROUTINE_GRID,
  }
}
