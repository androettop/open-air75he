import { useSyncExternalStore } from 'react'
import type { IconType } from 'react-icons'
import { LuActivity, LuCpu, LuFlaskConical, LuGamepad2, LuGauge, LuLayers, LuLayers2, LuRuler, LuShieldCheck, LuSparkles, LuWorkflow, LuZap } from 'react-icons/lu'

export type RouteId = 'keymap' | 'performance' | 'advanced' | 'lighting' | 'macros' | 'gamepad' | 'routines' | 'security' | 'tester' | 'calibration' | 'experimental' | 'firmware'

/** Texts live in the `routes.<id>.{label,title,description}` i18n keys. */
export interface RouteDef {
  id: RouteId
  icon: IconType
  /** Only available with open-air75he connected. */
  needsCustom: boolean
  /** Shown but not available yet. */
  soon?: boolean
}

export const ROUTES: readonly RouteDef[] = [
  { id: 'keymap', icon: LuLayers, needsCustom: true },
  { id: 'performance', icon: LuGauge, needsCustom: true },
  { id: 'advanced', icon: LuLayers2, needsCustom: true },
  { id: 'lighting', icon: LuSparkles, needsCustom: true },
  { id: 'macros', icon: LuZap, needsCustom: true },
  { id: 'gamepad', icon: LuGamepad2, needsCustom: true },
  { id: 'routines', icon: LuWorkflow, needsCustom: true },
  { id: 'security', icon: LuShieldCheck, needsCustom: true },
  { id: 'tester', icon: LuActivity, needsCustom: true },
  { id: 'calibration', icon: LuRuler, needsCustom: true },
  { id: 'experimental', icon: LuFlaskConical, needsCustom: true },
  { id: 'firmware', icon: LuCpu, needsCustom: false },
]

/** Default view (also for unknown or old links such as `#/home`). */
const DEFAULT_ROUTE: RouteId = 'keymap'

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

/** Functions of the Advanced view (`#/advanced/<tab>`). */
export const ADVANCED_TABS = ['dks', 'modtap', 'toggle', 'pairs'] as const
export type AdvancedTab = (typeof ADVANCED_TABS)[number]

/** Links from before they were grouped. */
const OLD_LINKS: Record<string, AdvancedTab> = { dks: 'dks', snaptap: 'pairs' }

const segments = () => window.location.hash.replace(/^#\/?/, '').split('/')

const parse = (): RouteId => {
  const [id] = segments()
  if (id in OLD_LINKS) return 'advanced'
  return ROUTES.some((r) => r.id === id && !r.soon) ? (id as RouteId) : DEFAULT_ROUTE
}

const parseTab = (): AdvancedTab => {
  const [id, tab] = segments()
  return OLD_LINKS[id] ?? ADVANCED_TABS.find((t) => t === tab) ?? 'dks'
}

/** Function shown in the Advanced view. */
export function useAdvancedTab(): AdvancedTab {
  return useSyncExternalStore(subscribe, parseTab, () => 'dks')
}

export const advancedHref = (tab: AdvancedTab) => `#/advanced/${tab}`

export function useRoute(): RouteId {
  return useSyncExternalStore(subscribe, parse, () => DEFAULT_ROUTE)
}

export const routeHref = (id: RouteId) => `#/${id}`

/** What a view should open with when reached from another one (e.g. a macro slot). */
export interface RouteIntent {
  macroSlot?: number
  /** Palette category to show in Keys & layers. */
  category?: string
}

let intent: { route: RouteId; value: RouteIntent } | null = null

/** Goes to a view, passing it what to open. */
export function navigate(id: RouteId, value: RouteIntent = {}) {
  intent = { route: id, value }
  window.location.hash = routeHref(id)
}

/** Takes the intent left for this view by `navigate` (once). */
export function takeIntent(id: RouteId): RouteIntent {
  if (intent?.route !== id) return {}
  const v = intent.value
  intent = null
  return v
}
