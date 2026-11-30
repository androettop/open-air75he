import { useEffect, useState } from 'react'
import { Box, Button, Dialog, HStack, Kbd, Portal, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuKeyboard } from 'react-icons/lu'
import type { ConfirmPurpose } from '@open-air75he/protocol'

/** The keyboard gives up waiting after this long. */
const SECONDS = 30

/** What to do while the keyboard waits for Enter (confirm) or Esc (refuse). */
export function ConfirmDialog({ purpose, started, onCancel }: { purpose: ConfirmPurpose; started: number; onCancel: () => void }) {
  const { t } = useTranslation()
  const [now, setNow] = useState(started)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  const left = Math.max(0, SECONDS - Math.floor((now - started) / 1000))
  const wipe = purpose === 'wipe'
  return (
    <Dialog.Root open onOpenChange={(e) => !e.open && onCancel()} size="sm" placement="center">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Body pt="6">
              <Stack gap="4" align="center" textAlign="center">
                <Box display="grid" placeItems="center" boxSize="14" rounded="full" bg={wipe ? 'bg.error' : 'brand.subtle'} color={wipe ? 'fg.error' : 'brand.fg'}>
                  <LuKeyboard size="26" />
                </Box>
                <Stack gap="1.5">
                  <Text fontSize="lg" fontWeight="600" color="ink.strong">
                    {t('security.confirmTitle')}
                  </Text>
                  <Text fontSize="sm" color="ink.muted">
                    {t(`security.confirmWhat.${purpose}`)}
                  </Text>
                </Stack>
                <HStack gap="2" fontSize="sm" color="ink.text">
                  <Kbd>Enter</Kbd>
                  <Text>{t('security.confirmEnter')}</Text>
                  <Text color="ink.faint">·</Text>
                  <Kbd>Esc</Kbd>
                  <Text>{t('security.confirmEsc')}</Text>
                </HStack>
                <Text fontSize="xs" color="ink.faint" fontFamily="mono">
                  {t('security.confirmLeft', { s: left })}
                </Text>
              </Stack>
            </Dialog.Body>
            <Dialog.Footer justifyContent="center">
              <Button size="sm" variant="ghost" onClick={onCancel}>
                {t('common.cancel')}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}
