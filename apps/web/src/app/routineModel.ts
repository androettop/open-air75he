import { ROUTINE_GRID, ROUTINE_MAX_NODES, nodeType, type NodeCategory, type Routine, type RoutineNode } from '@open-air75he/protocol'
import { keyIndex } from './keys'

/** An argument: a constant, or the id of the sensor node that provides it. */
export type EdArg = number | { ref: string }

/** A node in the editor: links by id (stable while nodes are added and removed). */
export interface EdNode {
  id: string
  type: number
  args: EdArg[]
  next: string | null
  alt: string | null
  x: number
  y: number
}

/** The routine being edited; `nodes[0]` is the trigger. */
export interface EdRoutine {
  name: string
  enabled: boolean
  nodes: EdNode[]
}

let seq = 0
export const newId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`

export const categoryOf = (type: number): NodeCategory => nodeType(type)?.category ?? 'action'

/** Node of `type` at (x, y) with default arguments. */
export function makeNode(type: number, x: number, y: number): EdNode {
  return { id: newId(), type, args: (nodeType(type)?.params ?? []).map((p) => p.default), next: null, alt: null, x: snap(x), y: snap(y) }
}

export const snap = (v: number) => Math.max(0, Math.min(255 * ROUTINE_GRID, Math.round(v / ROUTINE_GRID) * ROUTINE_GRID))

export function emptyRoutine(): EdRoutine {
  return { name: '', enabled: true, nodes: [makeNode(1, 48, 64)] }
}

export function fromRoutine(r: Routine): EdRoutine {
  const ids = r.nodes.map(() => newId())
  const id = (i: number | null) => (i === null || i >= ids.length ? null : ids[i])
  return {
    name: r.name,
    enabled: r.enabled,
    nodes: r.nodes.map((n, i) => ({
      id: ids[i],
      type: n.type,
      args: n.args.map((a) => (typeof a === 'object' ? (id(a.ref) ? { ref: id(a.ref) as string } : 0) : a)),
      next: id(n.next),
      alt: id(n.alt),
      x: n.x,
      y: n.y,
    })),
  }
}

export function toRoutine(r: EdRoutine): Routine {
  const index = new Map(r.nodes.map((n, i) => [n.id, i]))
  const at = (id: string | null) => (id === null ? null : (index.get(id) ?? null))
  const nodes: RoutineNode[] = r.nodes.slice(0, ROUTINE_MAX_NODES).map((n) => ({
    type: n.type,
    next: at(n.next),
    alt: at(n.alt),
    args: n.args.map((a) => (typeof a === 'object' ? (index.has(a.ref) ? { ref: index.get(a.ref) as number } : 0) : a)),
    x: n.x,
    y: n.y,
  }))
  return { name: r.name, enabled: r.enabled, nodes }
}

/** Removes a node and every link to it (the trigger can't be removed). */
export function removeNode(r: EdRoutine, id: string): EdRoutine {
  if (r.nodes[0]?.id === id) return r
  return {
    ...r,
    nodes: r.nodes
      .filter((n) => n.id !== id)
      .map((n) => ({
        ...n,
        next: n.next === id ? null : n.next,
        alt: n.alt === id ? null : n.alt,
        args: n.args.map((a, k) => (typeof a === 'object' && a.ref === id ? (nodeType(n.type)?.params[k]?.default ?? 0) : a)),
      })),
  }
}

export const updateNode = (r: EdRoutine, id: string, f: (n: EdNode) => EdNode): EdRoutine => ({ ...r, nodes: r.nodes.map((n) => (n.id === id ? f(n) : n)) })

/** Nodes the flow can reach from the trigger, plus the sensors they read. */
export function reachable(r: EdRoutine): Set<string> {
  const byId = new Map(r.nodes.map((n) => [n.id, n]))
  const seen = new Set<string>()
  const visit = (id: string | null) => {
    if (id === null || seen.has(id)) return
    const n = byId.get(id)
    if (!n) return
    seen.add(id)
    for (const a of n.args) if (typeof a === 'object') visit(a.ref)
    visit(n.next)
    visit(n.alt)
  }
  visit(r.nodes[0]?.id ?? null)
  return seen
}

/** Would linking `from` → `to` (value) create a loop of sensors? */
export function makesValueCycle(r: EdRoutine, from: string, to: string): boolean {
  const byId = new Map(r.nodes.map((n) => [n.id, n]))
  const stack = [from]
  const seen = new Set<string>()
  while (stack.length) {
    const id = stack.pop() as string
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const a of byId.get(id)?.args ?? []) if (typeof a === 'object') stack.push(a.ref)
  }
  return false
}

// Templates: ready-made routines to start from.

const k = (name: string) => keyIndex(name) ?? 0

/** Builds a routine from nodes listed with local names and links by those names. */
function build(name: string, spec: { key: string; type: number; args?: (number | string)[]; next?: string; alt?: string; x: number; y: number }[]): EdRoutine {
  const ids = new Map(spec.map((s) => [s.key, newId()]))
  return {
    name,
    enabled: true,
    nodes: spec.map((s) => {
      const defs = nodeType(s.type)?.params ?? []
      return {
        id: ids.get(s.key) as string,
        type: s.type,
        args: defs.map((p, i) => {
          const v = s.args?.[i]
          if (typeof v === 'string') return { ref: ids.get(v) as string }
          return v ?? p.default
        }),
        next: s.next ? (ids.get(s.next) ?? null) : null,
        alt: s.alt ? (ids.get(s.alt) ?? null) : null,
        // Template columns are 14 units apart; spread them so links show between nodes.
        x: Math.round((s.x * 18) / 14) * ROUTINE_GRID,
        y: s.y * ROUTINE_GRID,
      }
    }),
  }
}

export type TemplateId = 'capsIndicator' | 'dimWhenIdle' | 'holdEscGame' | 'doubleShiftCaps' | 'typingColor' | 'layerFlash'

export const TEMPLATES: Record<TemplateId, () => EdRoutine> = {
  // While Caps Lock is on, Caps Lock's key blinks red.
  capsIndicator: () =>
    build('Caps', [
      { key: 't', type: 13, args: [1, 1], next: 'flash', x: 2, y: 4 },
      { key: 'flash', type: 41, args: [k('CapsLock'), 0, 400], next: 'wait', x: 16, y: 4 },
      { key: 'wait', type: 35, args: [800], next: 'if', x: 30, y: 4 },
      { key: 'if', type: 64, args: ['caps', 0, 1], next: 'flash', x: 44, y: 4 },
      { key: 'caps', type: 103, args: [1], x: 30, y: 13 },
    ]),
  // Five minutes without typing: dim; any key brings the brightness back.
  dimWhenIdle: () =>
    build('Ahorro', [
      { key: 't', type: 11, args: [300], next: 'save', x: 2, y: 4 },
      { key: 'save', type: 42, args: [0, 'bright'], next: 'dim', x: 16, y: 4 },
      { key: 'bright', type: 104, x: 2, y: 12 },
      { key: 'dim', type: 37, args: [8], next: 'wait', x: 30, y: 4 },
      { key: 'wait', type: 35, args: [200], next: 'if', x: 44, y: 4 },
      { key: 'if', type: 64, args: ['idle', 2, 2], next: 'restore', alt: 'wait', x: 58, y: 4 },
      { key: 'idle', type: 101, x: 44, y: 14 },
      { key: 'restore', type: 37, args: ['var'], x: 72, y: 4 },
      { key: 'var', type: 105, args: [0], x: 58, y: 16 },
    ]),
  // Hold Esc for a second: game mode on/off, with a green flash.
  holdEscGame: () =>
    build('Esc juego', [
      { key: 't', type: 3, args: [k('Esc'), 1000], next: 'game', x: 2, y: 4 },
      { key: 'game', type: 32, args: [0x2400], next: 'flash', x: 16, y: 4 },
      { key: 'flash', type: 50, args: [85, 250], x: 30, y: 4 },
    ]),
  // Double tap Left Shift: Caps Lock.
  doubleShiftCaps: () =>
    build('2×Shift', [
      { key: 't', type: 14, args: [k('Left Shift'), 300], next: 'caps', x: 2, y: 4 },
      { key: 'caps', type: 32, args: [0x39], x: 16, y: 4 },
    ]),
  // Every 2 s the key colour follows the typing speed (blue calm → red fast).
  typingColor: () =>
    build('Velocidad', [
      { key: 't', type: 10, args: [2], next: 'color', x: 2, y: 4 },
      { key: 'color', type: 39, args: ['hue', 255], x: 44, y: 4 },
      { key: 'kpm', type: 102, x: 2, y: 14 },
      { key: 'inv', type: 108, args: [170, 1, 'kpm'], x: 16, y: 14 },
      { key: 'hue', type: 108, args: ['inv', 6, 0], x: 30, y: 14 },
    ]),
  // Layer 1 on: the whole keyboard flashes in its colour.
  layerFlash: () =>
    build('Capa 1', [
      { key: 't', type: 6, args: [1], next: 'flash', x: 2, y: 4 },
      { key: 'flash', type: 50, args: [150, 200], x: 16, y: 4 },
    ]),
}
