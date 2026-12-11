import { useRef, useState, type FormEvent } from 'react'
import { Box, Button, CloseButton, Dialog, Field, HStack, IconButton, Input, Kbd, Menu, Portal, Spinner, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCheck, LuChevronDown, LuDownload, LuGamepad2, LuLanguages, LuPencil, LuRedo2, LuRotateCcw, LuUndo2, LuUpload } from 'react-icons/lu'
import { LANGUAGES, useLocale } from '../i18n'
import { toaster } from '../components/ui/toaster-store'
import { Tooltip } from '../components/ui/tooltip'
import { useKeyboard, useKeyboardSelect } from '../state/keyboardContext'
import { useHistoryShortcuts, useHistoryState } from '../state/useHistory'
import { downloadMode, modeFileOf, parseModeFile, ModeFileError } from './modeFile'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Downloads the active mode as a file. */
function useExport() {
  const k = useKeyboard()
  return () => {
    if (k.mode && k.lighting) downloadMode(modeFileOf({ ...k, mode: k.mode, lighting: k.lighting }), k.mode.index)
  }
}

const NAME_MAX = 12

/** Renames the active mode (the name is stored on the keyboard). */
function RenameDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const { mode, setOptions } = useKeyboard()
  if (!mode) return null
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim()
    onClose()
    if (!name || name === mode.name) return
    try {
      await setOptions({ name })
    } catch (err) {
      toaster.create({ type: 'error', title: t('topbar.renameError'), description: errorText(err) })
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={(e) => !e.open && onClose()} size="xs" placement="center">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <chakra.form onSubmit={(e) => void submit(e)}>
              <Dialog.Header>
                <Dialog.Title fontSize="md">{t('topbar.renameTitle', { n: mode.index + 1 })}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Field.Root>
                  <Input name="name" defaultValue={mode.name} maxLength={NAME_MAX} autoComplete="off" data-autofocus />
                  <Field.HelperText>{t('topbar.renameHint')}</Field.HelperText>
                </Field.Root>
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button variant="ghost" size="sm">
                    {t('common.cancel')}
                  </Button>
                </Dialog.ActionTrigger>
                <Button type="submit" colorPalette="brand" size="sm">
                  {t('common.save')}
                </Button>
              </Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" />
              </Dialog.CloseTrigger>
            </chakra.form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}

