import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react'
import { Box, HStack, IconButton, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuScan, LuZoomIn, LuZoomOut } from 'react-icons/lu'
import { nodeType } from '@open-air75he/protocol'
import { makeNode, makesValueCycle, reachable, removeNode, snap, updateNode, type EdRoutine } from '../../app/routineModel'
import { NodeCard } from './NodeCard'
import { CATEGORY_COLORS, NODE_W, inPort, linkPath, nodeHeight, outPort, paramPort } from './layout'

/** MIME type of a node dragged from the palette. */
export const NODE_DRAG_TYPE = 'application/x-open-air75he-node'

export type Selection = { kind: 'node'; id: string } | { kind: 'flow'; from: string; port: 'next' | 'alt' } | { kind: 'value'; to: string; param: number } | null

interface View {
  x: number
  y: number
  scale: number
}

type Gesture =
  | { kind: 'pan'; pointer: number; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'move'; pointer: number; id: string; sx: number; sy: number; dx: number; dy: number }
  | { kind: 'link'; pointer: number; from: string; port: 'next' | 'alt' | 'value'; x: number; y: number }

export interface RoutineCanvasProps {
  routine: EdRoutine
  selection: Selection
  maxNodes: number
  onChange: (r: EdRoutine) => void
  onSelect: (s: Selection) => void
  /** Notified when a node can't be added (full). */
  onFull: () => void
}

const MIN_SCALE = 0.35
const MAX_SCALE = 1.6

/** View that shows every node, centred in a `w` × `h` area. */
function fitView(r: EdRoutine, w: number, h: number): View {
  if (r.nodes.length === 0 || w === 0) return { x: 40, y: 40, scale: 1 }
  const minX = Math.min(...r.nodes.map((n) => n.x))
  const minY = Math.min(...r.nodes.map((n) => n.y))
  const maxX = Math.max(...r.nodes.map((n) => n.x + NODE_W))
  const maxY = Math.max(...r.nodes.map((n) => n.y + nodeHeight(n)))
  const scale = Math.min(1.1, Math.max(MIN_SCALE, Math.min((w - 80) / (maxX - minX), (h - 80) / (maxY - minY))))
  return { scale, x: (w - (maxX - minX) * scale) / 2 - minX * scale, y: (h - (maxY - minY) * scale) / 2 - minY * scale }
}

/**
 * The node editor: drag a node's header to move it, drag from a port to link, drag the background
 * to pan, wheel to zoom, Delete removes the selected node or link. Nodes dropped from the palette
 * are added where they land.
 */
