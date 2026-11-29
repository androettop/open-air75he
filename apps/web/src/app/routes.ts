import { useSyncExternalStore } from 'react'
import type { IconType } from 'react-icons'
import { LuActivity, LuCpu, LuGauge, LuKeyboard, LuLayers, LuRuler, LuSparkles, LuSwords } from 'react-icons/lu'

export type RouteId = 'keymap' | 'performance' | 'snaptap' | 'lighting' | 'tester' | 'calibration' | 'firmware'

/** Texts live in the `routes.<id>.{label,title,description}` i18n keys. */
export interface RouteDef {
  id: RouteId
  icon: IconType
  /** Only available with open-air75he connected. */
  needsCustom: boolean
}

export const ROUTES: readonly RouteDef[] = [
  { id: 'keymap', icon: LuLayers, needsCustom: true },
  { id: 'performance', icon: LuGauge, needsCustom: true },
  { id: 'snaptap', icon: LuSwords, needsCustom: true },
  { id: 'lighting', icon: LuSparkles, needsCustom: true },
  { id: 'tester', icon: LuActivity, needsCustom: true },
  { id: 'calibration', icon: LuRuler, needsCustom: true },
  { id: 'firmware', icon: LuCpu, needsCustom: false },
]

export const KEYBOARD_ICON = LuKeyboard

/** Default view (also for unknown or old links such as `#/home`). */
export const DEFAULT_ROUTE: RouteId = 'keymap'

const parse = (): RouteId => {
  const id = window.location.hash.replace(/^#\/?/, '')
  return ROUTES.some((r) => r.id === id) ? (id as RouteId) : DEFAULT_ROUTE
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useRoute(): RouteId {
  return useSyncExternalStore(subscribe, parse, () => DEFAULT_ROUTE)
}

export const routeHref = (id: RouteId) => `#/${id}`

export const navigate = (id: RouteId) => {
  window.location.hash = `/${id}`
}