/** Active mode: switch, game mode, rename, export, import and reset. */
export function ModeMenu() {
  const { t } = useTranslation()
  const { api, info, mode, switchMode, importMode, resetDefaults, setOptions } = useKeyboard()
  const [busy, setBusy] = useState(false)
  /** Every mode's name, read when the menu opens. */
  const [names, setNames] = useState<string[]>([])
  const [renaming, setRenaming] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const exportMode = useExport()
  if (!info || !mode) return null

  const run = async (job: () => Promise<void>, ok: string, fail: string) => {
    setBusy(true)
    try {
      await job()
      toaster.create({ type: 'success', title: ok })
    } catch (e) {
      toaster.create({ type: 'error', title: fail, description: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const data = parseModeFile(await file.text(), info.keys, info.layers)
      await run(() => importMode(data), t('modeFile.imported', { name: data.name }), t('modeFile.importError'))
    } catch (e) {
      const reason = e instanceof ModeFileError ? t(`modeFile.invalid.${e.message}`) : errorText(e)
      toaster.create({ type: 'error', title: t('modeFile.importError'), description: reason })
    }
  }

  const modes = Array.from({ length: info.modes }, (_, i) => ({ id: `M${i + 1}`, index: i }))
  return (
    <>
      <chakra.input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        display="none"
        onChange={(e) => {
          void onFile(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <Menu.Root positioning={{ placement: 'bottom-end' }} onOpenChange={(e) => e.open && void api?.getModeNames().then(setNames, () => undefined)}>
        <Menu.Trigger asChild>
          <Button variant="outline" size="sm" loading={busy}>
            <Box as="span" fontFamily="mono" fontSize="xs" color="brand.fg">
              M{mode.index + 1}
            </Box>
            {mode.name}
            <LuChevronDown />
          </Button>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content minW="64">
              <Menu.ItemGroup>
                <Menu.ItemGroupLabel>{t('topbar.modes')}</Menu.ItemGroupLabel>
                {modes.map(({ id, index }) => (
                  <Menu.Item
                    key={id}
                    value={id}
                    onSelect={() => index !== mode.index && void run(() => switchMode(index), t('topbar.modeActive', { n: index + 1 }), t('topbar.modeError'))}
                  >
                    <Box as="span" fontFamily="mono" fontSize="xs" color="ink.faint" w="6">
                      {id}
                    </Box>
                    {index === mode.index ? mode.name : names[index] || t('common.mode', { n: index + 1 })}
                    {index === mode.index && (
                      <Box ms="auto" color="brand.solid">
                        <LuCheck />
                      </Box>
                    )}
                  </Menu.Item>
                ))}
              </Menu.ItemGroup>
              <Menu.Separator />
              <Menu.CheckboxItem
                value="gameMode"
                checked={mode.gameMode}
                onCheckedChange={(gameMode) => void setOptions({ gameMode }).catch((e: unknown) => toaster.create({ type: 'error', title: t('topbar.gameModeError'), description: errorText(e) }))}
              >
                <LuGamepad2 /> {t('topbar.gameMode')}
                <Box as="span" ms="auto" ps="4" fontSize="xs" color="ink.faint">
                  Fn + G
                </Box>
                <Menu.ItemIndicator />
              </Menu.CheckboxItem>
              <Menu.Separator />
              <Menu.Item value="rename" onSelect={() => setRenaming(true)}>
                <LuPencil /> {t('topbar.rename')}
              </Menu.Item>
              <Menu.Item value="export" onSelect={exportMode}>
                <LuDownload /> {t('modeFile.export')}
              </Menu.Item>
              <Menu.Item value="import" onSelect={() => fileInput.current?.click()}>
                <LuUpload /> {t('modeFile.import')}
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item value="reset" color="fg.error" onSelect={() => void run(resetDefaults, t('topbar.resetDone'), t('topbar.resetError'))}>
                <LuRotateCcw /> {t('topbar.reset')}
              </Menu.Item>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
      <RenameDialog open={renaming} onClose={() => setRenaming(false)} />
    </>
  )
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const SHORTCUTS = IS_MAC ? { undo: '⌘Z', redo: '⇧⌘Z' } : { undo: 'Ctrl+Z', redo: 'Ctrl+Y' }

/** Undo and redo buttons; also installs the keyboard shortcuts. */
export function HistoryButtons() {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  const undo = useKeyboardSelect((k) => k.undo)
  const redo = useKeyboardSelect((k) => k.redo)
  const { canUndo, canRedo } = useHistoryState()
  const run = (job: () => Promise<void>) =>
    void job().catch((e: unknown) => toaster.create({ type: 'error', title: t('history.error'), description: errorText(e) }))
  useHistoryShortcuts(
    () => run(undo),
    () => run(redo),
  )
  if (!api) return null
  const items = [
    { id: 'undo', icon: <LuUndo2 />, enabled: canUndo, job: undo },
    { id: 'redo', icon: <LuRedo2 />, enabled: canRedo, job: redo },
  ] as const
  return (
    <HStack gap="0.5">
      {items.map((it) => (
        <Tooltip
          key={it.id}
          openDelay={300}
          content={
            <HStack gap="2">
              {t(`history.${it.id}`)}
              <Kbd size="sm">{SHORTCUTS[it.id]}</Kbd>
            </HStack>
          }
        >
          <IconButton size="sm" variant="ghost" color="ink.muted" aria-label={t(`history.${it.id}`)} disabled={!it.enabled} onClick={() => run(it.job)}>
            {it.icon}
          </IconButton>
        </Tooltip>
      ))}
    </HStack>
  )
}

/** Autosave status (there is no save button: changes persist automatically). */
export function SaveStatus() {
  const { t } = useTranslation()
  const api = useKeyboardSelect((k) => k.api)
  const unsaved = useKeyboardSelect((k) => k.unsaved)
  if (!api) return null
  return (
    <HStack gap="1.5" fontSize="xs" color="ink.faint" minW="24" aria-live="polite">
      {unsaved ? <Spinner size="xs" /> : <LuCheck />}
      <Text>{unsaved ? t('topbar.saving') : t('topbar.saved')}</Text>
    </HStack>
  )
}

export function LanguageMenu() {
  const { t, i18n } = useTranslation()
  const locale = useLocale()
  return (
    <Menu.Root positioning={{ placement: 'bottom-end' }}>
      <Menu.Trigger asChild>
        <Button variant="ghost" size="sm" color="ink.muted" aria-label={t('topbar.language')} px="2">
          <LuLanguages />
          <Box as="span" fontSize="xs" fontFamily="mono" textTransform="uppercase">
            {locale}
          </Box>
        </Button>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            {LANGUAGES.map((l) => (
              <Menu.Item key={l.code} value={l.code} onSelect={() => void i18n.changeLanguage(l.code)}>
                {l.label}
                {l.code === locale && (
                  <Box ms="auto" color="brand.solid">
                    <LuCheck />
                  </Box>
                )}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  )
}
