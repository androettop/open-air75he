import { nodeType } from '@open-air75he/protocol'
import type { EdNode } from '../../app/routineModel'

/** Node card measures (px, before zoom). Ports are placed from these, without measuring the DOM. */
export const NODE_W = 212
export const HEAD_H = 30
export const ROW_H = 24
export const PAD = 6

export const CATEGORY_COLORS = { trigger: '#d97706', action: '#3e8ed0', condition: '#8e4ec6', sensor: '#2f9e8f' } as const

export function nodeRows(n: EdNode): number {
  const d = nodeType(n.type)
  const params = d?.params.length ?? 0
  return params + (d?.category === 'condition' ? 2 : 0)
}

export function nodeHeight(n: EdNode) {
  const rows = nodeRows(n)
  return HEAD_H + (rows > 0 ? PAD * 2 + rows * ROW_H : 0)
}

const rowY = (i: number) => HEAD_H + PAD + i * ROW_H + ROW_H / 2

/** Where an outgoing link leaves the node: `next`, a condition's `alt`, or a sensor's value. */
export function outPort(n: EdNode, port: 'next' | 'alt' | 'value'): { x: number; y: number } {
  const d = nodeType(n.type)
  if (d?.category === 'condition') {
    const params = d.params.length
    return { x: n.x + NODE_W, y: n.y + rowY(params + (port === 'alt' ? 1 : 0)) }
  }
  return { x: n.x + NODE_W, y: n.y + HEAD_H / 2 }
}

/** Where the flow enters a node. */
export const inPort = (n: EdNode) => ({ x: n.x, y: n.y + HEAD_H / 2 })

/** Where a sensor's value enters parameter `k`. */
export const paramPort = (n: EdNode, k: number) => ({ x: n.x, y: n.y + rowY(k) })

/**
 * Link from an output (a) to an input (b). Forward links are an S curve; links going back (loops,
 * a sensor feeding a node on its left) loop around below both ends instead of crossing the nodes.
 */
export function linkPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  if (b.x >= a.x + 24) {
    const dx = Math.max(40, (b.x - a.x) / 2)
    return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`
  }
  const below = Math.max(a.y, b.y) + 70
  return `M${a.x},${a.y} C${a.x + 90},${a.y} ${a.x + 90},${below} ${a.x},${below} L${b.x},${below} C${b.x - 90},${below} ${b.x - 90},${b.y} ${b.x},${b.y}`
}
