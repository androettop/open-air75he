import { Box, Button, HStack, Menu, Portal, Stack, Switch, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuLayoutTemplate, LuPlus } from 'react-icons/lu'
import { ROUTINE_SLOTS, type RoutineSummary } from '@open-air75he/protocol'
import { TEMPLATES, type TemplateId } from '../../app/routineModel'

const SLOTS = Array.from({ length: ROUTINE_SLOTS }, (_, i) => i)

export interface RoutineListProps {
  slot: number
  summaries: readonly (RoutineSummary | null)[]
  /** Bit i: routine i running now. */
  running: number
  onSelect: (slot: number) => void
  onToggle: (slot: number, enabled: boolean) => void
  /** Create in the first free slot (from a template or empty). */
  onCreate: (template: TemplateId | null) => void
}

/** The 8 routine slots: name, on/off and whether each is running. */
export function RoutineList({ slot, summaries, running, onSelect, onToggle, onCreate }: RoutineListProps) {
  const { t } = useTranslation()
  const free = summaries.some((s) => s === null)
  return (
    <Stack gap="2" p="3" h="full" minH="0">
      <HStack justify="space-between" minH="6">
        <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
          {t('routines.list')}
        </Text>
        <Menu.Root positioning={{ placement: 'bottom-end' }}>
          <Menu.Trigger asChild>
            <Button size="2xs" variant="ghost" disabled={!free}>
              <LuPlus /> {t('routines.new')}
            </Button>
          </Menu.Trigger>
          <Portal>
            <Menu.Positioner>
              <Menu.Content minW="64">
                <Menu.Item value="empty" onSelect={() => onCreate(null)}>
                  <LuPlus /> {t('routines.empty')}
                </Menu.Item>
                <Menu.Separator />
                <Menu.ItemGroup>
                  <Menu.ItemGroupLabel>
                    <HStack gap="1.5">
                      <LuLayoutTemplate /> {t('routines.templates')}
                    </HStack>
                  </Menu.ItemGroupLabel>
                  {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => (
                    <Menu.Item key={id} value={id} onSelect={() => onCreate(id)} flexDirection="column" alignItems="flex-start" gap="0">
                      <Text fontSize="sm">{t(`routines.template.${id}`)}</Text>
                      <Text fontSize="xs" color="ink.faint">
                        {t(`routines.template.${id}Hint`)}
                      </Text>
                    </Menu.Item>
                  ))}
                </Menu.ItemGroup>
              </Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
      </HStack>
      <Stack gap="0.5" flex="1" minH="0" overflowY="auto" mx="-1.5" role="listbox" aria-label={t('routines.list')}>
        {SLOTS.map((i) => {
          const s = summaries[i] ?? null
          const on = i === slot
          const isRunning = (running & (1 << i)) !== 0
          return (
            <HStack key={i} gap="1" px="1.5" h="9" flexShrink={0} rounded="md" bg={on ? 'surface.hover' : 'transparent'} borderWidth="1px" borderColor={on ? 'line.strong' : 'transparent'}>
              <chakra.button
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => onSelect(i)}
                display="flex"
                alignItems="center"
                gap="2"
                flex="1"
                minW="0"
                h="full"
                textAlign="left"
                cursor="pointer"
                _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
              >
                <Text fontFamily="mono" fontSize="xs" w="4" textAlign="right" color="ink.faint" flexShrink={0}>
                  {i + 1}
                </Text>
                <Text fontSize="sm" truncate color={s ? 'ink.text' : 'ink.faint'} fontStyle={s ? undefined : 'italic'}>
                  {s ? s.name || t('routines.unnamed', { n: i + 1 }) : t('routines.emptySlot')}
                </Text>
                {isRunning && <Box boxSize="1.5" rounded="full" bg="green.500" flexShrink={0} title={t('routines.runningNow')} />}
              </chakra.button>
              {s && (
                <Switch.Root size="sm" colorPalette="brand" checked={s.enabled} onCheckedChange={(e) => onToggle(i, e.checked)}>
                  <Switch.HiddenInput />
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Switch.Label srOnly>{t('routines.enabled')}</Switch.Label>
                </Switch.Root>
              )}
            </HStack>
          )
        })}
      </Stack>
    </Stack>
  )
}
