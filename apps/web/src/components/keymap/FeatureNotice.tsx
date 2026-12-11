import type { ReactNode } from 'react'
import { Box, Button, HStack, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuArrowRight, LuGamepad2, LuPiano, LuZap } from 'react-icons/lu'
import { navigate } from '../../app/routes'

interface NoticeProps {
  icon: ReactNode
  title: string
  text: string
  action: string
  onAction: () => void
}

/** A short warning with a button to the view that fixes it. */
export function Notice({ icon, title, text, action, onAction }: NoticeProps) {
  return (
    <Stack gap="2" p="2.5" rounded="md" borderWidth="1px" borderColor="border.warning" bg="bg.warning" role="status">
      <HStack gap="2" align="flex-start">
        <Box color="fg.warning" mt="0.5" flexShrink={0}>
          {icon}
        </Box>
        <Stack gap="0.5" minW="0">
          <Text fontSize="sm" fontWeight="600" color="ink.strong">
            {title}
          </Text>
          <Text fontSize="xs" color="ink.muted" lineHeight="1.4">
            {text}
          </Text>
        </Stack>
      </HStack>
      <Button size="xs" variant="outline" alignSelf="flex-end" onClick={onAction}>
        {action} <LuArrowRight />
      </Button>
    </Stack>
  )
}

export function GamepadNotice({ reason }: { reason: 'disabled' | 'restart' }) {
  const { t } = useTranslation()
  return (
    <Notice
      icon={<LuGamepad2 />}
      title={t(`keymap.gamepad_${reason}`)}
      text={t(`keymap.gamepad_${reason}Text`)}
      action={t('keymap.gamepadSetup')}
      onAction={() => navigate('gamepad')}
    />
  )
}

/** MIDI keys on firmware that cannot play them. */
export function MidiNotice() {
  const { t } = useTranslation()
  return <Notice icon={<LuPiano />} title={t('keymap.midiOld')} text={t('keymap.midiOldText')} action={t('advanced.update')} onAction={() => navigate('firmware')} />
}

/** A macro key whose macro doesn't exist yet (`slot` null: there are no macros at all). */
export function MacroNotice({ slot }: { slot: number | null }) {
  const { t } = useTranslation()
  return (
    <Notice
      icon={<LuZap />}
      title={slot === null ? t('keymap.noMacros') : t('keymap.macroEmpty', { n: slot + 1 })}
      text={slot === null ? t('keymap.noMacrosText') : t('keymap.macroEmptyText')}
      action={t('keymap.createMacro')}
      onAction={() => navigate('macros', { macroSlot: slot ?? 0 })}
    />
  )
}
