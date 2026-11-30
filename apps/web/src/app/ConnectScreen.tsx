import { lazy, Suspense, useCallback, useState } from 'react'
import { Alert, Box, Button, Flex, HStack, Heading, Link, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuKeyboard, LuPlug, LuUsb } from 'react-icons/lu'
import { isWebHidAvailable } from '@open-air75he/protocol'
import { KeyboardView } from '../components/keyboard/KeyboardView'
import { ColorModeButton } from '../components/ui/color-mode'
import { resetFlash, useFlashSession } from '../state/flashSession'
import { useKeyboard } from '../state/keyboardContext'
import { Brand } from './Header'
import { InterferenceBackdrop } from './InterferenceBackdrop'
import { ProjectLinks } from './ProjectLinks'
import { LanguageMenu } from './HeaderActions'

/**
 * Sizes of the landing page, scaled with the window height so it fits without scrolling at
 * 1366 × 760 and reaches ~125 % of the base sizes on large screens.
 */
const SIZE = {
  pagePad: 'clamp(1rem, 3vh, 2.75rem)',
  // Spacing scale: small (badge → title → subtitle), medium (subtitle → button, hint → keyboard,
  // header → hero), tiny (button → hint).
  spaceS: 'clamp(0.5rem, 1.4vh, 1.25rem)',
  spaceM: 'clamp(1rem, 3.2vh, 2.75rem)',
  spaceXs: 'clamp(0.375rem, 0.8vh, 0.625rem)',
  badge: 'clamp(0.75rem, 0.45rem + 0.55vh, 0.95rem)',
  title: 'clamp(2.25rem, 0.6rem + 4.2vh, 4.4rem)',
  lead: 'clamp(1rem, 0.55rem + 1.1vh, 1.45rem)',
  buttonH: 'clamp(2.75rem, 1.2rem + 2.6vh, 3.85rem)',
  buttonPx: 'clamp(1.75rem, 3vh, 2.75rem)',
  button: 'clamp(1rem, 0.6rem + 0.8vh, 1.3rem)',
  hint: 'clamp(0.75rem, 0.45rem + 0.5vh, 0.95rem)',
} as const
/** A little wider than the board seen at an angle, so little space is left empty. */
const SHOWCASE_ASPECT = 2.7
/** The keyboard box never gets taller than the full page width allows (padding: 2 × 2rem). */
const SHOWCASE_MAX_H = `calc((min(100vw, 1920px) - 4rem) / ${SHOWCASE_ASPECT})`

// three.js only loads for the showcase, after the page itself.
const Showcase3D = lazy(() => import('../components/keyboard3d/Showcase3D'))

/** Touch-first device (phone, tablet): the keys are tapped rather than typed. */
const TOUCH = typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches

/** The keyboard in 3D (simulated lighting), or the 2D drawing without WebGL. */
function Showcase() {
  const { t } = useTranslation()
  const [webgl, setWebgl] = useState(true)
  const onUnsupported = useCallback(() => setWebgl(false), [])
  if (!webgl) return <KeyboardView ariaLabel="Air75 HE" />
  // The box is there while three.js loads, so nothing moves. The hint never adds height to the
  // box: on wide screens it sits in the free margin under the board, on phones (a thinner
  // margin, room below) just under the box.
  return (
    <Box position="relative" w="full" style={{ aspectRatio: String(SHOWCASE_ASPECT) }}>
      <Suspense fallback={null}>
        <Showcase3D onUnsupported={onUnsupported} />
      </Suspense>
      <Text position="absolute" insetX="0" top={{ base: '100%', md: 'auto' }} bottom={{ base: 'auto', md: '0' }} mt={{ base: '2', md: '0' }} textAlign="center" color="ink.faint" pointerEvents="none" style={{ fontSize: SIZE.hint }}>
        {TOUCH ? t('connect.tryTapping') : t('connect.tryTyping')}
      </Text>
    </Box>
  )
}

/**
 * After flashing, the keyboard restarts and the app doesn't reconnect by itself: say how it went
 * (the next connection starts clean).
 */