export function RoutineCanvas({ routine, selection, maxNodes, onChange, onSelect, onFull }: RoutineCanvasProps) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ x: 40, y: 40, scale: 1 })
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const fitted = useRef<EdRoutine['nodes'][number]['id'] | null>(null)

  // Fit the view whenever another routine is shown (its trigger has another id).
  const triggerId = routine.nodes[0]?.id ?? null
  useLayoutEffect(() => {
    const el = root.current
    if (!el || fitted.current === triggerId) return
    fitted.current = triggerId
    setView(fitView(routine, el.clientWidth, el.clientHeight))
  }, [triggerId, routine])

  const toCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const r = root.current?.getBoundingClientRect()
      return { x: (clientX - (r?.left ?? 0) - view.x) / view.scale, y: (clientY - (r?.top ?? 0) - view.y) / view.scale }
    },
    [view],
  )

  const live = useMemo(() => reachable(routine), [routine])
  const byId = useMemo(() => new Map(routine.nodes.map((n) => [n.id, n])), [routine])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    // No text selection or native drag while moving, linking or panning; keep keyboard focus here.
    e.preventDefault()
    root.current?.focus({ preventScroll: true })
    const target = e.target as HTMLElement
    const out = target.closest<HTMLElement>('[data-out]')
    const drag = target.closest<HTMLElement>('[data-drag]')
    const card = target.closest<HTMLElement>('[data-node]')
    e.currentTarget.setPointerCapture(e.pointerId)
    if (out?.dataset.node) {
      const p = toCanvas(e.clientX, e.clientY)
      setGesture({ kind: 'link', pointer: e.pointerId, from: out.dataset.node, port: out.dataset.out as 'next' | 'alt' | 'value', x: p.x, y: p.y })
      return
    }
    if (drag?.dataset.drag) {
      onSelect({ kind: 'node', id: drag.dataset.drag })
      setGesture({ kind: 'move', pointer: e.pointerId, id: drag.dataset.drag, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0 })
      return
    }
    if (card?.dataset.node) {
      onSelect({ kind: 'node', id: card.dataset.node })
      return
    }
    onSelect(null)
    setGesture({ kind: 'pan', pointer: e.pointerId, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y })
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!gesture || gesture.pointer !== e.pointerId) return
    if (gesture.kind === 'pan') setView((v) => ({ ...v, x: gesture.vx + e.clientX - gesture.sx, y: gesture.vy + e.clientY - gesture.sy }))
    else if (gesture.kind === 'move') setGesture({ ...gesture, dx: (e.clientX - gesture.sx) / view.scale, dy: (e.clientY - gesture.sy) / view.scale })
    else setGesture({ ...gesture, ...toCanvas(e.clientX, e.clientY) })
  }

  /** Links the dragged port to whatever is under the pointer, if it makes sense. */
  const link = (g: Extract<Gesture, { kind: 'link' }>, el: Element | null) => {
    const drop = el?.closest<HTMLElement>('[data-drop]')
    const to = drop?.dataset.node
    if (!drop || !to || to === g.from) return
    const target = byId.get(to)
    const def = target ? nodeType(target.type) : undefined
    if (!target || !def) return
    if (g.port === 'value') {
      const k = drop.dataset.drop === 'param' ? Number(drop.dataset.param) : def.params.findIndex((p) => p.input)
      if (k < 0 || !def.params[k]?.input || makesValueCycle(routine, g.from, to)) return
      onChange(updateNode(routine, to, (n) => ({ ...n, args: n.args.map((a, i) => (i === k ? { ref: g.from } : a)) })))
      onSelect({ kind: 'value', to, param: k })
      return
    }
    if (def.category !== 'action' && def.category !== 'condition') return
    onChange(updateNode(routine, g.from, (n) => ({ ...n, [g.port]: to })))
    onSelect({ kind: 'flow', from: g.from, port: g.port })
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!gesture || gesture.pointer !== e.pointerId) return
    if (gesture.kind === 'move' && (gesture.dx !== 0 || gesture.dy !== 0)) {
      onChange(updateNode(routine, gesture.id, (n) => ({ ...n, x: snap(n.x + gesture.dx), y: snap(n.y + gesture.dy) })))
    } else if (gesture.kind === 'link') {
      link(gesture, document.elementFromPoint(e.clientX, e.clientY))
    }
    setGesture(null)
  }

  const zoomBy = (factor: number, cx?: number, cy?: number) =>
    setView((v) => {
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor))
      const el = root.current
      const px = cx ?? (el?.clientWidth ?? 0) / 2
      const py = cy ?? (el?.clientHeight ?? 0) / 2
      return { scale, x: px - ((px - v.x) * scale) / v.scale, y: py - ((py - v.y) * scale) / v.scale }
    })

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const r = root.current?.getBoundingClientRect()
    zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0))
  }

  // The browser would scroll the page on wheel: block it on the canvas (needs a non-passive listener).
  useEffect(() => {
    const el = root.current
    if (!el) return
    const block = (e: globalThis.WheelEvent) => e.preventDefault()
    el.addEventListener('wheel', block, { passive: false })
    return () => el.removeEventListener('wheel', block)
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    if (!selection) return
    e.preventDefault()
    if (selection.kind === 'node') onChange(removeNode(routine, selection.id))
    else if (selection.kind === 'flow') onChange(updateNode(routine, selection.from, (n) => ({ ...n, [selection.port]: null })))
    else
      onChange(
        updateNode(routine, selection.to, (n) => ({ ...n, args: n.args.map((a, i) => (i === selection.param ? (nodeType(n.type)?.params[i]?.default ?? 0) : a)) })),
      )
    onSelect(null)
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const type = Number(e.dataTransfer.getData(NODE_DRAG_TYPE))
    if (!type) return
    e.preventDefault()
    if (routine.nodes.length >= maxNodes) {
      onFull()
      return
    }
    const p = toCanvas(e.clientX, e.clientY)
    const node = makeNode(type, p.x - NODE_W / 2, p.y - 15)
    onChange({ ...routine, nodes: [...routine.nodes, node] })
    onSelect({ kind: 'node', id: node.id })
  }

  const moved = (id: string) => (gesture?.kind === 'move' && gesture.id === id ? { dx: gesture.dx, dy: gesture.dy } : { dx: 0, dy: 0 })
  const shift = (id: string, p: { x: number; y: number }) => {
    const m = moved(id)
    return { x: p.x + m.dx, y: p.y + m.dy }
  }

  // Links: flow (category color of the source) and values (sensor color, dashed).
  const links = routine.nodes.flatMap((n) => {
    const out: { key: string; d: string; color: string; dashed: boolean; sel: Selection }[] = []
    for (const port of ['next', 'alt'] as const) {
      const to = n[port] ? byId.get(n[port] as string) : undefined
      if (!to) continue
      const color = nodeType(n.type)?.category === 'condition' ? (port === 'next' ? '#46a758' : '#e5484d') : CATEGORY_COLORS[nodeType(n.type)?.category ?? 'action']
      out.push({ key: `${n.id}-${port}`, d: linkPath(shift(n.id, outPort(n, port)), shift(to.id, inPort(to))), color, dashed: false, sel: { kind: 'flow', from: n.id, port } })
    }
    n.args.forEach((a, k) => {
      if (typeof a !== 'object') return
      const src = byId.get(a.ref)
      if (!src) return
      out.push({ key: `${src.id}-${n.id}-${k}`, d: linkPath(shift(src.id, outPort(src, 'value')), shift(n.id, paramPort(n, k))), color: CATEGORY_COLORS.sensor, dashed: true, sel: { kind: 'value', to: n.id, param: k } })
    })
    return out
  })
  const isSel = (s: Selection) => JSON.stringify(s) === JSON.stringify(selection)
  const pending = gesture?.kind === 'link' ? byId.get(gesture.from) : undefined

  return (
    <Box
      ref={root}
      position="absolute"
      inset="0"
      overflow="hidden"
      tabIndex={0}
      outline="none"
      userSelect="none"
      cursor={gesture?.kind === 'pan' ? 'grabbing' : 'default'}
      touchAction="none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setGesture(null)}
      onWheel={onWheel}
      onKeyDown={onKeyDown}
      onDragOver={(e) => e.dataTransfer.types.includes(NODE_DRAG_TYPE) && e.preventDefault()}
      onDrop={onDrop}
      aria-label={t('routines.canvasAria')}
      style={{
        backgroundImage: 'radial-gradient(circle, var(--chakra-colors-line-strong) 1px, transparent 1.2px)',
        backgroundSize: `${16 * view.scale}px ${16 * view.scale}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
    >
      <Box position="absolute" left="0" top="0" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: '0 0' }}>
        <svg width="4200" height="4200" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
          {links.map((l) => (
            <g key={l.key}>
              <path d={l.d} fill="none" stroke={l.color} strokeWidth={isSel(l.sel) ? 3.5 : 2} strokeDasharray={l.dashed ? '6 5' : undefined} opacity={isSel(l.sel) ? 1 : 0.85} />
              {/* Wide invisible stroke: easier to click. */}
              <path
                d={l.d}
                fill="none"
                stroke="transparent"
                strokeWidth="14"
                style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  onSelect(l.sel)
                  root.current?.focus()
                }}
              />
            </g>
          ))}
          {pending && gesture?.kind === 'link' && (
            <path d={linkPath(outPort(pending, gesture.port), gesture)} fill="none" stroke={gesture.port === 'value' ? CATEGORY_COLORS.sensor : '#888'} strokeWidth="2" strokeDasharray="4 4" />
          )}
        </svg>
        {routine.nodes.map((n) => {
          const m = moved(n.id)
          return <NodeCard key={n.id} node={n} selected={selection?.kind === 'node' && selection.id === n.id} dim={!live.has(n.id)} dx={m.dx} dy={m.dy} />
        })}
      </Box>
      <HStack position="absolute" right="3" bottom="3" gap="1" bg="surface.raised" rounded="md" borderWidth="1px" borderColor="line.subtle" p="0.5" onPointerDown={(e) => e.stopPropagation()}>
        <IconButton size="xs" variant="ghost" aria-label={t('routines.zoomOut')} title={t('routines.zoomOut')} onClick={() => zoomBy(1 / 1.2)}>
          <LuZoomOut />
        </IconButton>
        <Text fontSize="xs" fontFamily="mono" color="ink.muted" w="10" textAlign="center">
          {Math.round(view.scale * 100)}%
        </Text>
        <IconButton size="xs" variant="ghost" aria-label={t('routines.zoomIn')} title={t('routines.zoomIn')} onClick={() => zoomBy(1.2)}>
          <LuZoomIn />
        </IconButton>
        <IconButton
          size="xs"
          variant="ghost"
          aria-label={t('routines.fit')}
          title={t('routines.fit')}
          onClick={() => {
            const el = root.current
            if (el) setView(fitView(routine, el.clientWidth, el.clientHeight))
          }}
        >
          <LuScan />
        </IconButton>
      </HStack>
      <Text position="absolute" left="3" bottom="3" fontSize="xs" color="ink.faint" pointerEvents="none">
        {t('routines.canvasHint')}
      </Text>
    </Box>
  )
}
