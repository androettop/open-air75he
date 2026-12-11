import { useEffect, type ReactNode } from 'react'
import { Alert, Box, Button, Dialog, HStack, List, Portal, Progress, Spinner, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCircleCheck, LuCircleX, LuPlug, LuZap } from 'react-icons/lu'
import type { FlashProgress } from '@open-air75he/protocol'
import { useConfirm } from '../security/useConfirm'
import { toaster } from '../ui/toaster-store'
import { backupConfig, useSharedBackup } from '../../state/configBackup'
import { authorizeFlash, openUpdate, resetFlash, startFlash, useFlashSession, type FlashState } from '../../state/flashSession'
import { useKeyboard } from '../../state/keyboardContext'
import { useLayerState } from '../../state/liveLayerContext'

type Step = 'intro' | 'backup' | 'install' | 'reconnect' | 'restore'
const STEPS: Step[] = ['intro', 'backup', 'install', 'reconnect', 'restore']

/** How long to look for the keyboard by itself once it restarts with the new firmware. */
const RETURN_MS = 20_000

/** Overall progress 0..100, weighting the stages. */
function overall(p: FlashProgress): number {
  const w = {
    erase: [0, 5],
    write: [5, 45],
    verify: [50, 45],
    finish: [95, 5],
    done: [100, 0],
  }[p.stage]
  return Math.round(w[0] + w[1] * p.progress)
}

/** The step the wizard is on: the flash session, then the connection to the keyboard that returns. */
function stepOf(phase: FlashState['phase'], connecting: boolean): Step {
  if (phase === 'ready' || phase === 'idle' || phase === 'error') return 'intro'
  if (phase === 'backup') return 'backup'
  if (phase !== 'done') return 'install'
  return connecting ? 'restore' : 'reconnect'
}

function Stepper({ step, finished }: { step: Step; finished: boolean }) {
  const { t } = useTranslation()
  const at = STEPS.indexOf(step)
  return (
    <HStack gap="1.5" w="full">
      {STEPS.map((s, i) => (
        <Stack key={s} gap="1" flex="1" minW="0">
          <Box h="1" rounded="full" bg={i <= at || finished ? 'brand.solid' : 'line.subtle'} />
          <Text fontSize="xs" color={i === at && !finished ? 'ink.strong' : 'ink.faint'} fontWeight={i === at && !finished ? '600' : '400'} truncate>
            {t(`firmware.wizard.steps.${s}`)}
          </Text>
        </Stack>
      ))}
    </HStack>
  )
}

/** A step's body: an icon or spinner, a title and what is happening. */
function Status({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <Stack gap="3" align="center" textAlign="center" py="4">
      {icon}
      <Text fontSize="md" fontWeight="600" color="ink.strong">
        {title}
      </Text>
      {children}
    </Stack>
  )
}

const spinner = <Spinner size="lg" color="brand.solid" />

