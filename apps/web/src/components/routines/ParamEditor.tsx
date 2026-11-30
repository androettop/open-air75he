import { HStack, Input, NativeSelect, Stack, Switch, Text, chakra } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { KC_BOOTLOADER, KC_NO, KC_TRNS, KEY_EFFECTS, KEY_EFFECT_NAMES, KEY_LAYOUT, MACRO_SLOTS, ROUTINE_SLOTS, ROUTINE_VARS, type ParamDef, type ParamKind } from '@open-air75he/protocol'
import { keyName } from '../../app/keys'
import { useLocale } from '../../i18n'
import { KeyPicker } from '../macros/StepInspector'
import { OPS_COMPARE, OPS_MATH, formatArg, type FormatCtx } from './format'

/** Keycodes a routine may send: anything but "none", transparent and the bootloader. */
const routineKeycode = (code: number) => code !== KC_NO && code !== KC_TRNS && code !== KC_BOOTLOADER

const LAYERS = [0, 1, 2, 3, 4, 5, 6, 7]

function Select({ value, options, onChange, label }: { value: number; options: { value: number; label: string }[]; onChange: (v: number) => void; label: string }) {
  return (
    <NativeSelect.Root size="xs">
      <NativeSelect.Field value={value} aria-label={label} onChange={(e) => onChange(Number(e.currentTarget.value))}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  )
}

function NumberField({ value, min, max, unit, label, onChange }: { value: number; min: number; max: number; unit?: string; label: string; onChange: (v: number) => void }) {
  return (
    <HStack gap="1.5">
      <Input
        type="number"
        size="xs"
        w="24"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Math.round(Number(e.currentTarget.value) || 0))))}
      />
      {unit && (
        <Text fontSize="xs" color="ink.muted">
          {unit}
        </Text>
      )}
    </HStack>
  )
}

/** Hue slider over the rainbow; with `white`, a switch for white instead. */
function HueField({ value, white, label, onChange }: { value: number; white: boolean; label: string; onChange: (v: number) => void }) {
  const { t } = useTranslation()
  const isWhite = white && value < 0
  return (
    <Stack gap="1.5">
      {!isWhite && (
        <chakra.input
          type="range"
          min={0}
          max={255}
          value={value}
          aria-label={label}
          onChange={(e) => onChange(Number(e.currentTarget.value))}
          w="full"
          h="3"
          rounded="full"
          appearance="none"
          cursor="pointer"
          style={{ background: 'linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
        />
      )}
      {white && (
        <Switch.Root size="sm" colorPalette="brand" checked={isWhite} onCheckedChange={(e) => onChange(e.checked ? -1 : 0)}>
          <Switch.HiddenInput />
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Label fontSize="xs">{t('routines.white')}</Switch.Label>
        </Switch.Root>
      )}
    </Stack>
  )
}

export interface ParamEditorProps {
  param: ParamDef
  value: number
  fmt: FormatCtx
  onChange: (v: number) => void
}

interface EditorCtx extends ParamEditorProps {
  label: string
  locale: ReturnType<typeof useLocale>
  hint: string
  /** Options with their card labels. */
  opts: (values: number[]) => { value: number; label: string }[]
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const select = (values: number[]) => (c: EditorCtx) => <Select value={c.value} label={c.label} onChange={c.onChange} options={c.opts(values)} />
const number = (min: number, max: number, unit?: string) => (c: EditorCtx) => <NumberField value={c.value} min={min} max={max} unit={unit} label={c.label} onChange={c.onChange} />
const hue = (c: EditorCtx) => <HueField value={c.value} white={c.param.kind === 'hueWhite'} label={c.label} onChange={c.onChange} />

/** Editor of each parameter kind. */
const EDITORS: Record<ParamKind, (c: EditorCtx) => ReactNode> = {
  key: (c) => <Select value={c.value} label={c.label} onChange={c.onChange} options={KEY_LAYOUT.map((k) => ({ value: k.index, label: keyName(k.name, c.locale) }))} />,
  keycode: (c) => <KeyPicker value={c.value & 0xffff} onPick={c.onChange} filter={routineKeycode} hint={c.hint} />,
  layer: select(LAYERS),
  mode: select([0, 1, 2]),
  modeAny: select([-1, 0, 1, 2]),
  ms: number(0, 32767, 'ms'),
  seconds: number(1, 32767, 's'),
  percent: number(0, 100, '%'),
  byte: number(0, 255),
  number: number(-32768, 32767),
  hue,
  hueWhite: hue,
  effect: (c) => <Select value={c.value} label={c.label} onChange={c.onChange} options={KEY_EFFECTS.map((e) => ({ value: e.mode, label: KEY_EFFECT_NAMES[e.id][c.locale] }))} />,
  variable: select(range(ROUTINE_VARS)),
  compare: (c) => <Select value={c.value} label={c.label} onChange={c.onChange} options={OPS_COMPARE.map((o, i) => ({ value: i, label: o }))} />,
  math: (c) => <Select value={c.value} label={c.label} onChange={c.onChange} options={OPS_MATH.map((o, i) => ({ value: i, label: o }))} />,
  macro: select(range(MACRO_SLOTS)),
  routine: select(range(ROUTINE_SLOTS)),
  lock: select([0, 1, 2]),
  onOff: select([1, 0]),
  layerHow: select([0, 1, 2]),
  switchHow: select([0, 1, 2]),
}

/** Editor for one constant parameter, by kind. */
export function ParamEditor(props: ParamEditorProps) {
  const { t } = useTranslation()
  const locale = useLocale()
  const { param, fmt } = props
  const ctx: EditorCtx = {
    ...props,
    label: t(`routines.params.${param.id}`),
    locale,
    hint: t('routines.keycodeHint'),
    opts: (values) => values.map((v) => ({ value: v, label: formatArg(param.kind, v, fmt) })),
  }
  return <>{EDITORS[param.kind](ctx)}</>
}
