import { Box, Button, HStack, Stack, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuRotateCcw } from 'react-icons/lu'
import { CATEGORY_LABELS, DEFAULT_SWITCH_KEYS, KC_NO, describeKeycode, type SwitchState } from '@open-air75he/protocol'
import { keycodeDisplay } from '../../app/keycodeDisplay'
import { useLocale } from '../../i18n'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { Hint } from '../common/Panel'

const POSITIONS = ['M1', 'M2', 'M3'] as const

interface SwitchCardProps {
  state: SwitchState
  /** Position being edited (0 left … 2 right): the palette assigns to it. */
  editing: number
  onEdit: (position: number) => void
  onReset: () => void
}

/**
 * The switch on the back, like a key: what moving it to each position does (left to right, as
 * printed on it), the position the palette assigns to, and where it is now.
 */
export function SwitchCard({ state, editing, onEdit, onReset }: SwitchCardProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const macros = useKeyboardSelect((k) => k.macros)
  const factory = state.keys.every((k, i) => k === DEFAULT_SWITCH_KEYS[i])
  return (
    <Stack gap="2.5" p="3" h="full" minH="0">
      <HStack justify="space-between" gap="2" minH="5">
        <Text fontSize="xs" fontWeight="600" color="ink.muted" textTransform="uppercase" letterSpacing="0.04em" truncate>
          {t('switch.title')}
        </Text>
        {!factory && (
          <Button size="2xs" variant="ghost" color="ink.muted" onClick={onReset} flexShrink={0} h="5">
            <LuRotateCcw /> {t('switch.reset')}
          </Button>
        )}
      </HStack>
      <Stack gap="1" role="radiogroup" aria-label={t('switch.title')}>
        {POSITIONS.map((label, i) => {
          const code = state.keys[i]
          const shown = keycodeDisplay(code, locale, macros)
          const on = i === editing
          return (
            <chakra.button
              key={label}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onEdit(i)}
              display="flex"
              alignItems="center"
              gap="2.5"
              px="2"
              py="1"
              rounded="md"
              borderWidth="1px"
              borderColor={on ? 'brand.solid' : 'line.subtle'}
              bg={on ? 'surface.hover' : 'transparent'}
              textAlign="left"
              cursor="pointer"
              _hover={{ bg: 'surface.hover' }}
              _focusVisible={{ outline: '2px solid {colors.brand.solid}' }}
            >
              <Text fontFamily="mono" fontSize="xs" fontWeight="600" color={on ? 'brand.fg' : 'ink.muted'} w="6" flexShrink={0}>
                {label}
              </Text>
              <Stack gap="0" minW="0" flex="1">
                <Text fontSize="sm" lineHeight="1.3" color="ink.strong" truncate>
                  {code === KC_NO ? t('switch.nothing') : shown.name}
                </Text>
                <Text fontSize="xs" lineHeight="1.3" color="ink.faint" truncate>
                  {CATEGORY_LABELS[describeKeycode(code).category][locale]}
                </Text>
              </Stack>
              {i === state.position && (
                <Box boxSize="1.5" rounded="full" bg="green.500" flexShrink={0} title={t('switch.now')} aria-label={t('switch.now')} />
              )}
            </chakra.button>
          )
        })}
      </Stack>
      <Hint>
        {t('switch.hint')} {t('switch.pickHint', { position: POSITIONS[editing] })}
      </Hint>

    </Stack>
  )
}
