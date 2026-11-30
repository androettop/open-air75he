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

/** Snaps to the grid. Positions may go negative while editing; `toRoutine` shifts them back. */
export const snap = (v: number) => Math.round(v / ROUTINE_GRID) * ROUTINE_GRID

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
  // Stored positions are 0..255 grid units: move the whole graph so its top-left node is at 0.
  const minX = Math.min(0, ...r.nodes.map((n) => n.x))
  const minY = Math.min(0, ...r.nodes.map((n) => n.y))
  const pos = (v: number, min: number) => Math.max(0, Math.min(255 * ROUTINE_GRID, v - min))
  const nodes: RoutineNode[] = r.nodes.slice(0, ROUTINE_MAX_NODES).map((n) => ({
    type: n.type,
    next: at(n.next),
    alt: at(n.alt),
    args: n.args.map((a) => (typeof a === 'object' ? (index.has(a.ref) ? { ref: index.get(a.ref) as number } : 0) : a)),
    x: pos(n.x, minX),
    y: pos(n.y, minY),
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

export type TemplateCategory = 'lights' | 'notify' | 'productivity' | 'gaming' | 'fun'

export interface TemplateDef {
  category: TemplateCategory
  /** Builds the routine (`name`: its stored name, ≤ 12 characters). */
  build: (name: string) => EdRoutine
}

type Spec = Parameters<typeof build>[1]
const tpl = (category: TemplateCategory, spec: () => Spec): TemplateDef => ({ category, build: (name) => build(name, spec()) })

// Hues (0–255) and keycodes used by the templates.
const RED = 0
const AMBER = 21
const YELLOW = 43
const GREEN = 85
const BLUE = 170
const PURPLE = 192
const WHITE = -1
const KC = { gameMode: 0x2400, nextEffect: 0x2105, printScreen: 0x46, mute: 0x10e2, playPause: 0x10cd, nextTrack: 0x10b5, capsLock: 0x39, f: 0x09, click: 0x2700 }

/** Ready-made routines, by category. Columns are 14 grid units apart; sensors go on a lower row. */
export const TEMPLATES = {
  // Lights
  typingColor: tpl('lights', () => [
    { key: 't', type: 10, args: [2], next: 'color', x: 2, y: 4 },
    { key: 'color', type: 39, args: ['hue', 255], x: 44, y: 4 },
    { key: 'kpm', type: 102, x: 2, y: 14 },
    { key: 'inv', type: 108, args: [BLUE, 1, 'kpm'], x: 16, y: 14 },
    { key: 'hue', type: 108, args: ['inv', 6, 0], x: 30, y: 14 },
  ]),
  randomColor: tpl('lights', () => [
    { key: 't', type: 10, args: [10], next: 'color', x: 2, y: 4 },
    { key: 'color', type: 39, args: ['rnd', 255], x: 16, y: 4 },
    { key: 'rnd', type: 106, args: [256], x: 2, y: 14 },
  ]),
  effectCycle: tpl('lights', () => [
    { key: 't', type: 10, args: [300], next: 'next', x: 2, y: 4 },
    { key: 'next', type: 32, args: [KC.nextEffect], x: 16, y: 4 },
  ]),
  bootGreeting: tpl('lights', () => [
    { key: 't', type: 9, next: 'r', x: 2, y: 4 },
    { key: 'r', type: 50, args: [RED, 250], next: 'w1', x: 16, y: 4 },
    { key: 'w1', type: 35, args: [250], next: 'g', x: 30, y: 4 },
    { key: 'g', type: 50, args: [GREEN, 250], next: 'w2', x: 44, y: 4 },
    { key: 'w2', type: 35, args: [250], next: 'b', x: 58, y: 4 },
    { key: 'b', type: 50, args: [BLUE, 250], x: 72, y: 4 },
  ]),
  enterBars: tpl('lights', () => [
    { key: 't', type: 1, args: [k('Enter')], next: 'side', x: 2, y: 4 },
    { key: 'side', type: 40, args: ['rnd', 255], x: 16, y: 4 },
    { key: 'rnd', type: 106, args: [256], x: 2, y: 14 },
  ]),
  analogBrightness: tpl('lights', () => [
    { key: 't', type: 1, args: [k('Right Ctrl')], next: 'set', x: 2, y: 4 },
    { key: 'depth', type: 96, args: [k('Right Ctrl')], x: 2, y: 14 },
    { key: 'scale', type: 108, args: ['depth', 2, 2], x: 16, y: 14 },
    { key: 'set', type: 37, args: ['scale'], next: 'wait', x: 30, y: 4 },
    { key: 'wait', type: 35, args: [40], next: 'if', x: 44, y: 4 },
    { key: 'down', type: 97, args: [k('Right Ctrl')], x: 44, y: 14 },
    { key: 'if', type: 64, args: ['down', 0, 1], next: 'set', x: 58, y: 4 },
  ]),
  layerColor: tpl('lights', () => [
    { key: 't', type: 6, args: [1], next: 'blue', x: 2, y: 4 },
    { key: 'blue', type: 40, args: [BLUE, 255], next: 'wait', x: 16, y: 4 },
    { key: 'wait', type: 35, args: [100], next: 'if', x: 30, y: 4 },
    { key: 'on', type: 98, args: [1], x: 30, y: 14 },
    { key: 'if', type: 64, args: ['on', 0, 1], next: 'wait', alt: 'back', x: 44, y: 4 },
    { key: 'back', type: 40, args: [GREEN, 255], x: 58, y: 4 },
  ]),

  // Notifications
  capsIndicator: tpl('notify', () => [
    { key: 't', type: 13, args: [1, 1], next: 'flash', x: 2, y: 4 },
    { key: 'flash', type: 41, args: [k('CapsLock'), RED, 400], next: 'wait', x: 16, y: 4 },
    { key: 'wait', type: 35, args: [800], next: 'if', x: 30, y: 4 },
    { key: 'caps', type: 103, args: [1], x: 30, y: 14 },
    { key: 'if', type: 64, args: ['caps', 0, 1], next: 'flash', x: 44, y: 4 },
  ]),
  capsWarning: tpl('notify', () => [
    { key: 't', type: 13, args: [1, 1], next: 'a', x: 2, y: 4 },
    { key: 'a', type: 50, args: [RED, 150], next: 'w', x: 16, y: 4 },
    { key: 'w', type: 35, args: [300], next: 'b', x: 30, y: 4 },
    { key: 'b', type: 50, args: [RED, 150], x: 44, y: 4 },
  ]),
  numLockFlash: tpl('notify', () => [
    { key: 't', type: 13, args: [0, 1], next: 'flash', x: 2, y: 4 },
    { key: 'flash', type: 50, args: [GREEN, 300], x: 16, y: 4 },
  ]),
  layerFlash: tpl('notify', () => [
    { key: 't', type: 6, args: [1], next: 'flash', x: 2, y: 4 },
    { key: 'flash', type: 50, args: [150, 200], x: 16, y: 4 },
  ]),
  modeColor: tpl('notify', () => [
    { key: 't', type: 8, args: [-1], next: 'flash', x: 2, y: 4 },
    { key: 'mode', type: 99, x: 2, y: 14 },
    { key: 'hue', type: 108, args: ['mode', 2, 64], x: 16, y: 14 },
    { key: 'flash', type: 50, args: ['hue', 400], x: 30, y: 4 },
  ]),
  heartbeat: tpl('notify', () => [
    { key: 't', type: 10, args: [5], next: 'beat', x: 2, y: 4 },
    { key: 'beat', type: 41, args: [k('Esc'), GREEN, 120], x: 16, y: 4 },
  ]),
  wakeFlash: tpl('notify', () => [
    { key: 't', type: 12, args: [60], next: 'flash', x: 2, y: 4 },
    { key: 'flash', type: 50, args: [WHITE, 150], x: 16, y: 4 },
  ]),

  // Productivity
  pomodoro: tpl('productivity', () => [
    { key: 't', type: 10, args: [1500], next: 'a', x: 2, y: 4 },
    { key: 'a', type: 50, args: [RED, 800], next: 'w1', x: 16, y: 4 },
    { key: 'w1', type: 35, args: [400], next: 'b', x: 30, y: 4 },
    { key: 'b', type: 50, args: [RED, 800], next: 'w2', x: 44, y: 4 },
    { key: 'w2', type: 35, args: [400], next: 'c', x: 58, y: 4 },
    { key: 'c', type: 50, args: [RED, 800], x: 72, y: 4 },
  ]),
  breakReminder: tpl('productivity', () => [
    { key: 't', type: 10, args: [3600], next: 'flash', x: 2, y: 4 },
    { key: 'flash', type: 50, args: [AMBER, 2000], x: 16, y: 4 },
  ]),
  dimWhenIdle: tpl('productivity', () => [
    { key: 't', type: 11, args: [300], next: 'save', x: 2, y: 4 },
    { key: 'bright', type: 104, x: 2, y: 12 },
    { key: 'save', type: 42, args: [0, 'bright'], next: 'dim', x: 16, y: 4 },
    { key: 'dim', type: 37, args: [8], next: 'wait', x: 30, y: 4 },
    { key: 'wait', type: 35, args: [200], next: 'if', x: 44, y: 4 },
    { key: 'idle', type: 101, x: 44, y: 14 },
    { key: 'if', type: 64, args: ['idle', 2, 2], next: 'restore', alt: 'wait', x: 58, y: 4 },
    { key: 'var', type: 105, args: [0], x: 58, y: 16 },
    { key: 'restore', type: 37, args: ['var'], x: 72, y: 4 },
  ]),
  sleepWhenIdle: tpl('productivity', () => [
    { key: 't', type: 11, args: [900], next: 'save', x: 2, y: 4 },
    { key: 'bright', type: 104, x: 2, y: 12 },
    { key: 'save', type: 42, args: [1, 'bright'], next: 'off', x: 16, y: 4 },
    { key: 'off', type: 37, args: [0], next: 'wait', x: 30, y: 4 },
    { key: 'wait', type: 35, args: [200], next: 'if', x: 44, y: 4 },
    { key: 'idle', type: 101, x: 44, y: 14 },
    { key: 'if', type: 64, args: ['idle', 2, 2], next: 'restore', alt: 'wait', x: 58, y: 4 },
    { key: 'var', type: 105, args: [1], x: 58, y: 16 },
    { key: 'restore', type: 37, args: ['var'], x: 72, y: 4 },
  ]),
  doubleShiftCaps: tpl('productivity', () => [
    { key: 't', type: 14, args: [k('Left Shift'), 300], next: 'caps', x: 2, y: 4 },
    { key: 'caps', type: 32, args: [KC.capsLock], x: 16, y: 4 },
  ]),
  bothShiftsPrint: tpl('productivity', () => [
    { key: 't', type: 5, args: [k('Left Shift'), k('Right Shift')], next: 'print', x: 2, y: 4 },
    { key: 'print', type: 32, args: [KC.printScreen], x: 16, y: 4 },
  ]),
  doubleCtrlMute: tpl('productivity', () => [
    { key: 't', type: 14, args: [k('Right Ctrl'), 300], next: 'mute', x: 2, y: 4 },
    { key: 'mute', type: 32, args: [KC.mute], x: 16, y: 4 },
  ]),
  doubleShiftPlay: tpl('productivity', () => [
    { key: 't', type: 14, args: [k('Right Shift'), 300], next: 'play', x: 2, y: 4 },
    { key: 'play', type: 32, args: [KC.playPause], x: 16, y: 4 },
  ]),
  holdNextTrack: tpl('productivity', () => [
    { key: 't', type: 3, args: [k('\\'), 800], next: 'next', x: 2, y: 4 },
    { key: 'next', type: 32, args: [KC.nextTrack], x: 16, y: 4 },
  ]),
  enterCounter: tpl('productivity', () => [
    { key: 't', type: 1, args: [k('Enter')], next: 'add', x: 2, y: 4 },
    { key: 'add', type: 43, args: [2, 1], next: 'if', x: 16, y: 4 },
    { key: 'count', type: 105, args: [2], x: 16, y: 14 },
    { key: 'if', type: 64, args: ['count', 5, 100], next: 'party', x: 30, y: 4 },
    { key: 'party', type: 50, args: [YELLOW, 600], next: 'reset', x: 44, y: 4 },
    { key: 'reset', type: 42, args: [2, 0], x: 58, y: 4 },
  ]),
  autoLock: tpl('productivity', () => [
    { key: 't', type: 11, args: [1800], next: 'lock', x: 2, y: 4 },
    { key: 'lock', type: 51, x: 16, y: 4 },
  ]),
  typingStreak: tpl('productivity', () => [
    { key: 't', type: 10, args: [60], next: 'if', x: 2, y: 4 },
    { key: 'kpm', type: 102, x: 2, y: 14 },
    { key: 'if', type: 64, args: ['kpm', 3, 250], next: 'flash', x: 16, y: 4 },
    { key: 'flash', type: 50, args: [GREEN, 400], x: 30, y: 4 },
  ]),

  // Gaming
  holdEscGame: tpl('gaming', () => [
    { key: 't', type: 3, args: [k('Esc'), 1000], next: 'game', x: 2, y: 4 },
    { key: 'game', type: 32, args: [KC.gameMode], next: 'flash', x: 16, y: 4 },
    { key: 'flash', type: 50, args: [GREEN, 250], x: 30, y: 4 },
  ]),
  doubleEscGame: tpl('gaming', () => [
    { key: 't', type: 14, args: [k('Esc'), 300], next: 'game', x: 2, y: 4 },
    { key: 'game', type: 32, args: [KC.gameMode], next: 'flash', x: 16, y: 4 },
    { key: 'flash', type: 50, args: [PURPLE, 200], x: 30, y: 4 },
  ]),
  autoClicker: tpl('gaming', () => [
    { key: 't', type: 3, args: [k('Right Alt'), 300], next: 'click', x: 2, y: 4 },
    { key: 'click', type: 32, args: [KC.click], next: 'wait', x: 16, y: 4 },
    { key: 'wait', type: 35, args: [40], next: 'if', x: 30, y: 4 },
    { key: 'down', type: 97, args: [k('Right Alt')], x: 30, y: 14 },
    { key: 'if', type: 64, args: ['down', 0, 1], next: 'click', x: 44, y: 4 },
  ]),
  rapidFire: tpl('gaming', () => [
    { key: 't', type: 3, args: [k('F'), 300], next: 'tap', x: 2, y: 4 },
    { key: 'tap', type: 32, args: [KC.f], next: 'wait', x: 16, y: 4 },
    { key: 'wait', type: 35, args: [60], next: 'if', x: 30, y: 4 },
    { key: 'down', type: 97, args: [k('F')], x: 30, y: 14 },
    { key: 'if', type: 64, args: ['down', 0, 1], next: 'tap', x: 44, y: 4 },
  ]),
  gamepadToggle: tpl('gaming', () => [
    { key: 't', type: 3, args: [k('Right Ctrl'), 800], next: 'pad', x: 2, y: 4 },
    { key: 'pad', type: 46, args: [2], next: 'flash', x: 16, y: 4 },
    { key: 'flash', type: 50, args: [PURPLE, 250], x: 30, y: 4 },
  ]),
  fnLock: tpl('gaming', () => [
    { key: 't', type: 14, args: [k('Fn'), 300], next: 'layer', x: 2, y: 4 },
    { key: 'layer', type: 44, args: [1, 2], next: 'flash', x: 16, y: 4 },
    { key: 'flash', type: 50, args: [BLUE, 200], x: 30, y: 4 },
  ]),
  scrollLockGame: tpl('gaming', () => [
    { key: 't', type: 13, args: [2, 1], next: 'game', x: 2, y: 4 },
    { key: 'game', type: 32, args: [KC.gameMode], x: 16, y: 4 },
  ]),

  // Fun
  sparkleSpace: tpl('fun', () => [
    { key: 't', type: 1, args: [k('Space')], next: 'if', x: 2, y: 4 },
    { key: 'if', type: 65, args: [25], next: 'flash', x: 16, y: 4 },
    { key: 'rnd', type: 106, args: [256], x: 16, y: 16 },
    { key: 'flash', type: 41, args: [k('Space'), 'rnd', 300], x: 30, y: 4 },
  ]),
  dice: tpl('fun', () => [
    { key: 't', type: 14, args: [k('Insert'), 300], next: 'show', x: 2, y: 4 },
    { key: 'rnd', type: 106, args: [6], x: 2, y: 14 },
    { key: 'pick', type: 108, args: ['rnd', 0, k('1')], x: 16, y: 14 },
    { key: 'show', type: 41, args: ['pick', WHITE, 1500], x: 30, y: 4 },
  ]),
  fireworks: tpl('fun', () => [
    { key: 't', type: 1, args: [k('Enter')], next: 'a', x: 2, y: 4 },
    { key: 'rnd', type: 106, args: [256], x: 2, y: 14 },
    { key: 'a', type: 50, args: ['rnd', 120], next: 'w', x: 16, y: 4 },
    { key: 'w', type: 35, args: [140], next: 'b', x: 30, y: 4 },
    { key: 'b', type: 50, args: ['rnd', 120], x: 44, y: 4 },
  ]),
  deepPress: tpl('fun', () => [
    { key: 't', type: 4, args: [k('Space'), 95], next: 'flash', x: 2, y: 4 },
    { key: 'flash', type: 41, args: [k('Space'), RED, 200], x: 16, y: 4 },
  ]),
} satisfies Record<string, TemplateDef>

export type TemplateId = keyof typeof TEMPLATES
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[]
export const TEMPLATE_CATEGORIES: TemplateCategory[] = ['lights', 'notify', 'productivity', 'gaming', 'fun']
