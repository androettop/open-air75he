import { HStack, Input, NativeSelect, Switch, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { LuTimer } from 'react-icons/lu'
import { MACRO_REPEATS, type Macro, type MacroRepeat } from '@open-air75he/protocol'

/** Name, repeat mode and fixed timing of the macro. */
export function MacroOptions({ macro, slot, disabled, onChange }: { macro: Macro; slot: number; disabled: boolean; onChange: (m: Macro) => void }) {
  const { t } = useTranslation()
  const fixed = macro.fixedDelay > 0
  return (
    <HStack gap="2" flexWrap="wrap">
      <Input
        size="xs"
        w="40"
        maxLength={12}
        placeholder={t('macros.unnamed', { n: slot + 1 })}
        aria-label={t('macros.name')}
        value={macro.name}
        disabled={disabled}
        onChange={(e) => onChange({ ...macro, name: e.currentTarget.value })}
      />
      <NativeSelect.Root size="xs" w="auto" disabled={disabled}>
        <NativeSelect.Field
          value={macro.repeat}
          aria-label={t('macros.repeat')}
          title={t(`macros.repeatHint_${macro.repeat}`)}
          onChange={(e) => onChange({ ...macro, repeat: e.currentTarget.value as MacroRepeat })}
        >
          {MACRO_REPEATS.map((r) => (
            <option key={r} value={r}>
              {t(`macros.repeat_${r}`)}
            </option>
          ))}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
      <HStack gap="1.5" title={t('macros.fixedDelayHint')}>
        <Switch.Root size="sm" colorPalette="brand" checked={fixed} disabled={disabled} onCheckedChange={(e) => onChange({ ...macro, fixedDelay: e.checked ? 30 : 0 })}>
          <Switch.HiddenInput />
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Label fontSize="xs" color="ink.muted" display="flex" alignItems="center" gap="1">
            <LuTimer /> {t('macros.fixedDelay')}
          </Switch.Label>
        </Switch.Root>
        {fixed && (
          <HStack gap="1">
            <Input
              type="number"
              size="xs"
              w="16"
              min={1}
              max={10000}
              value={macro.fixedDelay}
              disabled={disabled}
              aria-label={t('macros.fixedDelayMs')}
              onChange={(e) => onChange({ ...macro, fixedDelay: Math.min(10000, Math.max(1, Math.round(Number(e.currentTarget.value) || 1))) })}
            />
            <Text fontSize="xs" color="ink.muted">
              ms
            </Text>
          </HStack>
        )}
      </HStack>
    </HStack>
  )
}
