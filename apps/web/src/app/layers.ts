import { LAYER_COLORS } from '../theme/system'

export const layerColor = (layer: number) => LAYER_COLORS[layer % LAYER_COLORS.length]

/** i18n key with each layer's short name (0..2: switch positions, 3: default Fn layer). */
export const layerNameKey = (layer: number) => `layers.names.${layer}`
