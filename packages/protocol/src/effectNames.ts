/** Localized names of the lighting effects (shared by the configurator and the effect keycodes). */

import type { Localized } from './locales'

export const KEY_EFFECT_NAMES = {
  spectrum: { es: 'Espectro', en: 'Spectrum', pt: 'Espectro', fr: 'Spectre', de: 'Spektrum', ja: 'スペクトラム', zh: '光谱' },
  staircase: { es: 'Escalera', en: 'Staircase', pt: 'Escada', fr: 'Escalier', de: 'Treppe', ja: '階段', zh: '阶梯' },
  static: { es: 'Fijo', en: 'Static', pt: 'Fixo', fr: 'Fixe', de: 'Statisch', ja: '固定', zh: '常亮' },
  breathing: { es: 'Respiración', en: 'Breathing', pt: 'Respiração', fr: 'Respiration', de: 'Atmen', ja: '呼吸', zh: '呼吸' },
  hundredFlowers: { es: 'Cien flores', en: 'Hundred flowers', pt: 'Cem flores', fr: 'Cent fleurs', de: 'Hundert Blumen', ja: '百花', zh: '百花' },
  custom: { es: 'Por tecla', en: 'Per key', pt: 'Por tecla', fr: 'Par touche', de: 'Pro Taste', ja: 'キーごと', zh: '逐键' },
  wave: { es: 'Ola', en: 'Wave', pt: 'Onda', fr: 'Vague', de: 'Welle', ja: 'ウェーブ', zh: '波浪' },
  upDownWave: { es: 'Ola vertical', en: 'Up & down wave', pt: 'Onda vertical', fr: 'Vague verticale', de: 'Vertikale Welle', ja: '上下ウェーブ', zh: '上下波浪' },
  fountain: { es: 'Fuente', en: 'Fountain', pt: 'Fonte', fr: 'Fontaine', de: 'Fontäne', ja: '噴水', zh: '喷泉' },
  galaxy: { es: 'Galaxia', en: 'Galaxy', pt: 'Galáxia', fr: 'Galaxie', de: 'Galaxie', ja: 'ギャラクシー', zh: '星系' },
  rotation: { es: 'Rotación', en: 'Rotation', pt: 'Rotação', fr: 'Rotation', de: 'Rotation', ja: '回転', zh: '旋转' },
  tide: { es: 'Marea', en: 'Tide', pt: 'Maré', fr: 'Marée', de: 'Gezeiten', ja: '潮流', zh: '潮汐' },
  seaWave: { es: 'Oleaje', en: 'Sea wave', pt: 'Ondas do mar', fr: 'Houle', de: 'Brandung', ja: '波', zh: '海浪' },
  ripple: { es: 'Onda', en: 'Ripple', pt: 'Ondulação', fr: 'Onde', de: 'Kräuseln', ja: '波紋', zh: '涟漪' },
  constantRipple: { es: 'Onda continua', en: 'Constant ripple', pt: 'Ondulação contínua', fr: 'Onde continue', de: 'Dauerkräuseln', ja: '連続波紋', zh: '持续涟漪' },
  singlePoint: { es: 'Punto', en: 'Single point', pt: 'Ponto', fr: 'Point', de: 'Einzelpunkt', ja: 'ポイント', zh: '单点' },
  grid: { es: 'Cuadrícula', en: 'Grid', pt: 'Grade', fr: 'Grille', de: 'Raster', ja: 'グリッド', zh: '网格' },
  piano: { es: 'Piano', en: 'Piano', pt: 'Piano', fr: 'Piano', de: 'Klavier', ja: 'ピアノ', zh: '钢琴' },
  flowingLight: { es: 'Luz que corre', en: 'Flowing light', pt: 'Luz corrente', fr: 'Lumière défilante', de: 'Lauflicht', ja: '流れる光', zh: '流光' },
  fallingRain: { es: 'Lluvia', en: 'Falling rain', pt: 'Chuva', fr: 'Pluie', de: 'Regen', ja: '雨', zh: '落雨' },
  waveBand: { es: 'Banda', en: 'Wave band', pt: 'Faixa', fr: 'Bande', de: 'Wellenband', ja: 'ウェーブバンド', zh: '波段' },
  starry: { es: 'Estrellas', en: 'Starry', pt: 'Estrelas', fr: 'Étoiles', de: 'Sternenhimmel', ja: '星空', zh: '星空' },
  firework: { es: 'Fuegos artificiales', en: 'Firework', pt: 'Fogos de artifício', fr: 'Feu d’artifice', de: 'Feuerwerk', ja: '花火', zh: '烟花' },
} as const satisfies Record<string, Localized>

export const SIDE_EFFECT_NAMES = {
  flowingLight: { es: 'Luz que corre', en: 'Flowing light', pt: 'Luz corrente', fr: 'Lumière défilante', de: 'Lauflicht', ja: '流れる光', zh: '流光' },
  neon: { es: 'Neón', en: 'Neon', pt: 'Neon', fr: 'Néon', de: 'Neon', ja: 'ネオン', zh: '霓虹' },
  static: { es: 'Fijo', en: 'Static', pt: 'Fixo', fr: 'Fixe', de: 'Statisch', ja: '固定', zh: '常亮' },
  breathe: { es: 'Respiración', en: 'Breathe', pt: 'Respiração', fr: 'Respiration', de: 'Atmen', ja: '呼吸', zh: '呼吸' },
  off: { es: 'Apagado', en: 'Off', pt: 'Desligado', fr: 'Éteint', de: 'Aus', ja: 'オフ', zh: '关闭' },
} as const satisfies Record<string, Localized>
