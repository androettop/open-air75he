import { createContext, useContext } from 'react'
import type { LayerState } from '@open-air75he/protocol'

export const NO_LAYER_STATE: LayerState = { defaultLayer: 0, mask: 1, switchPosition: 0, mode: 0, configRev: 0, gamepadOn: false, recording: false, playingMacro: null, encrypted: false, dataAvailable: true, readGranted: false, keyboardBusy: false }

export const LiveLayerContext = createContext<LayerState>(NO_LAYER_STATE)

/** Live default layer, active layers, switch position and active mode. */
export function useLayerState(): LayerState {
  return useContext(LiveLayerContext)
}
