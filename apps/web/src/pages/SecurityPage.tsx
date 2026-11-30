import { useCallback, useState, type ReactNode } from 'react'
import { Box, Button, HStack, Kbd, Stack, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { LuCircleCheck, LuKeyRound, LuLock, LuLockOpen, LuShield, LuShieldAlert, LuShieldCheck, LuShieldOff, LuTimer, LuTrash2, LuTriangleAlert } from 'react-icons/lu'
import { ROUTINE_SLOTS, type Air75Device, type SecurityStatus } from '@open-air75he/protocol'
import { TEMPLATES, toRoutine, updateNode } from '../app/routineModel'
import { KeyboardStage } from '../app/stage'
import { Hint, Panel, Section } from '../components/common/Panel'
import { EncryptWizard, type AutoLock } from '../components/security/EncryptWizard'
import { useConfirm } from '../components/security/useConfirm'
import { useSecurity } from '../components/security/useSecurity'
import { toaster } from '../components/ui/toaster-store'
import { useKeyboard } from '../state/keyboardContext'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

type Tone = 'on' | 'off' | 'warn'
const TONES: Record<Tone, { color: string; bg: string }> = {
  on: { color: 'green.500', bg: 'green.500/12' },
  off: { color: 'ink.muted', bg: 'surface.hover' },
  warn: { color: 'fg.warning', bg: 'bg.warning' },
}

interface Status {
  icon: ReactNode
  tone: Tone
  title: string
  text: string
}

/** What the card says for each state. */
function statusOf(sec: SecurityStatus, safeMode: boolean, t: TFunction): Status {
  if (!sec.encrypted) return { icon: <LuShieldOff size="22" />, tone: 'off', title: t('security.offTitle'), text: t('security.offText') }
  if (sec.available) return { icon: <LuShieldCheck size="22" />, tone: 'on', title: t('security.unlockedTitle'), text: t('security.unlockedText') }
  if (sec.prompting || sec.working) return { icon: <LuKeyRound size="22" />, tone: 'warn', title: t('security.promptTitle'), text: t('security.promptText', { count: sec.attemptsLeft }) }
  return { icon: <LuShieldAlert size="22" />, tone: 'warn', title: t('security.lockedOutTitle'), text: safeMode ? t('security.safeModeText') : t('security.lockedOutText') }
}

function StatusCard({ icon, tone, title, text }: Status) {
  const c = TONES[tone]
  return (
    <HStack gap="3.5" align="flex-start">
      <Box display="grid" placeItems="center" boxSize="12" rounded="xl" flexShrink={0} color={c.color} bg={c.bg}>
        {icon}
      </Box>
      <Stack gap="1" minW="0">
        <Text fontSize="md" fontWeight="600" color="ink.strong">
          {title}
        </Text>
        <Text fontSize="sm" color="ink.muted">
          {text}
        </Text>
      </Stack>
    </HStack>
  )
}

function Fact({ ok, children }: { ok: boolean; children: string }) {
  return (
    <HStack gap="2" align="flex-start" fontSize="sm">
      <Box color={ok ? 'green.500' : 'fg.warning'} mt="0.5" flexShrink={0}>
        {ok ? <LuCircleCheck /> : <LuTriangleAlert />}
      </Box>
      <Text color="ink.muted">{children}</Text>
    </HStack>
  )
}

/** Auto-lock: a routine "idle N minutes → lock" in the first free routine slot. */
async function addAutoLock(api: Air75Device, minutes: number, t: TFunction) {
  const list = await api.getRoutineSummaries(ROUTINE_SLOTS)
  const free = list.findIndex((r) => r === null)
  if (free < 0) {
    toaster.create({ type: 'warning', title: t('security.noRoutineSlot') })
    return
  }
  const r = TEMPLATES.autoLock.build(t('routines.template.autoLock').slice(0, 12))
  const trigger = r.nodes[0]
  const timed = trigger ? updateNode(r, trigger.id, (n) => ({ ...n, args: [minutes * 60] })) : r
  await api.setRoutine(free, toRoutine(timed))
  toaster.create({ type: 'success', title: t('security.autoLockAdded', { minutes, n: free + 1 }) })
}

interface ActionsProps {
  sec: SecurityStatus
  onEnable: () => void
  onLock: () => void
  onAutoLock: () => void
  onDisable: () => void
  onWipe: () => void
}

/** What can be done in each state. */
function Actions({ sec, onEnable, onLock, onAutoLock, onDisable, onWipe }: ActionsProps) {
  const { t } = useTranslation()
  if (!sec.encrypted) {
    return (
      <Stack gap="3">
        <Button colorPalette="brand" alignSelf="flex-start" onClick={onEnable} disabled={!sec.available}>
          <LuShieldCheck /> {t('security.enable')}
        </Button>
        <Hint>{sec.available ? t('security.enableHint') : t('security.enableUnavailable')}</Hint>
      </Stack>
    )
  }
  if (sec.available) {
    return (
      <Stack gap="2" align="flex-start">
        <Button size="sm" variant="outline" onClick={onLock}>
          <LuLock /> {t('security.lockNow')}
        </Button>
        <Button size="sm" variant="outline" onClick={onAutoLock}>
          <LuTimer /> {t('security.addAutoLock')}
        </Button>
        <Button size="sm" variant="ghost" color="ink.muted" onClick={onDisable}>
          <LuShieldOff /> {t('security.disable')}
        </Button>
      </Stack>
    )
  }
  if (sec.prompting || sec.working) {
    return (
      <HStack gap="2" fontSize="sm" color="ink.muted">
        <LuKeyRound />
        <Text>{sec.working ? t('security.checking') : t('security.typeOnKeyboard', { count: sec.length })}</Text>
      </HStack>
    )
  }
  return (
    <Stack gap="2" align="flex-start">
      <Button size="sm" colorPalette="brand" onClick={onLock}>
        <LuLockOpen /> {t('security.tryAgain')}
      </Button>
      <Hint>{t('security.tryAgainHint')}</Hint>
      <Button size="sm" variant="outline" colorPalette="red" onClick={onWipe}>
        <LuTrash2 /> {t('security.wipe')}
      </Button>
      <Hint>{t('security.wipeHint')}</Hint>
    </Stack>
  )
}

export default function SecurityPage() {
  const { t } = useTranslation()
  const { api, info } = useKeyboard()
  const sec = useSecurity()
  const confirm = useConfirm()
  const [wizard, setWizard] = useState(false)

  const autoLock = useCallback(
    (minutes: number) => {
      if (api) void addAutoLock(api, minutes, t).catch((e: unknown) => toaster.create({ type: 'error', title: t('security.autoLockError'), description: errorText(e) }))
    },
    [api, t],
  )
  const onEncrypted = useCallback((a: AutoLock) => a.on && autoLock(a.minutes), [autoLock])
  const lock = () => void api?.lock().catch((e: unknown) => toaster.create({ type: 'error', title: t('security.lockError'), description: errorText(e) }))
  const ask = async (purpose: 'disable' | 'wipe') => {
    const ok = await confirm.ask(purpose).catch(() => false)
    if (ok) toaster.create({ type: 'success', title: purpose === 'disable' ? t('security.disabled') : t('security.wiped') })
  }

  return (
    <>
      <KeyboardStage ariaLabel={t('security.keyboardAria')} />
      <Panel columns="minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1fr)" flex="1" minH="0">
        <Section title={t('security.title')}>
          <StatusCard {...statusOf(sec, info?.safeMode ?? false, t)} />
          {sec.encrypted && (
            <Text fontSize="xs" color="ink.faint" fontFamily="mono">
              AES-256 · PBKDF2-SHA256 · {sec.iterations.toLocaleString()} {t('security.iterations')}
            </Text>
          )}
        </Section>
        <Section title={t('security.actions')}>
          <Actions sec={sec} onEnable={() => setWizard(true)} onLock={lock} onAutoLock={() => autoLock(30)} onDisable={() => void ask('disable')} onWipe={() => void ask('wipe')} />
        </Section>
        <Section title={t('security.about')} overflowY="auto">
          <Stack gap="2">
            <Fact ok>{t('security.factEncrypted')}</Fact>
            <Fact ok>{t('security.factNotSent')}</Fact>
            <Fact ok>{t('security.factConfirm')}</Fact>
            <Fact ok={false}>{t('security.factLost')}</Fact>
            <HStack gap="2" fontSize="sm" color="ink.muted">
              <LuShield />
              <Text>
                {t('security.factLockKey')} <Kbd size="sm">{t('security.lockKeyName')}</Kbd>
              </Text>
            </HStack>
          </Stack>
        </Section>
      </Panel>
      <EncryptWizard open={wizard} onClose={() => setWizard(false)} onEncrypted={onEncrypted} />
      {confirm.dialog}
    </>
  )
}
