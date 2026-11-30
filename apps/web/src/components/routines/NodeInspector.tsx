import { Box, Button, HStack, NativeSelect, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCopy, LuLink, LuTrash2, LuUnlink } from 'react-icons/lu'
import { ROUTINE_NODE_TYPES, nodeType } from '@open-air75he/protocol'
import { makeNode, makesValueCycle, removeNode, updateNode, type EdNode, type EdRoutine } from '../../app/routineModel'
import { Hint } from '../common/Panel'
import type { FormatCtx } from './format'
import { CATEGORY_COLORS } from './layout'
import { ParamEditor } from './ParamEditor'
import type { Selection } from './RoutineCanvas'

const Title = ({ children }: { children: string }) => (
  <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
    {children}
  </Text>
)

interface Props {
  routine: EdRoutine
  selection: Selection
  fmt: FormatCtx
  maxNodes: number
  onChange: (r: EdRoutine) => void
  onSelect: (s: Selection) => void
}

/** Links a parameter to a sensor node without dragging (or shows which one feeds it). */
function SensorLink({ routine, node, k, onChange }: { routine: EdRoutine; node: EdNode; k: number; onChange: (r: EdRoutine) => void }) {
  const { t } = useTranslation()
  const a = node.args[k]
  const sensors = routine.nodes.filter((n) => nodeType(n.type)?.category === 'sensor' && n.id !== node.id && !makesValueCycle(routine, n.id, node.id))
  const def = nodeType(node.type)?.params[k]
  if (typeof a === 'object') {
    const src = routine.nodes.find((n) => n.id === a.ref)
    return (
      <HStack gap="2" fontSize="xs" color={CATEGORY_COLORS.sensor}>
        <LuLink />
        <Text flex="1" truncate>
          {t('routines.valueFrom', { name: src ? t(`routines.nodes.${nodeType(src.type)?.id}`) : '?' })}
        </Text>
        <Button size="2xs" variant="ghost" onClick={() => onChange(updateNode(routine, node.id, (n) => ({ ...n, args: n.args.map((v, i) => (i === k ? (def?.default ?? 0) : v)) })))}>
          <LuUnlink /> {t('routines.unlink')}
        </Button>
      </HStack>
    )
  }
  if (sensors.length === 0) return null
  return (
    <NativeSelect.Root size="xs">
      <NativeSelect.Field
        value=""
        aria-label={t('routines.useSensor')}
        onChange={(e) => {
          const ref = e.currentTarget.value
          if (ref) onChange(updateNode(routine, node.id, (n) => ({ ...n, args: n.args.map((v, i) => (i === k ? { ref } : v)) })))
        }}
      >
        <option value="">{t('routines.useSensor')}</option>
        {sensors.map((s) => (
          <option key={s.id} value={s.id}>
            {t(`routines.nodes.${nodeType(s.type)?.id}`)}
          </option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  )
}

/** The trigger can't be removed; its kind is changed here instead. */
function TriggerKind({ routine, node, onChange }: { routine: EdRoutine; node: EdNode; onChange: (r: EdRoutine) => void }) {
  const { t } = useTranslation()
  return (
    <NativeSelect.Root size="xs">
      <NativeSelect.Field
        value={node.type}
        aria-label={t('routines.triggerKind')}
        onChange={(e) => {
          const type = Number(e.currentTarget.value)
          onChange(updateNode(routine, node.id, (n) => ({ ...n, type, args: (nodeType(type)?.params ?? []).map((p) => p.default) })))
        }}
      >
        {ROUTINE_NODE_TYPES.filter((d) => d.category === 'trigger').map((d) => (
          <option key={d.type} value={d.type}>
            {t(`routines.nodes.${d.id}`)}
          </option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  )
}

function NodeDetails({ routine, node, fmt, maxNodes, onChange, onSelect }: Props & { node: EdNode }) {
  const { t } = useTranslation()
  const def = nodeType(node.type)
  if (!def) return null
  const isTrigger = routine.nodes[0]?.id === node.id
  const color = CATEGORY_COLORS[def.category]
  const duplicate = () => {
    if (routine.nodes.length >= maxNodes) return
    const copy = { ...makeNode(node.type, node.x + 32, node.y + 32), args: [...node.args] }
    onChange({ ...routine, nodes: [...routine.nodes, copy] })
    onSelect({ kind: 'node', id: copy.id })
  }
  return (
    <Stack gap="3" p="3" h="full" minH="0" overflowY="auto">
      <HStack gap="2">
        <Box boxSize="2.5" rounded="sm" flexShrink={0} style={{ background: color }} />
        <Text fontSize="sm" fontWeight="600" color="ink.strong" flex="1" truncate>
          {t(`routines.nodes.${def.id}`)}
        </Text>
        {!isTrigger && (
          <>
            <Button size="2xs" variant="ghost" onClick={duplicate} disabled={routine.nodes.length >= maxNodes} title={t('routines.duplicate')} aria-label={t('routines.duplicate')}>
              <LuCopy />
            </Button>
            <Button
              size="2xs"
              variant="ghost"
              color="fg.error"
              title={t('routines.deleteNode')}
              aria-label={t('routines.deleteNode')}
              onClick={() => {
                onChange(removeNode(routine, node.id))
                onSelect(null)
              }}
            >
              <LuTrash2 />
            </Button>
          </>
        )}
      </HStack>
      <Hint>{t(`routines.help.${def.id}`)}</Hint>
      {isTrigger && <TriggerKind routine={routine} node={node} onChange={onChange} />}
      {def.params.map((p, k) => {
        const a = node.args[k] ?? p.default
        return (
          <Stack key={p.id} gap="1.5">
            <Text fontSize="xs" color="ink.muted">
              {t(`routines.params.${p.id}`)}
            </Text>
            {typeof a !== 'object' && (
              <ParamEditor param={p} value={a} fmt={fmt} onChange={(v) => onChange(updateNode(routine, node.id, (n) => ({ ...n, args: n.args.map((x, i) => (i === k ? v : x)) })))} />
            )}
            {p.input && <SensorLink routine={routine} node={node} k={k} onChange={onChange} />}
          </Stack>
        )
      })}
    </Stack>
  )
}

/** Edits the selected node or link; with nothing selected, explains how the editor works. */
export function NodeInspector(props: Props) {
  const { t } = useTranslation()
  const { routine, selection, onChange, onSelect } = props
  if (selection?.kind === 'node') {
    const node = routine.nodes.find((n) => n.id === selection.id)
    if (node) return <NodeDetails {...props} node={node} />
  }
  if (selection?.kind === 'flow' || selection?.kind === 'value') {
    const remove = () => {
      if (selection.kind === 'flow') onChange(updateNode(routine, selection.from, (n) => ({ ...n, [selection.port]: null })))
      else onChange(updateNode(routine, selection.to, (n) => ({ ...n, args: n.args.map((a, i) => (i === selection.param ? (nodeType(n.type)?.params[i]?.default ?? 0) : a)) })))
      onSelect(null)
    }
    return (
      <Stack gap="3" p="3">
        <Title>{selection.kind === 'flow' ? t('routines.flowLink') : t('routines.valueLink')}</Title>
        <Hint>{selection.kind === 'flow' ? t('routines.flowLinkHint') : t('routines.valueLinkHint')}</Hint>
        <Button size="xs" variant="outline" alignSelf="flex-start" onClick={remove}>
          <LuUnlink /> {t('routines.removeLink')}
        </Button>
      </Stack>
    )
  }
  return (
    <Stack gap="2" p="3" h="full" overflowY="auto">
      <Title>{t('routines.howTitle')}</Title>
      <Hint>{t('routines.howFlow')}</Hint>
      <Hint>{t('routines.howSensors')}</Hint>
      <Hint>{t('routines.howEdit')}</Hint>
      <Text fontSize="xs" color="ink.faint" mt="auto" fontFamily="mono">
        {t('routines.nodeCount', { count: routine.nodes.length, max: props.maxNodes })}
      </Text>
    </Stack>
  )
}
