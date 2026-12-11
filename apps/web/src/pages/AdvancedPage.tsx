import type { ComponentType } from 'react'
import { useAdvancedTab, type AdvancedTab } from '../app/routes'
import DksPage from './DksPage'
import SnapTapPage from './SnapTapPage'
import { ModTapPage, ToggleKeyPage } from './TapKeysPage'

const PAGES: Record<AdvancedTab, ComponentType> = { dks: DksPage, modtap: ModTapPage, toggle: ToggleKeyPage, pairs: SnapTapPage }

/** Functions that change how single keys behave, one at a time (see `AdvancedNav`). */
export default function AdvancedPage() {
  const tab = useAdvancedTab()
  const Page = PAGES[tab]
  return <Page key={tab} />
}
