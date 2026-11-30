import { Suspense, lazy, useCallback, useState } from 'react'
import { Box, Button, Dialog, Grid, HStack, NativeSelect, Portal, SegmentGroup, Spinner, Stack, Switch, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCheck, LuCircleCheck, LuKeyboard, LuShieldCheck, LuTriangleAlert } from 'react-icons/lu'
import type { SecurityStatus } from '@open-air75he/protocol'
import type { DemoScenario, DemoStep } from '../keyboard3d/SecurityDemo3D'
import { useKeyboardSelect } from '../../state/keyboardContext'
import { toaster } from '../ui/toaster-store'
import { strength } from './strength'
import { useSecurity } from './useSecurity'

const SecurityDemo3D = lazy(() => import('../keyboard3d/SecurityDemo3D'))

type Step = 'intro' | 'choose' | 'repeat' | 'options' | 'encrypt'
const STEPS: Step[] = ['intro', 'choose', 'repeat', 'options', 'encrypt']

const STRENGTH_COLORS = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#2f9e8f']

function Stepper({ step }: { step: Step }) {
  const { t } = useTranslation()
  const at = STEPS.indexOf(step)
  return (
    <HStack gap="1.5" w="full">
      {STEPS.map((s, i) => (
        <Stack key={s} gap="1" flex="1" minW="0">
          <Box h="1" rounded="full" bg={i <= at ? 'brand.solid' : 'line.subtle'} />
          <Text fontSize="xs" color={i === at ? 'ink.strong' : 'ink.faint'} fontWeight={i === at ? '600' : '400'} truncate>
            {t(`security.steps.${s}`)}
          </Text>
        </Stack>
      ))}
    </HStack>
  )
}

/** Live view of a passphrase being typed on the keyboard: one dot per character, and its strength. */
function Typing({ sec, confirm }: { sec: SecurityStatus; confirm?: boolean }) {
  const { t } = useTranslation()
  const level = strength(sec)
  return (
    <Stack gap="4" align="center" py="2">
      <HStack gap="1.5" minH="5" flexWrap="wrap" justify="center" maxW="lg">
        {sec.length === 0 ? (
          <Text fontSize="sm" color="ink.faint">
            {t('security.typeNow')}
          </Text>
        ) : (
          Array.from({ length: sec.length }, (_, i) => <Box key={`d${i}`} boxSize="3" rounded="full" bg={confirm ? 'cyan.400' : 'ink.strong'} />)
        )}
      </HStack>
      {!confirm && (
        <Stack gap="2" w="full" maxW="sm">
          <HStack gap="1">
            {[0, 1, 2, 3, 4].map((i) => (
              <Box key={i} flex="1" h="1.5" rounded="full" style={{ background: sec.length > 0 && i <= level ? STRENGTH_COLORS[level] : 'var(--chakra-colors-line-subtle)' }} />
            ))}
          </HStack>
          <HStack justify="space-between" fontSize="xs">
            <Text color="ink.muted">{sec.length > 0 ? t(`security.strength.${level}`) : ''}</Text>
            <Text color="ink.faint" fontFamily="mono">
              {t('security.chars', { count: sec.length })}
            </Text>
          </HStack>
          <HStack gap="1.5" flexWrap="wrap">
            {(['lower', 'upper', 'digit', 'symbol'] as const).map((c) => (
              <HStack key={c} gap="1" px="2" h="6" rounded="full" borderWidth="1px" borderColor={sec.classes[c] ? 'green.500' : 'line.subtle'} fontSize="xs" color={sec.classes[c] ? 'green.500' : 'ink.faint'}>
                {sec.classes[c] && <LuCheck size="12" />}
                {t(`security.classes.${c}`)}
              </HStack>
            ))}
          </HStack>
        </Stack>
      )}
    </Stack>
  )
}