function FlashNotice() {
  const { t } = useTranslation()
  const { phase, error } = useFlashSession()
  if (phase !== 'done' && phase !== 'error') return null
  const done = phase === 'done'
  return (
    <Alert.Root status={done ? 'success' : 'error'} rounded="lg" maxW="xl" textAlign="start" mt="4">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{done ? t('firmware.flashed') : t('firmware.flashError')}</Alert.Title>
        <Alert.Description>{done ? t('connect.flashedHint') : error}</Alert.Description>
      </Alert.Content>
      <Button size="xs" variant="ghost" onClick={resetFlash} alignSelf="center">
        {t('common.close')}
      </Button>
    </Alert.Root>
  )
}

/** Firefox add-on that provides WebHID. */
const FIREFOX_ADDON = 'https://addons.mozilla.org/firefox/addon/webhid-for-firefox/'

export function ConnectScreen() {
  const { t } = useTranslation()
  const { status, connect, startDemo } = useKeyboard()
  const supported = isWebHidAvailable()
  return (
    <Box position="relative" h="100dvh" overflow="hidden">
      <InterferenceBackdrop focusY={62} />
      <Flex position="relative" direction="column" h="full" maxW="1920px" mx="auto" px={{ base: '4', md: '8' }} style={{ gap: SIZE.spaceM, paddingBlock: SIZE.pagePad }}>
      <HStack justify="space-between" gap="1" flexShrink="0">
        <Brand />
        <HStack gap={{ base: '2', md: '5' }}>
          <ProjectLinks />
          <HStack gap="1">
            <LanguageMenu />
            <ColorModeButton color="ink.muted" />
          </HStack>
        </HStack>
      </HStack>
      {/* Hero and keyboard as one group, centred in the height left under the top bar. */}
      <Flex flex="1" minH="0" direction="column" justify="center" style={{ gap: SIZE.spaceM }}>
        <Stack align="center" textAlign="center" flexShrink="0" gap="0">
          <HStack gap="2" px="3.5" py="1" rounded="full" borderWidth="1px" borderColor="line.strong" color="ink.muted" style={{ fontSize: SIZE.badge }}>
            <LuUsb /> {t('connect.badge')}
          </HStack>
          <Heading as="h1" fontWeight="600" letterSpacing="-0.03em" lineHeight="1.05" color="ink.strong" maxW="4xl" style={{ fontSize: SIZE.title, marginTop: SIZE.spaceS }}>
            {t('connect.title')}{' '}
            <Box as="span" color="brand.fg">
              {t('connect.titleAccent')}
            </Box>
          </Heading>
          <Text color="ink.muted" maxW="3xl" style={{ fontSize: SIZE.lead, marginTop: SIZE.spaceS }}>
            {t('connect.lead')}
          </Text>
          <FlashNotice />
          <Stack align="center" style={{ gap: SIZE.spaceXs, marginTop: SIZE.spaceM }}>
            <HStack gap="2" wrap="wrap" justify="center">
              <Button
                colorPalette="brand"
                onClick={() => void connect()}
                loading={status === 'connecting'}
                loadingText={t('connect.connecting')}
                disabled={!supported}
                style={{ height: SIZE.buttonH, paddingInline: SIZE.buttonPx, fontSize: SIZE.button }}
              >
                <LuPlug /> {t('connect.button')}
              </Button>
              <Button variant="ghost" color="ink.muted" onClick={() => void startDemo()} disabled={status === 'connecting'} title={t('connect.demoHint')} style={{ height: SIZE.buttonH, fontSize: SIZE.button }}>
                <LuKeyboard /> {t('connect.demo')}
              </Button>
            </HStack>
            <Text color="ink.faint" style={{ fontSize: SIZE.hint }}>
              {supported ? (
                t('connect.hint')
              ) : (
                <>
                  {t('connect.unsupported')}{' '}
                  <Link href={FIREFOX_ADDON} target="_blank" rel="noopener noreferrer" color="brand.fg" textDecoration="underline">
                    {t('connect.firefoxAddon')}
                  </Link>
                </>
              )}
            </Text>
          </Stack>
        </Stack>
        {/* The keyboard shrinks to the height left (a size container) and grows up to its full
            width; any spare height is split above and below the group. */}
        <Box flex="1 1 auto" minH="10rem" containerType="size" display="grid" placeItems="center" style={{ maxHeight: SHOWCASE_MAX_H }}>
          <Box style={{ width: `min(100cqw, 100cqh * ${SHOWCASE_ASPECT})` }}>
            <Showcase />
          </Box>
        </Box>
      </Flex>
      </Flex>
    </Box>
  )
}