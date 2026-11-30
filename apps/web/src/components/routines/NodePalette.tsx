import { Box, HStack, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { ROUTINE_NODE_TYPES, type NodeCategory } from '@open-air75he/protocol'
import { Hint } from '../common/Panel'
import { CATEGORY_COLORS } from './layout'
import { NODE_DRAG_TYPE } from './RoutineCanvas'

const GROUPS: NodeCategory[] = ['trigger', 'action', 'condition', 'sensor']

/**
 * Every node type as a chip: drag one onto the canvas, or click to add it (a trigger replaces the
 * current one).
 */
export function NodePalette({ triggerType, onAdd, onTrigger }: { triggerType: number; onAdd: (type: number) => void; onTrigger: (type: number) => void }) {
  const { t } = useTranslation()
  return (
    <Stack gap="2.5" p="3" h="full" minH="0" overflowY="auto">
      {GROUPS.map((g) => (
        <Stack key={g} gap="1.5">
          <HStack gap="2">
            <Box boxSize="2" rounded="full" style={{ background: CATEGORY_COLORS[g] }} />
            <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
              {t(`routines.categories.${g}`)}
            </Text>
            <Hint>{t(`routines.categoryHints.${g}`)}</Hint>
          </HStack>
          <HStack gap="1.5" wrap="wrap">
            {ROUTINE_NODE_TYPES.filter((d) => d.category === g).map((d) => {
              const current = g === 'trigger' && d.type === triggerType
              return (
                <chakra.button
                  key={d.type}
                  type="button"
                  draggable={g !== 'trigger'}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(NODE_DRAG_TYPE, String(d.type))
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  onClick={() => (g === 'trigger' ? onTrigger(d.type) : onAdd(d.type))}
                  title={t(`routines.help.${d.id}`)}
                  display="inline-flex"
                  alignItems="center"
                  gap="1.5"
                  h="7"
                  px="2.5"
                  rounded="full"
                  fontSize="xs"
                  fontWeight="500"
                  borderWidth="1px"
                  borderColor={current ? undefined : 'line.subtle'}
                  bg={current ? 'surface.hover' : 'transparent'}
                  color="ink.text"
                  cursor={g === 'trigger' ? 'pointer' : 'grab'}
                  _hover={{ bg: 'surface.hover' }}
                  _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
                  style={current ? { borderColor: CATEGORY_COLORS[g] } : undefined}
                >
                  <Box boxSize="1.5" rounded="full" style={{ background: CATEGORY_COLORS[g] }} />
                  {t(`routines.nodes.${d.id}`)}
                </chakra.button>
              )
            })}
          </HStack>
        </Stack>
      ))}
    </Stack>
  )
}