function Intro() {
  const { t } = useTranslation()
  const [scenario, setScenario] = useState<DemoScenario>('unlock')
  const [step, setStep] = useState<DemoStep>('boot')
  const [no3d, setNo3d] = useState(false)
  const onUnsupported = useCallback(() => setNo3d(true), [])
  return (
    <Grid templateColumns={{ base: '1fr', md: '1.4fr 1fr' }} gap="5" alignItems="center">
      <Stack gap="2">
        <Box position="relative" h="60" rounded="lg" overflow="hidden" bg="surface.canvas" borderWidth="1px" borderColor="line.subtle">
          {no3d ? (
            <Box display="grid" placeItems="center" h="full" color="ink.faint" fontSize="sm">
              {t('security.no3d')}
            </Box>
          ) : (
            <Suspense fallback={<Box display="grid" placeItems="center" h="full"><Spinner size="sm" color="ink.faint" /></Box>}>
              <SecurityDemo3D key={scenario} scenario={scenario} onStep={setStep} onUnsupported={onUnsupported} />
            </Suspense>
          )}
        </Box>
        <Text minH="10" px="1" fontSize="sm" color="ink.strong" textAlign="center" aria-live="polite">
          {t(`security.demo.${step}`)}
        </Text>
        <SegmentGroup.Root size="xs" value={scenario} onValueChange={(e) => e.value && setScenario(e.value as DemoScenario)} alignSelf="center">
          <SegmentGroup.Indicator />
          <SegmentGroup.Items items={[{ value: 'unlock', label: t('security.demoUnlock') }, { value: 'fail', label: t('security.demoFail') }]} />
        </SegmentGroup.Root>
      </Stack>
      <Stack gap="3" fontSize="sm">
        <Text color="ink.text">{t('security.introLead')}</Text>
        {(['protects', 'typed', 'fails', 'lost'] as const).map((k) => (
          <HStack key={k} gap="2.5" align="flex-start">
            <Box color={k === 'lost' ? 'fg.warning' : 'green.500'} mt="0.5" flexShrink={0}>
              {k === 'lost' ? <LuTriangleAlert /> : <LuCircleCheck />}
            </Box>
            <Text color="ink.muted">{t(`security.intro.${k}`)}</Text>
          </HStack>
        ))}
      </Stack>
    </Grid>
  )
}

export interface AutoLock {
  on: boolean
  minutes: number
}

function Options({ autoLock, onChange }: { autoLock: AutoLock; onChange: (a: AutoLock) => void }) {
  const { t } = useTranslation()
  return (
    <Stack gap="4">
      <HStack gap="3" p="3" rounded="md" borderWidth="1px" borderColor={autoLock.on ? 'brand.solid' : 'line.subtle'}>
        <Stack gap="0.5" flex="1">
          <Text fontSize="sm" fontWeight="600" color="ink.strong">
            {t('security.autoLock')}
          </Text>
          <Text fontSize="xs" color="ink.muted">
            {t('security.autoLockHint')}
          </Text>
        </Stack>
        {autoLock.on && (
          <NativeSelect.Root size="xs" w="28">
            <NativeSelect.Field value={autoLock.minutes} aria-label={t('security.autoLockAfter')} onChange={(e) => onChange({ ...autoLock, minutes: Number(e.currentTarget.value) })}>
              {[5, 15, 30, 60, 120].map((m) => (
                <option key={m} value={m}>
                  {t('security.minutes', { count: m })}
                </option>
              ))}
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
        )}
        <Switch.Root colorPalette="brand" checked={autoLock.on} onCheckedChange={(e) => onChange({ ...autoLock, on: e.checked })}>
          <Switch.HiddenInput />
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Label srOnly>{t('security.autoLock')}</Switch.Label>
        </Switch.Root>
      </HStack>
      <Text fontSize="xs" color="ink.muted">
        {t('security.lockKeyHint')}
      </Text>
    </Stack>
  )
}

/** Typing the passphrase on the keyboard (first time or the repetition). */
function PassphraseStep({ step, sec, notice }: { step: 'choose' | 'repeat'; sec: SecurityStatus; notice: string | null }) {
  const { t } = useTranslation()
  const choose = step === 'choose'
  return (
    <Stack gap="4" align="center" textAlign="center">
      <Box display="grid" placeItems="center" boxSize="12" rounded="full" bg="brand.subtle" color="brand.fg">
        <LuKeyboard size="22" />
      </Box>
      <Stack gap="1">
        <Text fontSize="md" fontWeight="600" color="ink.strong">
          {choose ? t('security.chooseTitle') : t('security.repeatTitle')}
        </Text>
        <Text fontSize="sm" color="ink.muted" maxW="lg">
          {choose ? t('security.chooseText') : t('security.repeatText')}
        </Text>
      </Stack>
      {notice && (
        <Text fontSize="sm" color="fg.error">
          {notice}
        </Text>
      )}
      <Typing sec={sec} confirm={!choose} />
      {choose && (
        <Stack gap="1" fontSize="xs" color="ink.faint" maxW="lg">
          <Text>{t('security.tipLong')}</Text>
          <Text>{t('security.tipKeyboard')}</Text>
        </Stack>
      )}
    </Stack>
  )
}

