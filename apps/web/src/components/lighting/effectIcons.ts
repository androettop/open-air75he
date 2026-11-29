import type { IconType } from 'react-icons'
import { LuCircleDot, LuCloudRain, LuFlower2, LuGrid3X3, LuLightbulb, LuMoon, LuPaintbrush, LuPiano, LuPowerOff, LuRainbow, LuSailboat, LuSparkles, LuTarget, LuWaves } from 'react-icons/lu'
import { TbAccessPoint, TbArrowBigRightLines, TbArrowsMoveVertical, TbFountain, TbGalaxy, TbLungs, TbRotate360, TbStairs, TbStars, TbWaveSawTool } from 'react-icons/tb'
import type { KeyEffectId, SideEffectId } from '@open-air75he/protocol'

/** Icons (Lucide, Tabler) for each key effect. */
export const KEY_EFFECT_ICONS: Record<KeyEffectId, IconType> = {
  custom: LuPaintbrush,
  static: LuLightbulb,
  staircase: TbStairs,
  spectrum: LuRainbow,
  breathing: TbLungs,
  hundredFlowers: LuFlower2,
  wave: LuWaves,
  upDownWave: TbArrowsMoveVertical,
  fountain: TbFountain,
  galaxy: TbGalaxy,
  rotation: TbRotate360,
  tide: LuMoon,
  seaWave: LuSailboat,
  flowingLight: TbArrowBigRightLines,
  fallingRain: LuCloudRain,
  waveBand: TbWaveSawTool,
  starry: TbStars,
  firework: LuSparkles,
  ripple: TbAccessPoint,
  constantRipple: LuTarget,
  singlePoint: LuCircleDot,
  grid: LuGrid3X3,
  piano: LuPiano,
}

/**
 * Display order of the key effects: per-key colours (painted) first, then solid ones, animations
 * and the ones that react to key presses. (The record above is written in this order.)
 */
export const KEY_EFFECT_ORDER = Object.keys(KEY_EFFECT_ICONS) as KeyEffectId[]

/** Icons for each side bar effect. */
export const SIDE_EFFECT_ICONS: Record<SideEffectId, IconType> = {
  flowingLight: TbArrowBigRightLines,
  neon: LuRainbow,
  static: LuLightbulb,
  breathe: TbLungs,
  off: LuPowerOff,
}
