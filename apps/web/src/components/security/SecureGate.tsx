import type { ReactNode } from 'react'
import { Box, Button, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuLock, LuLockOpen, LuShieldAlert } from 'react-icons/lu'
import { navigate } from '../../app/routes'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { useLayerState } from '../../state/liveLayerContext'
import { useConfirm } from './useConfirm'

function Gate({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <Box display="grid" placeItems="center" minH="full" py="6">
      <Stack gap="3" align="center" textAlign="center" maxW="md">
        <Box display="grid" placeItems="center" boxSize="12" rounded="full" bg="surface.raised" borderWidth="1px" borderColor="line.subtle" color="ink.muted">
          {icon}
        </Box>
        <Text fontSize="md" fontWeight="600" color="ink.strong">
          {title}
        </Text>
        <Text fontSize="sm" color="ink.muted">
          {text}
        </Text>
        {action}
      </Stack>
    </Box>
  )
}

/**
 * Macros and routines when they can't be shown: locked (passphrase not typed), safe mode, or
 * encrypted and not yet confirmed on the keyboard for this session.
 */
export function SecureGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const live = useLayerState()
  const safeMode = useKeyboardSelect((k) => k.info?.safeMode ?? false)
  const confirm = useConfirm()

  if (!live.dataAvailable) {
    if (safeMode) return <Gate icon={<LuShieldAlert />} title={t('security.gateSafeTitle')} text={t('security.gateSafeText')} />
    return (
      <Gate
        icon={<LuLock />}
        title={t('security.gateLockedTitle')}
        text={live.keyboardBusy ? t('security.gateTyping') : t('security.gateLockedText')}
        action={
          <Button size="sm" variant="outline" onClick={() => navigate('security')}>
            {t('security.goToSecurity')}
          </Button>
        }
      />
    )
  }
  if (live.encrypted && !live.readGranted) {
    return (
      <>
        <Gate
          icon={<LuLockOpen />}
          title={t('security.gateConfirmTitle')}
          text={t('security.gateConfirmText')}
          action={
            <Button size="sm" colorPalette="brand" onClick={() => void confirm.ask('read')}>
              {t('security.confirmOnKeyboard')}
            </Button>
          }
        />
        {confirm.dialog}
      </>
    )
  }
  return <>{children}</>
}