function Intro({ session }: { session: FlashState }) {
  const { t } = useTranslation()
  const custom = useKeyboard().kind === 'custom'
  return (
    <Stack gap="4" fontSize="sm">
      {session.phase === 'error' && (
        <Alert.Root status="error" size="sm" rounded="md">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t('firmware.flashError')}</Alert.Title>
            <Alert.Description>{session.error}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
      <Text color="ink.text">
        {t('firmware.wizard.introLead')}{' '}
        <Text as="span" fontFamily="mono" color="ink.strong">
          {session.image?.name}
        </Text>
      </Text>
      <List.Root as="ol" ps="4" gap="1.5" color="ink.muted">
        {custom && <List.Item>{t('firmware.wizard.introBackup')}</List.Item>}
        <List.Item>{t('firmware.wizard.introInstall')}</List.Item>
        <List.Item>{t('firmware.wizard.introReconnect')}</List.Item>
        {custom && <List.Item>{t('firmware.wizard.introRestore')}</List.Item>}
      </List.Root>
      <Text fontSize="xs" color="ink.faint">
        {t('firmware.safe1')} {t('firmware.safe3')} {t('firmware.safe4')}
      </Text>
    </Stack>
  )
}

function Install({ session }: { session: FlashState }) {
  const { t } = useTranslation()
  const { phase, progress } = session
  if (phase === 'authorize') {
    return (
      <Status icon={<LuPlug size="36" />} title={t('firmware.authorizeTitle')}>
        <Text fontSize="sm" color="ink.muted" maxW="md">
          {t('firmware.authorizeText')}
        </Text>
        <Button colorPalette="brand" onClick={() => void authorizeFlash()}>
          {t('firmware.authorize')}
        </Button>
      </Status>
    )
  }
  const writing = phase === 'flashing' && progress
  return (
    <Stack gap="5" py="6">
      <Progress.Root value={writing ? overall(progress) : null} colorPalette="brand" size="md">
        <HStack justify="space-between" mb="2" gap="3">
          <Progress.Label fontWeight="normal" color="ink.text">
            {writing ? t(`firmware.stages.${progress.stage}`) : t('firmware.entering')}
          </Progress.Label>
          {writing ? <Progress.ValueText /> : <Spinner size="xs" />}
        </HStack>
        <Progress.Track rounded="full">
          <Progress.Range />
        </Progress.Track>
      </Progress.Root>
      <Text fontSize="sm" color="fg.warning" textAlign="center">
        {t('firmware.safe3')}
      </Text>
    </Stack>
  )
}

/** The keyboard restarts with the new firmware: connected again by itself, or with a click. */
function Reconnect() {
  const { t } = useTranslation()
  const { connect, reconnect } = useKeyboard()
  useEffect(() => {
    let stop = false
    const end = Date.now() + RETURN_MS
    void (async () => {
      while (!stop && Date.now() < end) {
        if (await reconnect().catch(() => false)) return
        await new Promise((r) => setTimeout(r, 500))
      }
    })()
    return () => {
      stop = true
    }
  }, [reconnect])
  return (
    <Status icon={spinner} title={t('firmware.wizard.reconnectTitle')}>
      <Text fontSize="sm" color="ink.muted" maxW="md">
        {t('firmware.wizard.reconnectText')}
      </Text>
      <Button colorPalette="brand" variant="outline" onClick={() => void connect()}>
        <LuPlug /> {t('connect.button')}
      </Button>
    </Status>
  )
}

function Finished() {
  const { t } = useTranslation()
  const { status, error, info, reload } = useKeyboard()
  const shared = useSharedBackup()
  if (status === 'error') {
    return (
      <Status icon={<LuCircleX size="40" color="var(--chakra-colors-fg-error)" />} title={t('notice.readError')}>
        <Text fontSize="sm" color="ink.muted" maxW="md">
          {error}
        </Text>
        <Button size="sm" variant="outline" onClick={() => void reload()}>
          {t('common.retry')}
        </Button>
      </Status>
    )
  }
  return (
    <Status
      icon={<LuCircleCheck size="40" color="var(--chakra-colors-green-500)" />}
      title={t('firmware.wizard.doneTitle', {
        version: info?.firmwareVersion ?? '',
      })}
    >
      <Text fontSize="sm" color="ink.muted" maxW="md">
        {shared === 'waiting' ? t('firmware.wizard.doneWaiting') : t('firmware.wizard.doneText')}
      </Text>
    </Status>
  )
}

/**
 * Firmware update, step by step: what will happen, read the configuration, install (update mode
 * and flashing), connect to the keyboard again, write the configuration back. Lives outside the
 * pages: the keyboard disconnects and comes back during it.
 */
export function UpdateWizard() {
  const { t } = useTranslation()
  const session = useFlashSession()
  const { device, kind, api, info, outdated, status, release } = useKeyboard()
  const live = useLayerState()
  const confirm = useConfirm()
  const open = session.phase !== 'idle'
  const back = session.phase === 'done' && (status === 'ready' || status === 'error') && kind === 'custom'
  const step = back ? 'restore' : stepOf(session.phase, status === 'connecting')
  // Only while nothing is under way: not reading, flashing or writing back.
  const closable = session.phase === 'ready' || session.phase === 'error' || step === 'reconnect' || back

  const start = async () => {
    if (!device) return
    // The configuration is read now and written back when the keyboard returns (`configBackup`).
    const backup = async () => {
      if (!api || !info || outdated) return
      // Encrypted macros and routines can be read once that is confirmed on the keyboard.
      const shared = live.dataAvailable && (!live.encrypted || live.readGranted || (await confirm.ask('read')))
      await backupConfig(api, info, shared)
      if (!shared)
        toaster.create({
          type: 'warning',
          title: t('firmware.backupPartial'),
          description: t('firmware.backupPartialText'),
        })
    }
    await startFlash(device, kind, release, backup)
  }

  return (
    <>
      <Dialog.Root open={open} onOpenChange={(e) => !e.open && closable && resetFlash()} size="lg" placement="center" closeOnInteractOutside={false} closeOnEscape={closable}>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header flexDirection="column" alignItems="stretch" gap="4">
                <HStack gap="2.5">
                  <Box color="brand.fg">
                    <LuZap size="20" />
                  </Box>
                  <Dialog.Title fontSize="lg">{t('firmware.wizard.title')}</Dialog.Title>
                </HStack>
                <Stepper step={step} finished={back} />
              </Dialog.Header>
              <Dialog.Body minH="64">
                <WizardBody step={step} session={session} back={back} />
              </Dialog.Body>
              <Dialog.Footer>
                <WizardButtons step={step} session={session} back={back} closable={closable} onStart={() => void start()} />
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
      {confirm.dialog}
    </>
  )
}

function WizardBody({ step, session, back }: { step: Step; session: FlashState; back: boolean }) {
  const { t } = useTranslation()
  if (step === 'intro') return <Intro session={session} />
  if (step === 'install') return <Install session={session} />
  if (step === 'reconnect') return <Reconnect />
  if (back) return <Finished />
  const key = step === 'backup' ? 'backup' : 'restore'
  return (
    <Status icon={spinner} title={t(`firmware.wizard.${key}Title`)}>
      <Text fontSize="sm" color="ink.muted" maxW="md">
        {t(`firmware.wizard.${key}Text`)}
      </Text>
    </Status>
  )
}

function WizardButtons({ step, session, back, closable, onStart }: { step: Step; session: FlashState; back: boolean; closable: boolean; onStart: () => void }) {
  const { t } = useTranslation()
  const { device, connect } = useKeyboard()
  if (back) {
    return (
      <Button colorPalette="brand" onClick={resetFlash}>
        {t('common.close')}
      </Button>
    )
  }
  const main = () => {
    if (step !== 'intro') return null
    if (session.phase === 'error') {
      return (
        <Button colorPalette="brand" onClick={() => session.image && openUpdate(session.image)}>
          {t('common.retry')}
        </Button>
      )
    }
    // After a failed attempt the keyboard may be disconnected (in update mode): connect it first.
    if (!device) {
      return (
        <Button colorPalette="brand" onClick={() => void connect()}>
          <LuPlug /> {t('connect.button')}
        </Button>
      )
    }
    return (
      <Button colorPalette="brand" onClick={onStart}>
        <LuZap /> {t('firmware.wizard.start')}
      </Button>
    )
  }
  return (
    <>
      <Button variant="ghost" onClick={resetFlash} disabled={!closable}>
        {step === 'reconnect' ? t('common.close') : t('common.cancel')}
      </Button>
      {main()}
    </>
  )
}
