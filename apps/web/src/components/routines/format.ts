import { KEY_EFFECTS, KEY_EFFECT_NAMES, KEY_LAYOUT, describeKeycode, type Locale, type MacroSummary, type ParamKind, type RoutineSummary } from '@open-air75he/protocol'
import type { TFunction } from 'i18next'
import { keyName } from '../../app/keys'
import { hsvCss } from '../../app/keys'

export interface FormatCtx {
  t: TFunction
  locale: Locale
  macros: readonly (MacroSummary | null)[]
  routines: readonly (RoutineSummary | null)[]
}

const OPS_COMPARE = ['=', '≠', '<', '>', '≤', '≥']
const OPS_MATH = ['+', '−', '×', '÷', 'mod', 'min', 'max']

/** Color of a hue parameter (for the swatch), or null for non-hue values. */
export function hueColor(kind: ParamKind, v: number): string | null {
  if (kind !== 'hue' && kind !== 'hueWhite') return null
  if (v < 0) return '#ffffff'
  return hsvCss(((v % 256) + 256) % 256, 255, 255)
}

/** A parameter value as shown on the node card. */
export function formatArg(kind: ParamKind, v: number, c: FormatCtx): string {
  const { t, locale } = c
  switch (kind) {
    case 'key': {
      const k = KEY_LAYOUT[v]
      return k ? keyName(k.name, locale) : `#${v}`
    }
    case 'keycode': {
      const d = describeKeycode(v & 0xffff)
      return d.name[locale]
    }
    case 'layer':
      return t(`layers.names.${v & 7}`)
    case 'mode':
      return `M${v + 1}`
    case 'modeAny':
      return v < 0 ? t('routines.any') : `M${v + 1}`
    case 'ms':
      return `${v} ms`
    case 'seconds':
      return `${v} s`
    case 'percent':
      return `${v} %`
    case 'hue':
      return `${Math.round(((((v % 256) + 256) % 256) / 256) * 360)}°`
    case 'hueWhite':
      return v < 0 ? t('routines.white') : `${Math.round(((((v % 256) + 256) % 256) / 256) * 360)}°`
    case 'effect': {
      const e = KEY_EFFECTS.find((f) => f.mode === v)
      return e ? KEY_EFFECT_NAMES[e.id][locale] : String(v)
    }
    case 'variable':
      return `V${v + 1}`
    case 'compare':
      return OPS_COMPARE[v] ?? '?'
    case 'math':
      return OPS_MATH[v] ?? '?'
    case 'macro': {
      const m = c.macros[v]
      return m ? m.name || t('macros.unnamed', { n: v + 1 }) : t('macros.keyEmpty', { n: v + 1 })
    }
    case 'routine': {
      const r = c.routines[v]
      return r?.name || t('routines.unnamed', { n: v + 1 })
    }
    case 'lock':
      return ['Num Lock', 'Caps Lock', 'Scroll Lock'][v] ?? '?'
    case 'onOff':
      return v ? t('routines.on') : t('routines.off')
    case 'layerHow':
    case 'switchHow':
      return t(`routines.how.${v}`)
    default:
      return String(v)
  }
}

export { OPS_COMPARE, OPS_MATH }
