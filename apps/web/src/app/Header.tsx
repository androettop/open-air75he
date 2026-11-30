import { Box, Button, Flex, HStack, Separator, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuUnplug } from 'react-icons/lu'
import { Logo } from '../components/common/Logo'
import { ColorModeButton } from '../components/ui/color-mode'
import { useKeyboardSelect } from '../state/keyboardContext'
import { HistoryButtons, LanguageMenu, ModeMenu, SaveStatus } from './HeaderActions'
import { ProjectLinkButtons } from './ProjectLinks'

/** App name and mark. */
export function Brand() {
  return (
    <HStack gap="2.5">
      <Logo boxSize="7" />
      <Text fontWeight="650" letterSpacing="-0.01em" color="ink.strong">
        open-air75he
      </Text>
    </HStack>
  )
}

function DeviceChip() {
  const { t } = useTranslation()
  const status = useKeyboardSelect((k) => k.status)
  const kind = useKeyboardSelect((k) => k.kind)
  const info = useKeyboardSelect((k) => k.info)
  const disconnect = useKeyboardSelect((k) => k.disconnect)
  const demo = useKeyboardSelect((k) => k.demo)
  const kindText: Record<string, string> = { stock: t('device.stock'), bootloader: t('device.bootloader') }
  const label = demo ? t('device.demo') : kind === 'custom' ? (info ? `Air75 HE · v${info.firmwareVersion}` : 'Air75 HE') : (kindText[kind ?? ''] ?? '')
  return (
    <HStack gap="2" ps="3" pe="1" h="8" rounded="full" borderWidth="1px" borderColor={demo ? 'brand.border' : 'line.subtle'} display={{ base: 'none', md: 'flex' }} title={demo ? t('device.demoHint') : undefined}>
      <Box boxSize="2" rounded="full" bg={demo ? 'brand.solid' : status === 'ready' ? 'green.500' : 'yellow.500'} />
      <Text fontSize="xs" fontFamily="mono" color="ink.muted">
        {label}
      </Text>
      <Button size="2xs" variant="ghost" color="ink.muted" aria-label={demo ? t('device.exitDemo') : t('device.disconnect')} title={demo ? t('device.exitDemo') : undefined} onClick={() => void disconnect()} rounded="full">
        <LuUnplug />
      </Button>
    </HStack>
  )
}

/** Top bar: brand, keyboard status, undo/redo, save status, mode, language and theme. */
export function Header() {
  return (
    <Flex
      as="header"
      align="center"
      justify="space-between"
      gap="3"
      flexShrink="0"
      h="layout.header"
      px={{ base: '4', md: '6' }}
      borderBottomWidth="1px"
      borderColor="line.subtle"
      bg="surface.canvas"
    >
      <HStack gap="4" minW="0">
        <Brand />
        <DeviceChip />
      </HStack>
      <HStack gap="2">
        <SaveStatus />
        <HistoryButtons />
        <Separator orientation="vertical" h="5" borderColor="line.subtle" />
        <ModeMenu />
        <ProjectLinkButtons />
        <LanguageMenu />
        <ColorModeButton color="ink.muted" />
      </HStack>
    </Flex>
  )
}