function EncryptStep({ done }: { done: boolean }) {
  const { t } = useTranslation()
  return (
    <Stack gap="3" align="center" textAlign="center" py="6">
      {done ? (
        <Box color="green.500">
          <LuCircleCheck size="40" />
        </Box>
      ) : (
        <Spinner size="lg" color="brand.solid" />
      )}
      <Text fontSize="md" fontWeight="600" color="ink.strong">
        {done ? t('security.doneTitle') : t('security.encrypting')}
      </Text>
      <Text fontSize="sm" color="ink.muted" maxW="md">
        {done ? t('security.doneText') : t('security.encryptingText')}
      </Text>
    </Stack>
  )
}

/** The step a wizard is on: what the user started, then what the keyboard reports. */
function currentStep(phase: 'intro' | 'enroll' | 'encrypt', sec: SecurityStatus): Step {
  if (phase !== 'enroll') return phase
  if (sec.enroll === 'match') return 'options'
  return sec.enroll === 'confirm' ? 'repeat' : 'choose'
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Step by step: what it does (3D demo), choose a passphrase on the keyboard, repeat it, options,
 * encrypt. Cancelling stops the keyboard's capture.
 */
export function EncryptWizard({ open, onClose, onEncrypted }: { open: boolean; onClose: () => void; onEncrypted: (autoLock: AutoLock) => void }) {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  /** What the user started; the passphrase steps follow the keyboard. */
  const [phase, setPhase] = useState<'intro' | 'enroll' | 'encrypt'>('intro')
  const [autoLock, setAutoLock] = useState<AutoLock>({ on: true, minutes: 30 })
  const sec = useSecurity(open && phase !== 'intro')
  const step = currentStep(phase, sec)
  const notice = step === 'choose' ? ({ tooShort: t('security.tooShort'), mismatch: t('security.mismatch') } as Record<string, string>)[sec.enroll] ?? null : null
  const done = phase === 'encrypt' && sec.encrypted && !sec.working

  const close = () => {
    if (phase === 'enroll') void api?.cancelEnroll().catch(() => undefined)
    setPhase('intro')
    onClose()
  }
  const begin = async () => {
    const s = await api?.startEnroll().catch(() => null)
    if (s?.enrolling) setPhase('enroll')
    else toaster.create({ type: 'error', title: t('security.enrollError') })
  }
  /** Starts encrypting and waits for the keyboard to finish (it derives the key, then re-seals). */
  const encrypt = async () => {
    if (!api) return
    setPhase('encrypt')
    try {
      await api.enableEncryption(crypto.getRandomValues(new Uint8Array(16)))
      for (let i = 0; i < 200; i++) {
        await sleep(200)
        const s = await api.getSecurity().catch(() => null)
        if (s?.encrypted && !s.working) break
      }
      onEncrypted(autoLock)
    } catch (e) {
      toaster.create({ type: 'error', title: t('security.encryptError'), description: e instanceof Error ? e.message : String(e) })
      setPhase('enroll')
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(e) => !e.open && close()} size="xl" placement="center" closeOnInteractOutside={false}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header flexDirection="column" alignItems="stretch" gap="4">
              <HStack gap="2.5">
                <Box color="brand.fg">
                  <LuShieldCheck size="20" />
                </Box>
                <Dialog.Title fontSize="lg">{t('security.wizardTitle')}</Dialog.Title>
              </HStack>
              <Stepper step={step} />
            </Dialog.Header>
            <Dialog.Body minH="72">
              {step === 'intro' && <Intro />}
              {(step === 'choose' || step === 'repeat') && <PassphraseStep step={step} sec={sec} notice={notice} />}
              {step === 'options' && <Options autoLock={autoLock} onChange={setAutoLock} />}
              {step === 'encrypt' && <EncryptStep done={done} />}
            </Dialog.Body>
            <Dialog.Footer>
              <WizardButtons step={step} done={done} onCancel={close} onStart={() => void begin()} onEncrypt={() => void encrypt()} onFinish={() => { setPhase('intro'); onClose() }} />
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}

function WizardButtons({ step, done, onCancel, onStart, onEncrypt, onFinish }: { step: Step; done: boolean; onCancel: () => void; onStart: () => void; onEncrypt: () => void; onFinish: () => void }) {
  const { t } = useTranslation()
  if (done) {
    return (
      <Button colorPalette="brand" onClick={onFinish}>
        {t('common.close')}
      </Button>
    )
  }
  return (
    <>
      <Button variant="ghost" onClick={onCancel} disabled={step === 'encrypt'}>
        {t('common.cancel')}
      </Button>
      {step === 'intro' && (
        <Button colorPalette="brand" onClick={onStart}>
          {t('security.start')}
        </Button>
      )}
      {step === 'options' && (
        <Button colorPalette="brand" onClick={onEncrypt}>
          <LuShieldCheck /> {t('security.encrypt')}
        </Button>
      )}
    </>
  )
}
