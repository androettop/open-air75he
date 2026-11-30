import { useRef } from 'react'
import { Box, Button, HStack, IconButton, Menu, Portal } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuCircle, LuDownload, LuEllipsis, LuEraser, LuHourglass, LuKeyboard, LuPlay, LuPlus, LuSquare, LuTrash2, LuUpload, LuWandSparkles, LuZap } from 'react-icons/lu'
import type { MacroStep } from '@open-air75he/protocol'
import { REC_COLOR } from './StepsBox'

export interface MacroToolbarProps {
  /** The macro has loaded (editing is possible). */
  ready: boolean
  recording: boolean
  /** The slot holds a stored macro. */
  exists: boolean
  hasSteps: boolean
  hasWaits: boolean
  playing: boolean
  onRecord: () => void
  onStopRecording: () => void
  onAdd: (step: MacroStep) => void
  onPlay: () => void
  onSimplify: () => void
  onRemoveWaits: () => void
  onClear: () => void
  onImport: (file: File) => void
  onExport: () => void
  onAssign: () => void
  onDelete: () => void
}

/** New steps to add from the menu (the key is changed afterwards in the inspector). */
const NEW_STEPS: { id: MacroStep['kind']; step: MacroStep }[] = [
  { id: 'tap', step: { kind: 'tap', code: 0x04 } },
  { id: 'down', step: { kind: 'down', code: 0xe0 } },
  { id: 'up', step: { kind: 'up', code: 0xe0 } },
  { id: 'wait', step: { kind: 'wait', ms: 100 } },
]
const STEP_ICON = { tap: <LuKeyboard />, down: '↓', up: '↑', wait: <LuHourglass /> }

/** Record, add, try, and the less frequent actions in a menu. */
export function MacroToolbar(p: MacroToolbarProps) {
  const { t } = useTranslation()
  const fileInput = useRef<HTMLInputElement>(null)
  const idle = p.ready && !p.recording
  return (
    <HStack gap="1.5">
      {p.recording ? (
        <Button size="xs" colorPalette="red" onClick={p.onStopRecording}>
          <LuSquare /> {t('macros.stop')}
        </Button>
      ) : (
        <Button size="xs" variant="outline" disabled={!p.ready} onClick={p.onRecord}>
          <Box color={REC_COLOR}>
            <LuCircle fill="currentColor" />
          </Box>
          {t('macros.record')}
        </Button>
      )}
      <Menu.Root positioning={{ placement: 'bottom-start' }}>
        <Menu.Trigger asChild>
          <Button size="xs" variant="outline" disabled={!idle}>
            <LuPlus /> {t('macros.addStep')}
          </Button>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content minW="44">
              {NEW_STEPS.map((n) => (
                <Menu.Item key={n.id} value={n.id} onSelect={() => p.onAdd({ ...n.step })}>
                  {STEP_ICON[n.id]} {t(`macros.kind_${n.id}`)}
                </Menu.Item>
              ))}
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
      <Button size="xs" variant="outline" disabled={!p.exists || !idle || !p.hasSteps} onClick={p.onPlay} title={t('macros.playHint')}>
        {p.playing ? <LuSquare /> : <LuPlay />} {p.playing ? t('macros.stop') : t('macros.play')}
      </Button>
      <Menu.Root positioning={{ placement: 'bottom-start' }}>
        <Menu.Trigger asChild>
          <IconButton size="xs" variant="ghost" aria-label={t('macros.more')} disabled={!idle}>
            <LuEllipsis />
          </IconButton>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content minW="56">
              <Menu.Item value="simplify" disabled={!p.hasSteps} onSelect={p.onSimplify}>
                <LuWandSparkles /> {t('macros.simplify')}
              </Menu.Item>
              <Menu.Item value="nowaits" disabled={!p.hasWaits} onSelect={p.onRemoveWaits}>
                <LuHourglass /> {t('macros.removeWaits')}
              </Menu.Item>
              <Menu.Item value="clear" disabled={!p.hasSteps} onSelect={p.onClear}>
                <LuEraser /> {t('macros.clearSteps')}
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item value="import" onSelect={() => fileInput.current?.click()}>
                <LuUpload /> {t('macros.import')}
              </Menu.Item>
              <Menu.Item value="export" disabled={!p.hasSteps} onSelect={p.onExport}>
                <LuDownload /> {t('macros.export')}
              </Menu.Item>
              <Menu.Item value="assign" onSelect={p.onAssign}>
                <LuZap /> {t('macros.assign')}
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item value="delete" disabled={!p.exists} color="fg.error" _hover={{ bg: 'bg.error', color: 'fg.error' }} onSelect={p.onDelete}>
                <LuTrash2 /> {t('macros.delete')}
              </Menu.Item>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (f) p.onImport(f)
        }}
      />
    </HStack>
  )
}
