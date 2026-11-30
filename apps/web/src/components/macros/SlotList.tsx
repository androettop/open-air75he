import { Box, Button, HStack, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuPlay, LuPlus } from 'react-icons/lu'
import { MACRO_SLOTS } from '@open-air75he/protocol'
import { MACRO_TINT } from '../../app/keycodeDisplay'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { useLayerState } from '../../state/liveLayerContext'

const SLOTS = Array.from({ length: MACRO_SLOTS }, (_, i) => i)

/** Stored macros (number, name, length), plus the selected slot while it is still a new one. */
export function SlotList({ slot, onSelect }: { slot: number; onSelect: (s: number) => void }) {
  const { t } = useTranslation()
  const macros = useKeyboardSelect((k) => k.macros)
  const playing = useLayerState().playingMacro
  const firstEmpty = macros.findIndex((m) => m === null)
  return (
    <Stack gap="2" p="3" h="full" minH="0">
      <HStack justify="space-between" minH="6">
        <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em">
          {t('macros.list')}
        </Text>
        {firstEmpty >= 0 && (
          <Button size="2xs" variant="ghost" onClick={() => onSelect(firstEmpty)}>
            <LuPlus /> {t('macros.new')}
          </Button>
        )}
      </HStack>
      <Stack gap="0.5" flex="1" minH="0" overflowY="auto" mx="-1.5" role="listbox" aria-label={t('macros.list')}>
        {SLOTS.slice(0, macros.length).filter((i) => macros[i] || i === slot).map((i) => {
          const m = macros[i] ?? null
          const on = i === slot
          return (
            <chakra.button
              key={i}
              type="button"
              role="option"
              aria-selected={on}
              onClick={() => onSelect(i)}
              display="flex"
              alignItems="center"
              gap="2"
              h="8"
              px="1.5"
              flexShrink={0}
              rounded="md"
              textAlign="left"
              bg={on ? 'surface.hover' : 'transparent'}
              borderWidth="1px"
              borderColor={on ? 'line.strong' : 'transparent'}
              cursor="pointer"
              _hover={{ bg: 'surface.hover' }}
              _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
            >
              <Text fontFamily="mono" fontSize="xs" w="5" textAlign="right" color={m ? 'ink.muted' : 'ink.faint'} flexShrink={0}>
                {i + 1}
              </Text>
              <Text fontSize="sm" flex="1" truncate color={m ? 'ink.text' : 'ink.faint'} fontStyle={m ? undefined : 'italic'}>
                {m ? m.name || t('macros.unnamed', { n: i + 1 }) : t('macros.newItem')}
              </Text>
              {playing === i ? (
                <Box color={MACRO_TINT} flexShrink={0}>
                  <LuPlay size="12" />
                </Box>
              ) : (
                m && (
                  <Text fontSize="xs" fontFamily="mono" color="ink.faint" flexShrink={0}>
                    {m.stepCount}
                  </Text>
                )
              )}
            </chakra.button>
          )
        })}
      </Stack>
    </Stack>
  )
}

