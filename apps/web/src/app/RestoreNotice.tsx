import { useCallback, useEffect } from 'react'
import { Alert, Button } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { useConfirm } from '../components/security/useConfirm'
import { toaster } from '../components/ui/toaster-store'
import { restoreShared, useSharedBackup } from '../state/configBackup'
import { useKeyboard } from '../state/keyboardContext'
import { useLayerState } from '../state/liveLayerContext'

/**
 * After a firmware update: puts back the macros and routines the keyboard lost, as soon as they
 * can be reached. Shows nothing unless that takes a confirmation on the keyboard (encrypted).
 */
export function RestoreNotice() {
  const { t } = useTranslation()
  const { api, info, refreshShared } = useKeyboard()
  const live = useLayerState()
  const backup = useSharedBackup()
  const confirm = useConfirm()
  const available = live.dataAvailable
  const open = available && (!live.encrypted || live.readGranted)

  const restore = useCallback(async () => {
    if (!api || !info) return
    try {
      if ((await restoreShared(api, info, open)) !== 'restored') return
      await refreshShared()
      toaster.create({ type: 'success', title: t('firmware.sharedRestored') })
    } catch (e) {
      toaster.create({ type: 'error', title: t('firmware.restoreError'), description: e instanceof Error ? e.message : String(e) })
    }
  }, [api, info, open, refreshShared, t])

  // Checks once they are available (unlocked), and writes once that is confirmed.
  const due = (backup === 'pending' && available) || (backup === 'waiting' && open)
  useEffect(() => {
    if (due) void restore()
  }, [due, restore])

  if (backup !== 'waiting') return confirm.dialog
  return (
    <Alert.Root status="info" rounded="lg" size="sm" bg="transparent" borderWidth="1px" borderColor="brand.border">
      <Alert.Indicator color="brand.fg" />
      <Alert.Content>
        <Alert.Title>{t('notice.restoreTitle')}</Alert.Title>
        <Alert.Description>{t('notice.restoreText')}</Alert.Description>
      </Alert.Content>
      <Button size="sm" variant="outline" onClick={() => void confirm.ask('read')} alignSelf="center">
        {t('notice.restoreAction')}
      </Button>
      {confirm.dialog}
    </Alert.Root>
  )
}
