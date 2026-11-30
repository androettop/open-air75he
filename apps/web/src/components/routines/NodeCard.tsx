import { memo, useContext } from 'react'
import { Box, HStack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuBolt, LuGitBranch, LuPlay, LuRadar } from 'react-icons/lu'
import { nodeType, type NodeCategory } from '@open-air75he/protocol'
import type { EdNode } from '../../app/routineModel'
import { formatArg, hueColor } from './format'
import { FormatContext, LiveSensorsContext, LiveVarsContext } from './formatContext'
import { CATEGORY_COLORS, HEAD_H, NODE_W, PAD, ROW_H, nodeHeight } from './layout'


/** Node types whose `variable` parameter (first) names a variable: set, add, read. */
const VAR_NODES = new Set([42, 43, 105])

/** The variable's value right now, in the node's header. Only these re-render when values change. */
function LiveVar({ index }: { index: number }) {
  const { t } = useTranslation()
  const vars = useContext(LiveVarsContext)
  const v = vars?.[index]
  if (v === undefined) return null
  return (
    <Text ml="auto" px="1.5" rounded="sm" bg="blackAlpha.300" fontSize="2xs" fontFamily="mono" fontWeight="600" flexShrink={0} title={t('routines.liveValue')}>
      = {v}
    </Text>
  )
}

/** A sensor's value right now, in the node's header. */
function LiveSensor({ id }: { id: string }) {
  const { t } = useTranslation()
  const v = useContext(LiveSensorsContext)?.get(id)
  if (v === undefined) return null
  return (
    <Text ml="auto" px="1.5" rounded="sm" bg="blackAlpha.300" fontSize="2xs" fontFamily="mono" fontWeight="600" flexShrink={0} title={t('routines.liveValue')}>
      = {v}
    </Text>
  )
}

/** Sensors whose value is worth showing (a random number changes on every read). */
const PEEKABLE = (type: number) => type >= 96 && type <= 108 && type !== 105 && type !== 106

/** Title bar (drag handle), with the live value on variable and sensor nodes. */
function NodeHeader({ node, color, Icon, label }: { node: EdNode; color: string; Icon: typeof LuBolt; label: string }) {
  const variable = VAR_NODES.has(node.type) && typeof node.args[0] === 'number' ? node.args[0] : null
  return (
    <HStack data-drag={node.id} h={`${HEAD_H}px`} px="2.5" gap="1.5" roundedTop="lg" cursor="grab" color="white" style={{ background: color }}>
      <Icon size="13" />
      <Text fontSize="xs" fontWeight="700" truncate>
        {label}
      </Text>
      {variable !== null && <LiveVar index={variable} />}
      {PEEKABLE(node.type) && <LiveSensor id={node.id} />}
    </HStack>
  )
}

const ICONS: Record<NodeCategory, typeof LuBolt> = { trigger: LuBolt, action: LuPlay, condition: LuGitBranch, sensor: LuRadar }

/** A port dot. `data-*` attributes let the canvas find drag sources and drop targets. */
function Port({ color, side, top, data }: { color: string; side: 'left' | 'right'; top: number; data: Record<string, string> }) {
  return (
    <chakra.span
      {...data}
      position="absolute"
      boxSize="12px"
      rounded="full"
      borderWidth="2px"
      bg="surface.raised"
      cursor="crosshair"
      zIndex="1"
      _hover={{ transform: 'scale(1.3)' }}
      style={{ top: top - 6, [side]: -6, borderColor: color }}
    />
  )
}

export interface NodeCardProps {
  node: EdNode
  selected: boolean
  /** Not reached from the trigger: drawn faded. */
  dim: boolean
  /** Offset while being dragged. */
  dx: number
  dy: number
}

/** A node on the canvas: header (category color, name), one row per parameter, and its ports. */
export const NodeCard = memo(function NodeCard({ node, selected, dim, dx, dy }: NodeCardProps) {
  const { t } = useTranslation()
  const fmt = useContext(FormatContext)
  const def = nodeType(node.type)
  if (!def || !fmt) return null
  const color = CATEGORY_COLORS[def.category]
  const Icon = ICONS[def.category]
  const flowIn = def.category === 'action' || def.category === 'condition'
  const valueOut = def.category === 'sensor'
  return (
    <Box
      data-node={node.id}
      data-drop="node"
      position="absolute"
      rounded="lg"
      borderWidth={selected ? '2px' : '1px'}
      bg="surface.raised"
      boxShadow={selected ? 'lg' : 'sm'}
      opacity={dim ? 0.55 : 1}
      style={{ left: node.x + dx, top: node.y + dy, width: NODE_W, height: nodeHeight(node), borderColor: selected ? color : undefined }}
    >
      <NodeHeader node={node} color={color} Icon={Icon} label={t(`routines.nodes.${def.id}`)} />
      <Box px="2.5" style={{ paddingTop: def.params.length ? PAD : 0 }}>
        {def.params.map((p, k) => {
          const a = node.args[k] ?? p.default
          const linked = typeof a === 'object'
          const swatch = linked ? null : hueColor(p.kind, a)
          return (
            <HStack key={p.id} h={`${ROW_H}px`} gap="1.5" fontSize="xs" justify="space-between" minW="0">
              <Text color="ink.muted" truncate flexShrink={0} maxW="45%">
                {t(`routines.params.${p.id}`)}
              </Text>
              <HStack gap="1" minW="0" color={linked ? CATEGORY_COLORS.sensor : 'ink.strong'} fontWeight="500">
                {swatch && <Box boxSize="2.5" rounded="full" flexShrink={0} borderWidth="1px" borderColor="line.strong" style={{ background: swatch }} />}
                <Text truncate>{linked ? `← ${t('routines.sensorValue')}` : formatArg(p.kind, a, fmt)}</Text>
              </HStack>
            </HStack>
          )
        })}
        {def.category === 'condition' && (
          <>
            <HStack h={`${ROW_H}px`} justify="flex-end" fontSize="xs" fontWeight="600" color="green.500">
              {t('routines.yes')}
            </HStack>
            <HStack h={`${ROW_H}px`} justify="flex-end" fontSize="xs" fontWeight="600" color="red.500">
              {t('routines.no')}
            </HStack>
          </>
        )}
      </Box>
      {flowIn && <Port color={color} side="left" top={HEAD_H / 2} data={{ 'data-drop': 'in', 'data-node': node.id }} />}
      {def.params.map((p, k) =>
        p.input ? <Port key={p.id} color={CATEGORY_COLORS.sensor} side="left" top={HEAD_H + PAD + k * ROW_H + ROW_H / 2} data={{ 'data-drop': 'param', 'data-node': node.id, 'data-param': String(k) }} /> : null,
      )}
      {def.category === 'condition' ? (
        <>
          <Port color="#46a758" side="right" top={HEAD_H + PAD + def.params.length * ROW_H + ROW_H / 2} data={{ 'data-out': 'next', 'data-node': node.id }} />
          <Port color="#e5484d" side="right" top={HEAD_H + PAD + (def.params.length + 1) * ROW_H + ROW_H / 2} data={{ 'data-out': 'alt', 'data-node': node.id }} />
        </>
      ) : (
        <Port color={valueOut ? CATEGORY_COLORS.sensor : color} side="right" top={HEAD_H / 2} data={{ 'data-out': valueOut ? 'value' : 'next', 'data-node': node.id }} />
      )}
    </Box>
  )
})
