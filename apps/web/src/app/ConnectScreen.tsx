import { Box, Button, HStack, Heading, SimpleGrid, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuGauge, LuLayers, LuPlug, LuSparkles, LuUsb } from 'react-icons/lu'
import { isWebHidAvailable } from '@open-air75he/protocol'
import { KeyboardView } from '../components/keyboard/KeyboardView'
import { ColorModeButton } from '../components/ui/color-mode'
import { useKeyboard } from '../state/keyboardContext'
import { Brand } from './Header'
import { LanguageMenu } from './HeaderActions'

const FEATURES = [
  { id: 'layers', icon: LuLayers },
  { id: 'actuation', icon: LuGauge },
  { id: 'lighting', icon: LuSparkles },
] as const

export function ConnectScreen() {
  const { t } = useTranslation()
  const { status, connect } = useKeyboard()
  const supported = isWebHidAvailable()
  return (
    <Stack gap={{ base: '10', md: '14' }} maxW="5xl" mx="auto" py={{ base: '6', md: '10' }} px={{ base: '4', md: '8' }}>
      <HStack justify="space-between" gap="1">
        <Brand />
        <HStack gap="1">
          <LanguageMenu />
          <ColorModeButton color="ink.muted" />
        </HStack>
      </HStack>
      <Stack gap="5" align="center" textAlign="center">
        <HStack gap="2" px="3" py="1" rounded="full" borderWidth="1px" borderColor="line.strong" color="ink.muted" fontSize="xs">
          <LuUsb /> {t('connect.badge')}
        </HStack>
        <Heading as="h1" fontWeight="600" fontSize={{ base: '3xl', md: '5xl' }} letterSpacing="-0.03em" lineHeight="1.05" color="ink.strong" maxW="3xl">
          {t('connect.title')}{' '}
          <Box as="span" color="brand.fg">
            {t('connect.titleAccent')}
          </Box>
        </Heading>
        <Text fontSize={{ base: 'md', md: 'lg' }} color="ink.muted" maxW="xl">
          {t('connect.lead')}
        </Text>
        <Stack gap="2" align="center" pt="2">
          <Button
            size="xl"
            colorPalette="brand"
            px="8"
            onClick={() => void connect()}
            loading={status === 'connecting'}
            loadingText={t('connect.connecting')}
            disabled={!supported}
          >
            <LuPlug /> {t('connect.button')}
          </Button>
          <Text fontSize="xs" color="ink.faint">
            {supported ? t('connect.hint') : t('connect.unsupported')}
          </Text>
        </Stack>
      </Stack>

      <KeyboardView ariaLabel="Air75 HE" />

      <SimpleGrid columns={{ base: 1, md: 3 }} gap="4">
        {FEATURES.map((f) => (
          <HStack key={f.id} align="flex-start" gap="3.5" p="5" rounded="xl" borderWidth="1px" borderColor="line.subtle">
            <Box color="brand.fg" pt="0.5">
              <f.icon />
            </Box>
            <Stack gap="1">
              <Text fontWeight="600" color="ink.strong">
                {t(`connect.features.${f.id}.title`)}
              </Text>
              <Text fontSize="sm" color="ink.muted">
                {t(`connect.features.${f.id}.text`)}
              </Text>
            </Stack>
          </HStack>
        ))}
      </SimpleGrid>
    </Stack>
  )
}
