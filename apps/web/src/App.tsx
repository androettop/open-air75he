import type { ComponentType } from 'react'
import { Alert, Box, Button, Flex, Stack } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { ConnectScreen } from './app/ConnectScreen'
import { RestoreNotice } from './app/RestoreNotice'
import { ROUTES, useRoute, type RouteId } from './app/routes'
import { Header } from './app/Header'
import { SectionTabs } from './app/SectionTabs'
import { InterferenceBackdrop } from './app/InterferenceBackdrop'
import { StageHost } from './app/stage'
import CalibrationPage from './pages/CalibrationPage'
import AdvancedPage from './pages/AdvancedPage'
import FirmwarePage from './pages/FirmwarePage'
import KeymapPage from './pages/KeymapPage'
import GamepadPage from './pages/GamepadPage'
import LightingPage from './pages/LightingPage'
import MacrosPage from './pages/MacrosPage'
import PerformancePage from './pages/PerformancePage'
import RoutinesPage from './pages/RoutinesPage'
import SecurityPage from './pages/SecurityPage'
import { SecureGate } from './components/security/SecureGate'
import TesterPage from './pages/TesterPage'
import ExperimentalPage from './pages/ExperimentalPage'
import { isFlashActive, useFlashSession } from './state/flashSession'
import { useKeyboard, useKeyboardSelect } from './state/keyboardContext'
import { useLayerState } from './state/liveLayerContext'

/** Macros and routines only when they can be shown (unlocked, confirmed if encrypted). */
const GatedMacros = () => (
  <SecureGate>
    <MacrosPage />
  </SecureGate>
)
const GatedRoutines = () => (
  <SecureGate>
    <RoutinesPage />
  </SecureGate>
)

// Eager imports: switching views is instant and no spinner shifts the layout.
const PAGES: Record<RouteId, ComponentType> = {
  keymap: KeymapPage,
  performance: PerformancePage,
  advanced: AdvancedPage,
  lighting: LightingPage,
  macros: GatedMacros,
  gamepad: GamepadPage,
  routines: GatedRoutines,
  security: SecurityPage,
  tester: TesterPage,
  calibration: CalibrationPage,
  experimental: ExperimentalPage,
  firmware: FirmwarePage,
}

/**
 * Keyboard width: fits the stage (a size container) with some margin, keeping the drawing's
 * aspect ratio, up to 1600 px.
 */
const STAGE_WIDTH = 'min(1600px, calc(100cqw - 48px), calc((100cqh - 40px) * 1680 / 708))'

function Notice() {
  const { t } = useTranslation()
  const { kind, outdated, error, status, info, reload } = useKeyboard()
  const live = useLayerState()
  if (status === 'error') {
    return (
      <Alert.Root status="error" rounded="lg">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{t('notice.readError')}</Alert.Title>
          <Alert.Description>{error}</Alert.Description>
        </Alert.Content>
        <Button size="sm" variant="outline" onClick={() => void reload()} alignSelf="center">
          {t('common.retry')}
        </Button>
      </Alert.Root>
    )
  }
  // No keyboard yet: flashing, between update mode and its return.
  if (!kind) return null
  if (kind === 'custom' && !outdated) {
    if (live.encrypted && !live.dataAvailable && !info?.safeMode) {
      return (
        <Alert.Root status="info" rounded="lg" size="sm" bg="transparent" borderWidth="1px" borderColor="brand.border">
          <Alert.Indicator color="brand.fg" />
          <Alert.Content>
            <Alert.Title>{t('notice.lockedTitle')}</Alert.Title>
            <Alert.Description>{live.keyboardBusy ? t('notice.lockedTyping') : t('notice.lockedText')}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )
    }
    if (!info?.safeMode) return null
    return (
      <Alert.Root status="warning" rounded="lg" size="sm">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{t('notice.safeModeTitle')}</Alert.Title>
          <Alert.Description>{t('notice.safeModeText')}</Alert.Description>
        </Alert.Content>
      </Alert.Root>
    )
  }
  const which = outdated ? 'outdated' : kind === 'bootloader' ? 'bootloader' : 'stock'
  return (
    <Alert.Root status="info" rounded="lg" bg="transparent" borderWidth="1px" borderColor="brand.border">
      <Alert.Indicator color="brand.fg" />
      <Alert.Content>
        <Alert.Title>{t(`notice.${which}Title`)}</Alert.Title>
        <Alert.Description>{t(`notice.${which}Text`)}</Alert.Description>
      </Alert.Content>
    </Alert.Root>
  )
}

export function App() {
  const status = useKeyboardSelect((k) => k.status)
  const kind = useKeyboardSelect((k) => k.kind)
  const outdated = useKeyboardSelect((k) => k.outdated)
  const requested = useRoute()
  const flashing = isFlashActive(useFlashSession())
  // While flashing, the keyboard disconnects and reappears in update mode: keep the Firmware page
  // visible to show progress (or the permission prompt).
  const connected = status === 'ready' || status === 'error' || flashing
  const custom = kind === 'custom' && !outdated
  const routeId: RouteId = flashing || (connected && !custom) ? 'firmware' : requested
  const route = ROUTES.find((r) => r.id === routeId) ?? ROUTES[0]
  const Page = PAGES[route.id]

  if (!connected) return <ConnectScreen />

  return (
    <Flex direction="column" h="100dvh" overflow="hidden">
      <Header />
      {/* Stage: takes the remaining height; one keyboard, always visible, centered and scaled to fit. */}
      <Box as="section" position="relative" flex="1" minH="0" containerType="size" overflow="hidden" display="grid" placeItems="center">
        <InterferenceBackdrop />
        <StageHost width={STAGE_WIDTH} />
      </Box>
      {/* Bottom block: constant height at every window size (tabs + content). */}
      <Flex direction="column" flexShrink="0" borderTopWidth="1px" borderColor="line.subtle" bg="surface.canvas">
        <Box h="layout.tabs" borderBottomWidth="1px" borderColor="line.subtle">
          <SectionTabs route={route.id} />
        </Box>
        {/* Only this area scrolls, and only if a page doesn't fit. */}
        <Box h="layout.content" overflowY="auto">
          <Stack gap="3" px={{ base: '4', md: '6' }} py="4" minH="full">
            <Notice />
            <RestoreNotice />
            <Page key={route.id} />
          </Stack>
        </Box>
      </Flex>
    </Flex>
  )
}
