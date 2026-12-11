/** 16-bit firmware keycodes (docs/CONFIG_PROTOCOL.md). */

export const KC_NO = 0x0000
export const KC_TRNS = 0x0001
export const KC_BOOTLOADER = 0x2200
export const KC_MODE = 0x2300
export const KC_GAME_MODE = 0x2400
export const KC_RGB_TOGGLE = 0x2100
export const KC_RGB_BRIGHTER = 0x2101
export const KC_RGB_DIMMER = 0x2102
export const KC_RGB_HUE_UP = 0x2103
export const KC_RGB_HUE_DOWN = 0x2104
export const KC_RGB_NEXT_EFFECT = 0x2105
export const KC_RGB_SPEED_UP = 0x2106
export const KC_RGB_SPEED_DOWN = 0x2107
export const KC_RGB_COLOR_MODE = 0x2108
export const KC_RGB_NEXT_SIDE = 0x2109
export const KC_RGB_SAT_UP = 0x210a
export const KC_RGB_SAT_DOWN = 0x210b
export const KC_RGB_PREV_EFFECT = 0x210c
export const KC_RGB_DIRECTION = 0x210d
export const KC_RGB_MULTICOLOR = 0x210e
export const KC_RGB_PRESET = 0x2110
/** `KC_RGB_KEY_EFFECT + mode`: select a key effect. */
export const KC_RGB_KEY_EFFECT = 0x2120
/** `KC_RGB_SIDE_EFFECT + mode`: select a side bar effect. */
export const KC_RGB_SIDE_EFFECT = 0x2140
export const KC_RGB_SIDE_BRIGHTER = 0x2160
export const KC_RGB_SIDE_DIMMER = 0x2161
export const KC_RGB_SIDE_HUE_UP = 0x2162
export const KC_RGB_SIDE_HUE_DOWN = 0x2163
export const KC_RGB_SIDE_SPEED_UP = 0x2164
export const KC_RGB_SIDE_SPEED_DOWN = 0x2165
export const KC_RGB_SIDE_MULTICOLOR = 0x2166
export const KC_RGB_PREV_SIDE = 0x2167
export const KC_NEXT_MODE = 0x2303
export const KC_SNAP_TAP = 0x2401
export const KC_PERF_RT = 0x2500
export const KC_PERF_RT_CONTINUOUS = 0x2501
export const KC_PERF_ACTUATION_UP = 0x2502
export const KC_PERF_ACTUATION_DOWN = 0x2503
export const KC_PERF_RT_FINER = 0x2504
export const KC_PERF_RT_COARSER = 0x2505
/** `KC_GAMEPAD + n`: gamepad input n (buttons in XInput bit order, then sticks and triggers). */
export const KC_GAMEPAD = 0x2600
export const KC_GAMEPAD_TOGGLE = 0x2620
/** `KC_MOUSE + n`: mouse buttons (0..4), movement (0x10..0x13), wheel (0x14..0x17), slow, fast. */
export const KC_MOUSE = 0x2700
/** `KC_MACRO + n`: play macro n. */
export const KC_MACRO = 0x2800
export const MACRO_SLOTS = 32
/** Locks the encrypted macros and routines (the keyboard asks for the passphrase again). */
export const KC_LOCK = 0x2900
/** `KC_DKS + n`: the key is dynamic keystroke n (what it sends depends on how deep it is). */
export const KC_DKS = 0x2a00
export const DKS_SLOTS = 16
/** `KC_MOD_TAP + n`: the key is mod tap n (one key when tapped, another while held). */
export const KC_MOD_TAP = 0x2b00
export const MOD_TAP_SLOTS = 16
/** `KC_TOGGLE_KEY + n`: the key is toggle key n (a tap leaves its key held until the next). */
export const KC_TOGGLE_KEY = 0x2c00
export const TOGGLE_KEY_SLOTS = 16

export const isGamepadCode = (code: number) => code >= KC_GAMEPAD && code <= 0x2619 && code !== KC_GAMEPAD + 11
export const isMouseCode = (code: number) => (code >= KC_MOUSE && code <= KC_MOUSE + 4) || (code >= KC_MOUSE + 0x10 && code <= KC_MOUSE + 0x19)
/** Macro slot of a macro keycode, or null. */
export const dksSlot = (code: number): number | null => (code >= KC_DKS && code < KC_DKS + DKS_SLOTS ? code - KC_DKS : null)
export const modTapSlot = (code: number): number | null => (code >= KC_MOD_TAP && code < KC_MOD_TAP + MOD_TAP_SLOTS ? code - KC_MOD_TAP : null)
/** `KC_MIDI + note`: plays MIDI note 0..127 (60 = middle C, C4) with the velocity of the press. */
export const KC_MIDI = 0x2d00
export const KC_MIDI_OCTAVE_DOWN = 0x2d80
export const KC_MIDI_OCTAVE_UP = 0x2d81
/** Sustain pedal (CC 64) while held. */
export const KC_MIDI_SUSTAIN = 0x2d82
/** MIDI note of a keycode, or null. */
export const midiNote = (code: number): number | null => (code >= KC_MIDI && code < KC_MIDI + 128 ? code - KC_MIDI : null)
export const isMidiCode = (code: number): boolean => code >= KC_MIDI && code <= KC_MIDI_SUSTAIN
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
/** Name of MIDI note `n` with its octave (60 = C4). */
export const noteName = (n: number): string => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`

export const toggleKeySlot = (code: number): number | null => (code >= KC_TOGGLE_KEY && code < KC_TOGGLE_KEY + TOGGLE_KEY_SLOTS ? code - KC_TOGGLE_KEY : null)
/** A key another one can send (a dynamic keystroke binding, a mod tap, a toggle key): not one of those, a gamepad input, transparent or none. */
export const isBindable = (code: number) =>
  code !== KC_NO && code !== KC_TRNS && !isGamepadCode(code) && code !== KC_GAMEPAD_TOGGLE && dksSlot(code) === null && modTapSlot(code) === null && toggleKeySlot(code) === null
export const macroSlot = (code: number): number | null => (code >= KC_MACRO && code < KC_MACRO + MACRO_SLOTS ? code - KC_MACRO : null)

/** Layer n while held. */
export const mo = (n: number): number => 0x2000 | (n & 0x0f)
/** Toggles layer n. */
export const tg = (n: number): number => 0x2010 | (n & 0x0f)
/** Leaves only layer n active (plus the base). */
export const to = (n: number): number => 0x2020 | (n & 0x0f)
/** Changes the base layer (until the mode changes). */
export const df = (n: number): number => 0x2030 | (n & 0x0f)
/** Tap = HID key `key`, hold = layer n. */
export const lt = (n: number, key: number): number => 0x3000 | ((n & 0x07) << 8) | (key & 0xff)

/** Layer the Fn key activates in the factory keymap. */
export const FACTORY_FN_LAYER = 1

export type LayerAction = 'mo' | 'tg' | 'to' | 'df' | 'lt'

export function parseLayerCode(code: number): { action: LayerAction; layer: number; key?: number } | null {
  if (code >= 0x2000 && code <= 0x2037 && (code & 0x0f) < 8) {
    const action = (['mo', 'tg', 'to', 'df'] as const)[(code >> 4) & 0x0f]
    return action ? { action, layer: code & 0x0f } : null
  }
  if (code >= 0x3000 && code <= 0x37ff && (code & 0xff) >= 0x04 && (code & 0xff) <= 0xe7) {
    return { action: 'lt', layer: (code >> 8) & 0x07, key: code & 0xff }
  }
  return null
}


import { KEY_EFFECT_NAMES, SIDE_EFFECT_NAMES } from './effectNames'
import { each, same, tr, type Locale, type Localized } from './locales'

export const LAYER_ACTION_LABELS: Record<LayerAction, { short: string; name: Localized; description: Localized }> = {
  mo: {
    short: 'MO',
    name: { es: 'Mantener', en: 'Hold', pt: 'Segurar', fr: 'Maintien', de: 'Halten', ja: '長押し', zh: '按住' },
    description: {
      es: 'La capa está activa mientras mantenés la tecla.',
      en: 'The layer is active while the key is held.',
      pt: 'A camada fica ativa enquanto a tecla estiver pressionada.',
      fr: 'La couche est active tant que la touche est maintenue.',
      de: 'Die Ebene ist aktiv, solange die Taste gehalten wird.',
      ja: 'キーを押している間だけレイヤーが有効になります。',
      zh: '按住按键时该层生效。',
    },
  },
  tg: {
    short: 'TG',
    name: { es: 'Alternar', en: 'Toggle', pt: 'Alternar', fr: 'Bascule', de: 'Umschalten', ja: 'トグル', zh: '切换' },
    description: {
      es: 'Cada toque activa o desactiva la capa.',
      en: 'Each tap turns the layer on or off.',
      pt: 'Cada toque ativa ou desativa a camada.',
      fr: 'Chaque appui active ou désactive la couche.',
      de: 'Jeder Tastendruck schaltet die Ebene ein oder aus.',
      ja: '押すたびにレイヤーのオン/オフが切り替わります。',
      zh: '每按一次开启或关闭该层。',
    },
  },
  to: {
    short: 'TO',
    name: { es: 'Ir a', en: 'Go to', pt: 'Ir para', fr: 'Aller à', de: 'Wechseln zu', ja: '移動', zh: '转到' },
    description: {
      es: 'Deja activa sólo esa capa encima de la base.',
      en: 'Leaves only that layer active on top of the base.',
      pt: 'Deixa só essa camada ativa sobre a base.',
      fr: 'Ne laisse que cette couche active au-dessus de la base.',
      de: 'Lässt nur diese Ebene über der Basis aktiv.',
      ja: 'ベースの上でそのレイヤーだけを有効にします。',
      zh: '在基础层之上只保留该层生效。',
    },
  },
  df: {
    short: 'DF',
    name: { es: 'Base', en: 'Default', pt: 'Base', fr: 'Base', de: 'Basis', ja: 'ベース', zh: '基础' },
    description: {
      es: 'Cambia la capa base del modo.',
      en: 'Changes the base layer of the mode.',
      pt: 'Muda a camada base do modo.',
      fr: 'Change la couche de base du mode.',
      de: 'Ändert die Basisebene des Modus.',
      ja: 'モードのベースレイヤーを変更します。',
      zh: '更改该模式的基础层。',
    },
  },
  lt: {
    short: 'LT',
    name: { es: 'Toque / mantener', en: 'Tap / hold', pt: 'Toque / segurar', fr: 'Appui / maintien', de: 'Tippen / Halten', ja: 'タップ / 長押し', zh: '单击 / 按住' },
    description: {
      es: 'Un toque manda una tecla; mantenida activa la capa.',
      en: 'A tap sends a key; holding it activates the layer.',
      pt: 'Um toque envia uma tecla; segurando, ativa a camada.',
      fr: 'Un appui envoie une touche ; maintenue, elle active la couche.',
      de: 'Antippen sendet eine Taste; Halten aktiviert die Ebene.',
      ja: 'タップでキーを送信し、長押しでレイヤーを有効にします。',
      zh: '单击发送按键，按住则启用该层。',
    },
  },
}

export const consumer = (usage: number): number => 0x1000 | (usage & 0x0fff)

export type KeycodeCategory =
  | 'basic'
  | 'letters'
  | 'numbers'
  | 'function'
  | 'navigation'
  | 'modifiers'
  | 'symbols'
  | 'numpad'
  | 'media'
  | 'lighting'
  | 'settings'
  | 'mouse'
  | 'gamepad'
  | 'midi'
  | 'macros'
  | 'layers'
  | 'special'

export interface KeycodeInfo {
  code: number
  /** Short keycap legend. */
  label: Localized
  /** Description for lists and tooltips. */
  name: Localized
  category: KeycodeCategory
}

const kc = (code: number, label: string | Localized, name: string | Localized, category: KeycodeCategory): KeycodeInfo => ({
  code,
  label: typeof label === 'string' ? same(label) : label,
  name: typeof name === 'string' ? same(name) : name,
  category,
})

const LETTER: Localized = { es: 'Letra', en: 'Letter', pt: 'Letra', fr: 'Lettre', de: 'Buchstabe', ja: '文字', zh: '字母' }
const NUMBER: Localized = { es: 'Número', en: 'Number', pt: 'Número', fr: 'Chiffre', de: 'Ziffer', ja: '数字', zh: '数字' }
const KEYPAD: Localized = { es: 'Numérico', en: 'Keypad', pt: 'Numérico', fr: 'Pavé num.', de: 'Ziffernblock', ja: 'テンキー', zh: '小键盘' }
const LAYER: Localized = { es: 'capa', en: 'layer', pt: 'camada', fr: 'couche', de: 'Ebene', ja: 'レイヤー', zh: '层' }
const KEY: Localized = { es: 'tecla', en: 'key', pt: 'tecla', fr: 'touche', de: 'Taste', ja: 'キー', zh: '按键' }
const TAP: Localized = { es: 'Toque', en: 'Tap', pt: 'Toque', fr: 'Appui', de: 'Tippen', ja: 'タップ', zh: '单击' }
const HOLD: Localized = { es: 'Mantener', en: 'Hold', pt: 'Segurar', fr: 'Maintien', de: 'Halten', ja: '長押し', zh: '按住' }
const COLOR: Localized = { es: 'Color', en: 'Color', pt: 'Cor', fr: 'Couleur', de: 'Farbe', ja: 'カラー', zh: '颜色' }
const CODE: Localized = { es: 'Código', en: 'Code', pt: 'Código', fr: 'Code', de: 'Code', ja: 'コード', zh: '代码' }

const LETTERS: KeycodeInfo[] = Array.from({ length: 26 }, (_, i) => {
  const ch = String.fromCharCode(65 + i)
  return kc(0x04 + i, ch, each((l) => `${LETTER[l]} ${ch}`), 'letters')
})

const NUMBERS: KeycodeInfo[] = Array.from({ length: 10 }, (_, i) => {
  const n = (i + 1) % 10
  return kc(0x1e + i, String(n), each((l) => `${NUMBER[l]} ${n}`), 'numbers')
})

const FKEYS: KeycodeInfo[] = Array.from({ length: 24 }, (_, i) => kc(i < 12 ? 0x3a + i : 0x68 + i - 12, `F${i + 1}`, `F${i + 1}`, 'function'))

const keypad = (code: number, label: string, symbol: string) => kc(code, label, each((l) => `${KEYPAD[l]} ${symbol}`), 'numpad')

const NUMPAD: KeycodeInfo[] = [
  kc(0x53, 'NumLk', { es: 'Bloq Num', en: 'Num Lock', pt: 'Num Lock', fr: 'Verr Num', de: 'Num-Taste', ja: 'Num Lock', zh: '数字锁定' }, 'numpad'),
  keypad(0x54, 'N/', '/'),
  keypad(0x55, 'N*', '*'),
  keypad(0x56, 'N-', '-'),
  keypad(0x57, 'N+', '+'),
  keypad(0x58, 'NEnt', 'Enter'),
  ...Array.from({ length: 10 }, (_, i) => keypad(0x59 + i, `N${(i + 1) % 10}`, String((i + 1) % 10))),
  keypad(0x63, 'N.', '.'),
]

const COLORS: Localized[] = [
  { es: 'Apagado', en: 'Off', pt: 'Desligado', fr: 'Éteint', de: 'Aus', ja: 'オフ', zh: '关闭' },
  { es: 'Rojo', en: 'Red', pt: 'Vermelho', fr: 'Rouge', de: 'Rot', ja: '赤', zh: '红色' },
  { es: 'Naranja', en: 'Orange', pt: 'Laranja', fr: 'Orange', de: 'Orange', ja: 'オレンジ', zh: '橙色' },
  { es: 'Amarillo', en: 'Yellow', pt: 'Amarelo', fr: 'Jaune', de: 'Gelb', ja: '黄', zh: '黄色' },
  { es: 'Verde', en: 'Green', pt: 'Verde', fr: 'Vert', de: 'Grün', ja: '緑', zh: '绿色' },
  { es: 'Turquesa', en: 'Teal', pt: 'Turquesa', fr: 'Turquoise', de: 'Türkis', ja: 'ティール', zh: '青色' },
  { es: 'Azul', en: 'Blue', pt: 'Azul', fr: 'Bleu', de: 'Blau', ja: '青', zh: '蓝色' },
  { es: 'Violeta', en: 'Purple', pt: 'Roxo', fr: 'Violet', de: 'Lila', ja: '紫', zh: '紫色' },
  { es: 'Rosa', en: 'Pink', pt: 'Rosa', fr: 'Rose', de: 'Rosa', ja: 'ピンク', zh: '粉色' },
  { es: 'Blanco', en: 'White', pt: 'Branco', fr: 'Blanc', de: 'Weiß', ja: '白', zh: '白色' },
]

const LAYER_CODES: KeycodeInfo[] = (['mo', 'tg', 'to', 'df'] as const).flatMap((action) =>
  Array.from({ length: 8 }, (_, n): KeycodeInfo => {
    const a = LAYER_ACTION_LABELS[action]
    return kc({ mo, tg, to, df }[action](n), `${a.short}${n}`, each((l) => `${a.name[l]} ${LAYER[l]} ${n}`), 'layers')
  }),
)

const MODE_SELECT: Record<Locale, (n: number) => string> = {
  es: (n) => `Cambiar al modo M${n}`,
  en: (n) => `Switch to mode M${n}`,
  pt: (n) => `Mudar para o modo M${n}`,
  fr: (n) => `Passer au mode M${n}`,
  de: (n) => `Zu Modus M${n} wechseln`,
  ja: (n) => `モード M${n} に切り替え`,
  zh: (n) => `切换到模式 M${n}`,
}

const KEY_EFFECT_MODES: Record<keyof typeof KEY_EFFECT_NAMES, number> = {
  spectrum: 1,
  staircase: 2,
  static: 3,
  breathing: 4,
  hundredFlowers: 5,
  custom: 0,
  wave: 6,
  upDownWave: 7,
  fountain: 8,
  galaxy: 9,
  rotation: 10,
  tide: 11,
  seaWave: 12,
  ripple: 13,
  constantRipple: 14,
  singlePoint: 15,
  grid: 16,
  piano: 17,
  flowingLight: 18,
  fallingRain: 19,
  waveBand: 22,
  starry: 20,
  firework: 21,
}
const SIDE_EFFECT_MODES: Record<keyof typeof SIDE_EFFECT_NAMES, number> = { flowingLight: 0, neon: 1, static: 2, breathe: 3, off: 4 }

const KEY_EFFECT = tr('Efecto de las teclas', 'Key effect', 'Efeito das teclas', 'Effet des touches', 'Tasteneffekt', 'キーの効果', '按键灯效')
const SIDE = tr('Barras laterales', 'Side bars', 'Barras laterais', 'Barres latérales', 'Seitenleisten', 'サイドバー', '侧边灯条')

/** Lighting keys beyond the basic ones: every effect, saturation, direction and the side bars. */
const LIGHTING_EXTRA: KeycodeInfo[] = [
  kc(KC_RGB_SAT_UP, tr('Sat+', 'Sat+', 'Sat+', 'Sat+', 'Sätt+', '彩度+', '饱和+'), tr('Saturación +', 'Saturation +', 'Saturação +', 'Saturation +', 'Sättigung +', '彩度 +', '饱和度 +'), 'lighting'),
  kc(KC_RGB_SAT_DOWN, tr('Sat−', 'Sat−', 'Sat−', 'Sat−', 'Sätt−', '彩度−', '饱和−'), tr('Saturación −', 'Saturation −', 'Saturação −', 'Saturation −', 'Sättigung −', '彩度 −', '饱和度 −'), 'lighting'),
  kc(
    KC_RGB_PREV_EFFECT,
    tr('◂Efecto', '◂Effect', '◂Efeito', '◂Effet', '◂Effekt', '◂効果', '◂灯效'),
    tr('Efecto de luz anterior', 'Previous light effect', 'Efeito de luz anterior', 'Effet lumineux précédent', 'Vorheriger Lichteffekt', '前のライト効果', '上一个灯效'),
    'lighting',
  ),
  kc(
    KC_RGB_DIRECTION,
    '⇄',
    tr('Invertir la dirección del efecto', 'Reverse the effect direction', 'Inverter a direção do efeito', 'Inverser le sens de l’effet', 'Effektrichtung umkehren', '効果の向きを反転', '反转灯效方向'),
    'lighting',
  ),
  kc(
    KC_RGB_MULTICOLOR,
    'Multi',
    tr('Multicolor del efecto (sí / no)', 'Effect multicolor (on / off)', 'Multicor do efeito (sim / não)', 'Multicolore de l’effet (oui / non)', 'Mehrfarbiger Effekt (an / aus)', '効果のマルチカラー（オン / オフ）', '灯效多彩（开 / 关）'),
    'lighting',
  ),
  ...(Object.keys(KEY_EFFECT_MODES) as (keyof typeof KEY_EFFECT_MODES)[]).map((id) =>
    kc(KC_RGB_KEY_EFFECT + KEY_EFFECT_MODES[id], KEY_EFFECT_NAMES[id], each((l) => `${KEY_EFFECT[l]}: ${KEY_EFFECT_NAMES[id][l]}`), 'lighting'),
  ),
  kc(KC_RGB_NEXT_SIDE, tr('Barra▸', 'Bar▸', 'Barra▸', 'Barre▸', 'Leiste▸', 'バー▸', '灯条▸'), each((l) => `${SIDE[l]}: ${tr('siguiente efecto', 'next effect', 'próximo efeito', 'effet suivant', 'nächster Effekt', '次の効果', '下一个灯效')[l]}`), 'lighting'),
  kc(KC_RGB_PREV_SIDE, tr('◂Barra', '◂Bar', '◂Barra', '◂Barre', '◂Leiste', '◂バー', '◂灯条'), each((l) => `${SIDE[l]}: ${tr('efecto anterior', 'previous effect', 'efeito anterior', 'effet précédent', 'vorheriger Effekt', '前の効果', '上一个灯效')[l]}`), 'lighting'),
  ...(Object.keys(SIDE_EFFECT_MODES) as (keyof typeof SIDE_EFFECT_MODES)[]).map((id) =>
    kc(KC_RGB_SIDE_EFFECT + SIDE_EFFECT_MODES[id], SIDE_EFFECT_NAMES[id], each((l) => `${SIDE[l]}: ${SIDE_EFFECT_NAMES[id][l]}`), 'lighting'),
  ),
  ...(
    [
      [KC_RGB_SIDE_BRIGHTER, 'RGB+', tr('brillo +', 'brightness +', 'brilho +', 'luminosité +', 'Helligkeit +', '明るさ +', '亮度 +')],
      [KC_RGB_SIDE_DIMMER, 'RGB−', tr('brillo −', 'brightness −', 'brilho −', 'luminosité −', 'Helligkeit −', '明るさ −', '亮度 −')],
      [KC_RGB_SIDE_HUE_UP, tr('Tono+', 'Hue+', 'Tom+', 'Teinte+', 'Ton+', '色相+', '色调+'), tr('tono +', 'hue +', 'tom +', 'teinte +', 'Farbton +', '色相 +', '色调 +')],
      [KC_RGB_SIDE_HUE_DOWN, tr('Tono−', 'Hue−', 'Tom−', 'Teinte−', 'Ton−', '色相−', '色调−'), tr('tono −', 'hue −', 'tom −', 'teinte −', 'Farbton −', '色相 −', '色调 −')],
      [KC_RGB_SIDE_SPEED_UP, tr('Vel+', 'Spd+', 'Vel+', 'Vit+', 'Tempo+', '速度+', '速度+'), tr('velocidad +', 'speed +', 'velocidade +', 'vitesse +', 'Tempo +', '速度 +', '速度 +')],
      [KC_RGB_SIDE_SPEED_DOWN, tr('Vel−', 'Spd−', 'Vel−', 'Vit−', 'Tempo−', '速度−', '速度−'), tr('velocidad −', 'speed −', 'velocidade −', 'vitesse −', 'Tempo −', '速度 −', '速度 −')],
      [KC_RGB_SIDE_MULTICOLOR, 'Multi', tr('multicolor (sí / no)', 'multicolor (on / off)', 'multicor (sim / não)', 'multicolore (oui / non)', 'mehrfarbig (an / aus)', 'マルチカラー（オン / オフ）', '多彩（开 / 关）')],
    ] as const
  ).map(([code, label, what]) => kc(code, label, each((l) => `${SIDE[l]}: ${what[l]}`), 'lighting')),
]

const ALL_KEYS = tr('todas las teclas', 'all keys', 'todas as teclas', 'toutes les touches', 'alle Tasten', '全キー', '所有按键')

/** Settings of the mode, changed from the keyboard. */
const SETTINGS: KeycodeInfo[] = [
  kc(KC_NEXT_MODE, 'M▸', tr('Siguiente modo', 'Next mode', 'Próximo modo', 'Mode suivant', 'Nächster Modus', '次のモード', '下一个模式'), 'settings'),
  kc(
    KC_GAME_MODE,
    tr('Juego', 'Game', 'Jogo', 'Jeu', 'Spiel', 'ゲーム', '游戏'),
    tr(
      'Modo juego (bloquea la tecla Windows)',
      'Game mode (locks the Windows key)',
      'Modo jogo (bloqueia a tecla Windows)',
      'Mode jeu (verrouille la touche Windows)',
      'Spielmodus (sperrt die Windows-Taste)',
      'ゲームモード（Windows キーを無効化）',
      '游戏模式（锁定 Windows 键）',
    ),
    'settings',
  ),
  kc(KC_SNAP_TAP, 'Snap', tr('Snap Tap (activar / desactivar)', 'Snap Tap (on / off)', 'Snap Tap (ligar / desligar)', 'Snap Tap (activer / désactiver)', 'Snap Tap (an / aus)', 'Snap Tap（オン / オフ）', 'Snap Tap（开 / 关）'), 'settings'),
  kc(
    KC_LOCK,
    tr('Bloq', 'Lock', 'Bloq', 'Verr', 'Sperre', 'ロック', '锁定'),
    tr(
      'Bloquear macros y rutinas cifradas',
      'Lock encrypted macros and routines',
      'Bloquear macros e rotinas criptografadas',
      'Verrouiller les macros et routines chiffrées',
      'Verschlüsselte Makros und Routinen sperren',
      '暗号化したマクロとルーチンをロック',
      '锁定已加密的宏和例程',
    ),
    'settings',
  ),
  kc(KC_PERF_RT, 'RT', each((l) => `Rapid Trigger (${tr('sí / no', 'on / off', 'sim / não', 'oui / non', 'an / aus', 'オン / オフ', '开 / 关')[l]}) · ${ALL_KEYS[l]}`), 'settings'),
  kc(KC_PERF_RT_CONTINUOUS, 'RT∞', each((l) => `${tr('Rapid Trigger continuo', 'Continuous Rapid Trigger', 'Rapid Trigger contínuo', 'Rapid Trigger continu', 'Kontinuierlicher Rapid Trigger', '連続 Rapid Trigger', '连续 Rapid Trigger')[l]} · ${ALL_KEYS[l]}`), 'settings'),
  kc(
    KC_PERF_ACTUATION_UP,
    tr('Act↑', 'Act↑', 'Acio↑', 'Act↑', 'Ausl↑', '作動↑', '触发↑'),
    each((l) => `${tr('Actuación 0,1 mm más arriba', 'Actuation 0.1 mm higher', 'Acionamento 0,1 mm mais acima', 'Déclenchement 0,1 mm plus haut', 'Auslösung 0,1 mm höher', 'アクチュエーションを 0.1 mm 浅く', '触发点上移 0.1 mm')[l]} · ${ALL_KEYS[l]}`),
    'settings',
  ),
  kc(
    KC_PERF_ACTUATION_DOWN,
    tr('Act↓', 'Act↓', 'Acio↓', 'Act↓', 'Ausl↓', '作動↓', '触发↓'),
    each((l) => `${tr('Actuación 0,1 mm más abajo', 'Actuation 0.1 mm deeper', 'Acionamento 0,1 mm mais abaixo', 'Déclenchement 0,1 mm plus bas', 'Auslösung 0,1 mm tiefer', 'アクチュエーションを 0.1 mm 深く', '触发点下移 0.1 mm')[l]} · ${ALL_KEYS[l]}`),
    'settings',
  ),
  kc(KC_PERF_RT_FINER, 'RT−', each((l) => `${tr('Rapid Trigger más sensible', 'More sensitive Rapid Trigger', 'Rapid Trigger mais sensível', 'Rapid Trigger plus sensible', 'Empfindlicherer Rapid Trigger', 'Rapid Trigger の感度を上げる', 'Rapid Trigger 更灵敏')[l]} · ${ALL_KEYS[l]}`), 'settings'),
  kc(KC_PERF_RT_COARSER, 'RT+', each((l) => `${tr('Rapid Trigger menos sensible', 'Less sensitive Rapid Trigger', 'Rapid Trigger menos sensível', 'Rapid Trigger moins sensible', 'Weniger empfindlicher Rapid Trigger', 'Rapid Trigger の感度を下げる', 'Rapid Trigger 更迟钝')[l]} · ${ALL_KEYS[l]}`), 'settings'),
]

const MOUSE_WORD = tr('Ratón', 'Mouse', 'Mouse', 'Souris', 'Maus', 'マウス', '鼠标')
const mouse = (n: number, label: string | Localized, what: Localized) => kc(KC_MOUSE + n, label, each((l) => `${MOUSE_WORD[l]}: ${what[l]}`), 'mouse')

const MOUSE: KeycodeInfo[] = [
  mouse(0, tr('Clic I', 'L click', 'Clique E', 'Clic G', 'Klick L', '左クリック', '左键'), tr('clic izquierdo', 'left click', 'clique esquerdo', 'clic gauche', 'Linksklick', '左クリック', '左键单击')),
  mouse(1, tr('Clic D', 'R click', 'Clique D', 'Clic D', 'Klick R', '右クリック', '右键'), tr('clic derecho', 'right click', 'clique direito', 'clic droit', 'Rechtsklick', '右クリック', '右键单击')),
  mouse(2, tr('Clic M', 'M click', 'Clique M', 'Clic M', 'Klick M', '中クリック', '中键'), tr('clic central (rueda)', 'middle click (wheel)', 'clique do meio (roda)', 'clic central (molette)', 'Mittelklick (Rad)', '中クリック（ホイール）', '中键单击（滚轮）')),
  mouse(3, tr('Atrás', 'Back', 'Voltar', 'Préc.', 'Zurück', '戻る', '后退'), tr('botón atrás', 'back button', 'botão voltar', 'bouton précédent', 'Zurück-Taste', '戻るボタン', '后退键')),
  mouse(4, tr('Adel.', 'Fwd', 'Avançar', 'Suiv.', 'Vor', '進む', '前进'), tr('botón adelante', 'forward button', 'botão avançar', 'bouton suivant', 'Vorwärts-Taste', '進むボタン', '前进键')),
  ...(
    [
      [0x10, 'Ms↑', tr('mover arriba', 'move up', 'mover para cima', 'déplacer vers le haut', 'nach oben', '上へ移動', '向上移动')],
      [0x11, 'Ms↓', tr('mover abajo', 'move down', 'mover para baixo', 'déplacer vers le bas', 'nach unten', '下へ移動', '向下移动')],
      [0x12, 'Ms←', tr('mover a la izquierda', 'move left', 'mover para a esquerda', 'déplacer à gauche', 'nach links', '左へ移動', '向左移动')],
      [0x13, 'Ms→', tr('mover a la derecha', 'move right', 'mover para a direita', 'déplacer à droite', 'nach rechts', '右へ移動', '向右移动')],
      [0x14, 'Wh↑', tr('rueda arriba', 'wheel up', 'roda para cima', 'molette vers le haut', 'Rad nach oben', 'ホイール上', '滚轮向上')],
      [0x15, 'Wh↓', tr('rueda abajo', 'wheel down', 'roda para baixo', 'molette vers le bas', 'Rad nach unten', 'ホイール下', '滚轮向下')],
      [0x16, 'Wh←', tr('rueda a la izquierda', 'wheel left', 'roda para a esquerda', 'molette à gauche', 'Rad nach links', 'ホイール左', '滚轮向左')],
      [0x17, 'Wh→', tr('rueda a la derecha', 'wheel right', 'roda para a direita', 'molette à droite', 'Rad nach rechts', 'ホイール右', '滚轮向右')],
    ] as const
  ).map(([n, label, what]) => mouse(n, label, what)),
  mouse(0x18, tr('Lento', 'Slow', 'Lento', 'Lent', 'Langsam', '低速', '慢速'), tr('más lento mientras se mantiene', 'slower while held', 'mais lento enquanto segurar', 'plus lent tant que maintenu', 'langsamer, solange gehalten', '押している間は低速', '按住时减速')),
  mouse(0x19, tr('Rápido', 'Fast', 'Rápido', 'Rapide', 'Schnell', '高速', '快速'), tr('más rápido mientras se mantiene', 'faster while held', 'mais rápido enquanto segurar', 'plus rapide tant que maintenu', 'schneller, solange gehalten', '押している間は高速', '按住时加速')),
]

const PAD = tr('Mando', 'Gamepad', 'Controle', 'Manette', 'Gamepad', 'パッド', '手柄')
const BUTTON = tr('botón', 'button', 'botão', 'bouton', 'Taste', 'ボタン', '按钮')
const pad = (n: number, label: string, what: Localized) => kc(KC_GAMEPAD + n, label, each((l) => `${PAD[l]}: ${what[l]}`), 'gamepad')
const padButton = (n: number, label: string) => pad(n, label, each((l) => `${BUTTON[l]} ${label}`))
const LEFT_STICK = tr('stick izquierdo', 'left stick', 'analógico esquerdo', 'stick gauche', 'linker Stick', '左スティック', '左摇杆')
const RIGHT_STICK = tr('stick derecho', 'right stick', 'analógico direito', 'stick droit', 'rechter Stick', '右スティック', '右摇杆')
const DPAD = tr('cruceta', 'D-pad', 'direcional', 'croix', 'Steuerkreuz', '十字キー', '十字键')
const TRIGGER = tr('gatillo', 'trigger', 'gatilho', 'gâchette', 'Trigger', 'トリガー', '扳机')

/** Gamepad inputs, in the order a gamepad is usually described. */
const GAMEPAD: KeycodeInfo[] = [
  padButton(12, 'A'),
  padButton(13, 'B'),
  padButton(14, 'X'),
  padButton(15, 'Y'),
  padButton(8, 'LB'),
  padButton(9, 'RB'),
  pad(0x18, 'LT', each((l) => `${TRIGGER[l]} LT`)),
  pad(0x19, 'RT', each((l) => `${TRIGGER[l]} RT`)),
  padButton(5, 'Back'),
  padButton(4, 'Start'),
  padButton(10, 'Guide'),
  pad(6, 'LS', each((l) => `${LEFT_STICK[l]} (${tr('clic', 'click', 'clique', 'clic', 'Klick', '押し込み', '按下')[l]})`)),
  pad(7, 'RS', each((l) => `${RIGHT_STICK[l]} (${tr('clic', 'click', 'clique', 'clic', 'Klick', '押し込み', '按下')[l]})`)),
  ...(['↑', '↓', '←', '→'] as const).map((arrow, n) => pad(n, `D${arrow}`, each((l) => `${DPAD[l]} ${arrow}`))),
  ...(['←', '→', '↑', '↓'] as const).map((arrow, n) => pad(0x10 + n, `LS${arrow}`, each((l) => `${LEFT_STICK[l]} ${arrow}`))),
  ...(['←', '→', '↑', '↓'] as const).map((arrow, n) => pad(0x14 + n, `RS${arrow}`, each((l) => `${RIGHT_STICK[l]} ${arrow}`))),
  kc(KC_GAMEPAD_TOGGLE, PAD, each((l) => `${PAD[l]}: ${tr('encendido / apagado', 'on / off', 'ligado / desligado', 'activée / désactivée', 'an / aus', 'オン / オフ', '开 / 关')[l]}`), 'gamepad'),
]

const NOTE_WORD = tr('Nota MIDI', 'MIDI note', 'Nota MIDI', 'Note MIDI', 'MIDI-Note', 'MIDIノート', 'MIDI 音符')
const OCTAVE_WORD = tr('Octava', 'Octave', 'Oitava', 'Octave', 'Oktave', 'オクターブ', '八度')
const SUSTAIN_WORD = tr('Sustain (pedal)', 'Sustain (pedal)', 'Sustain (pedal)', 'Sustain (pédale)', 'Sustain (Pedal)', 'サステイン（ペダル）', '延音（踏板）')
const MIDI_KEYS: KeycodeInfo[] = [
  ...Array.from({ length: 128 }, (_, n) => kc(KC_MIDI + n, noteName(n), each((l) => `${NOTE_WORD[l]} ${noteName(n)}`), 'midi')),
  kc(KC_MIDI_OCTAVE_DOWN, 'Oct−', each((l) => `MIDI: ${OCTAVE_WORD[l]} −`), 'midi'),
  kc(KC_MIDI_OCTAVE_UP, 'Oct+', each((l) => `MIDI: ${OCTAVE_WORD[l]} +`), 'midi'),
  kc(KC_MIDI_SUSTAIN, 'Sus', each((l) => `MIDI: ${SUSTAIN_WORD[l]}`), 'midi'),
]

const MACRO_WORD = tr('Macro', 'Macro', 'Macro', 'Macro', 'Makro', 'マクロ', '宏')
const MACROS: KeycodeInfo[] = Array.from({ length: MACRO_SLOTS }, (_, n) => kc(KC_MACRO + n, each((l) => `${MACRO_WORD[l]} ${n + 1}`), each((l) => `${MACRO_WORD[l]} ${n + 1}`), 'macros'))

export const KEYCODES: readonly KeycodeInfo[] = [
  kc(KC_NO, '', { es: 'Nada', en: 'None', pt: 'Nenhuma', fr: 'Aucune', de: 'Keine', ja: 'なし', zh: '无' }, 'special'),
  kc(
    KC_TRNS,
    '▽',
    {
      es: 'Transparente (usa la capa de abajo)',
      en: 'Transparent (uses the layer below)',
      pt: 'Transparente (usa a camada de baixo)',
      fr: 'Transparente (utilise la couche inférieure)',
      de: 'Transparent (nutzt die Ebene darunter)',
      ja: '透過（下のレイヤーを使用）',
      zh: '透明（使用下层）',
    },
    'special',
  ),
  ...LETTERS,
  ...NUMBERS,
  ...FKEYS,
  kc(0x28, 'Enter', { es: 'Enter', en: 'Enter', pt: 'Enter', fr: 'Entrée', de: 'Eingabe', ja: 'Enter', zh: '回车' }, 'basic'),
  kc(0x29, 'Esc', 'Escape', 'basic'),
  kc(0x2a, '⌫', { es: 'Retroceso', en: 'Backspace', pt: 'Backspace', fr: 'Retour arrière', de: 'Rücktaste', ja: 'Backspace', zh: '退格' }, 'basic'),
  kc(0x2b, 'Tab', 'Tab', 'basic'),
  kc(
    0x2c,
    { es: 'Espacio', en: 'Space', pt: 'Espaço', fr: 'Espace', de: 'Leer', ja: 'スペース', zh: '空格' },
    { es: 'Barra espaciadora', en: 'Space bar', pt: 'Barra de espaço', fr: 'Barre d’espace', de: 'Leertaste', ja: 'スペースキー', zh: '空格键' },
    'basic',
  ),
  kc(0x39, 'Caps', { es: 'Bloq Mayús', en: 'Caps Lock', pt: 'Caps Lock', fr: 'Verr Maj', de: 'Feststelltaste', ja: 'Caps Lock', zh: '大写锁定' }, 'basic'),
  kc(0x2d, '-', { es: 'Menos', en: 'Minus', pt: 'Menos', fr: 'Moins', de: 'Minus', ja: 'マイナス', zh: '减号' }, 'symbols'),
  kc(0x2e, '=', { es: 'Igual', en: 'Equal', pt: 'Igual', fr: 'Égal', de: 'Gleich', ja: 'イコール', zh: '等号' }, 'symbols'),
  kc(0x2f, '[', { es: 'Corchete izquierdo', en: 'Left bracket', pt: 'Colchete esquerdo', fr: 'Crochet gauche', de: 'Eckige Klammer links', ja: '左角かっこ', zh: '左方括号' }, 'symbols'),
  kc(0x30, ']', { es: 'Corchete derecho', en: 'Right bracket', pt: 'Colchete direito', fr: 'Crochet droit', de: 'Eckige Klammer rechts', ja: '右角かっこ', zh: '右方括号' }, 'symbols'),
  kc(0x31, '\\', { es: 'Barra invertida', en: 'Backslash', pt: 'Barra invertida', fr: 'Barre oblique inversée', de: 'Backslash', ja: 'バックスラッシュ', zh: '反斜杠' }, 'symbols'),
  kc(0x33, ';', { es: 'Punto y coma', en: 'Semicolon', pt: 'Ponto e vírgula', fr: 'Point-virgule', de: 'Semikolon', ja: 'セミコロン', zh: '分号' }, 'symbols'),
  kc(0x34, "'", { es: 'Comilla', en: 'Quote', pt: 'Aspas', fr: 'Apostrophe', de: 'Apostroph', ja: 'クォート', zh: '引号' }, 'symbols'),
  kc(0x35, '`', { es: 'Acento grave', en: 'Grave accent', pt: 'Acento grave', fr: 'Accent grave', de: 'Gravis', ja: 'バッククォート', zh: '反引号' }, 'symbols'),
  kc(0x36, ',', { es: 'Coma', en: 'Comma', pt: 'Vírgula', fr: 'Virgule', de: 'Komma', ja: 'カンマ', zh: '逗号' }, 'symbols'),
  kc(0x37, '.', { es: 'Punto', en: 'Period', pt: 'Ponto', fr: 'Point', de: 'Punkt', ja: 'ピリオド', zh: '句点' }, 'symbols'),
  kc(0x38, '/', { es: 'Barra', en: 'Slash', pt: 'Barra', fr: 'Barre oblique', de: 'Schrägstrich', ja: 'スラッシュ', zh: '斜杠' }, 'symbols'),
  kc(0x64, '<>', { es: 'Tecla ISO <>', en: 'ISO <> key', pt: 'Tecla ISO <>', fr: 'Touche ISO <>', de: 'ISO-Taste <>', ja: 'ISO <> キー', zh: 'ISO <> 键' }, 'symbols'),
  kc(0x46, 'PrtSc', { es: 'Imprimir pantalla', en: 'Print Screen', pt: 'Print Screen', fr: 'Impr. écran', de: 'Druck', ja: 'Print Screen', zh: '截屏键' }, 'navigation'),
  kc(0x47, 'ScrLk', { es: 'Bloq Despl', en: 'Scroll Lock', pt: 'Scroll Lock', fr: 'Arrêt défil', de: 'Rollen', ja: 'Scroll Lock', zh: '滚动锁定' }, 'navigation'),
  kc(0x48, 'Pause', { es: 'Pausa', en: 'Pause', pt: 'Pause', fr: 'Pause', de: 'Pause', ja: 'Pause', zh: '暂停' }, 'navigation'),
  kc(0x49, 'Ins', { es: 'Insertar', en: 'Insert', pt: 'Insert', fr: 'Insér', de: 'Einfg', ja: 'Insert', zh: '插入' }, 'navigation'),
  kc(0x4a, 'Home', { es: 'Inicio', en: 'Home', pt: 'Home', fr: 'Début', de: 'Pos1', ja: 'Home', zh: 'Home' }, 'navigation'),
  kc(0x4b, 'PgUp', { es: 'Re Pág', en: 'Page Up', pt: 'Page Up', fr: 'Page préc.', de: 'Bild auf', ja: 'Page Up', zh: '上翻页' }, 'navigation'),
  kc(0x4c, 'Del', { es: 'Suprimir', en: 'Delete', pt: 'Delete', fr: 'Suppr', de: 'Entf', ja: 'Delete', zh: '删除' }, 'navigation'),
  kc(0x4d, 'End', { es: 'Fin', en: 'End', pt: 'End', fr: 'Fin', de: 'Ende', ja: 'End', zh: 'End' }, 'navigation'),
  kc(0x4e, 'PgDn', { es: 'Av Pág', en: 'Page Down', pt: 'Page Down', fr: 'Page suiv.', de: 'Bild ab', ja: 'Page Down', zh: '下翻页' }, 'navigation'),
  kc(0x4f, '→', { es: 'Flecha derecha', en: 'Right arrow', pt: 'Seta para a direita', fr: 'Flèche droite', de: 'Pfeil rechts', ja: '右矢印', zh: '右方向键' }, 'navigation'),
  kc(0x50, '←', { es: 'Flecha izquierda', en: 'Left arrow', pt: 'Seta para a esquerda', fr: 'Flèche gauche', de: 'Pfeil links', ja: '左矢印', zh: '左方向键' }, 'navigation'),
  kc(0x51, '↓', { es: 'Flecha abajo', en: 'Down arrow', pt: 'Seta para baixo', fr: 'Flèche bas', de: 'Pfeil unten', ja: '下矢印', zh: '下方向键' }, 'navigation'),
  kc(0x52, '↑', { es: 'Flecha arriba', en: 'Up arrow', pt: 'Seta para cima', fr: 'Flèche haut', de: 'Pfeil oben', ja: '上矢印', zh: '上方向键' }, 'navigation'),
  kc(0x65, 'Menu', { es: 'Menú contextual', en: 'Context menu', pt: 'Menu de contexto', fr: 'Menu contextuel', de: 'Kontextmenü', ja: 'コンテキストメニュー', zh: '菜单键' }, 'navigation'),
  kc(0xe0, 'Ctrl', { es: 'Ctrl izquierdo', en: 'Left Ctrl', pt: 'Ctrl esquerdo', fr: 'Ctrl gauche', de: 'Strg links', ja: '左 Ctrl', zh: '左 Ctrl' }, 'modifiers'),
  kc(0xe1, 'Shift', { es: 'Shift izquierdo', en: 'Left Shift', pt: 'Shift esquerdo', fr: 'Maj gauche', de: 'Umschalt links', ja: '左 Shift', zh: '左 Shift' }, 'modifiers'),
  kc(0xe2, 'Alt', { es: 'Alt izquierdo', en: 'Left Alt', pt: 'Alt esquerdo', fr: 'Alt gauche', de: 'Alt links', ja: '左 Alt', zh: '左 Alt' }, 'modifiers'),
  kc(0xe3, 'Win', { es: 'Win / Cmd izquierdo', en: 'Left Win / Cmd', pt: 'Win / Cmd esquerdo', fr: 'Win / Cmd gauche', de: 'Win / Cmd links', ja: '左 Win / Cmd', zh: '左 Win / Cmd' }, 'modifiers'),
  kc(0xe4, 'Ctrl', { es: 'Ctrl derecho', en: 'Right Ctrl', pt: 'Ctrl direito', fr: 'Ctrl droit', de: 'Strg rechts', ja: '右 Ctrl', zh: '右 Ctrl' }, 'modifiers'),
  kc(0xe5, 'Shift', { es: 'Shift derecho', en: 'Right Shift', pt: 'Shift direito', fr: 'Maj droite', de: 'Umschalt rechts', ja: '右 Shift', zh: '右 Shift' }, 'modifiers'),
  kc(0xe6, 'AltGr', { es: 'Alt derecho', en: 'Right Alt', pt: 'Alt direito', fr: 'Alt droit', de: 'Alt rechts', ja: '右 Alt', zh: '右 Alt' }, 'modifiers'),
  kc(0xe7, 'Win', { es: 'Win / Cmd derecho', en: 'Right Win / Cmd', pt: 'Win / Cmd direito', fr: 'Win / Cmd droit', de: 'Win / Cmd rechts', ja: '右 Win / Cmd', zh: '右 Win / Cmd' }, 'modifiers'),
  ...NUMPAD,
  kc(consumer(0xe9), 'Vol+', { es: 'Subir volumen', en: 'Volume up', pt: 'Aumentar volume', fr: 'Volume +', de: 'Lauter', ja: '音量を上げる', zh: '音量加' }, 'media'),
  kc(consumer(0xea), 'Vol−', { es: 'Bajar volumen', en: 'Volume down', pt: 'Diminuir volume', fr: 'Volume −', de: 'Leiser', ja: '音量を下げる', zh: '音量减' }, 'media'),
  kc(consumer(0xe2), 'Mute', { es: 'Silencio', en: 'Mute', pt: 'Mudo', fr: 'Muet', de: 'Stumm', ja: 'ミュート', zh: '静音' }, 'media'),
  kc(consumer(0xcd), '⏯', { es: 'Play / pausa', en: 'Play / pause', pt: 'Reproduzir / pausar', fr: 'Lecture / pause', de: 'Wiedergabe / Pause', ja: '再生 / 一時停止', zh: '播放 / 暂停' }, 'media'),
  kc(consumer(0xb5), '⏭', { es: 'Siguiente', en: 'Next track', pt: 'Próxima faixa', fr: 'Piste suivante', de: 'Nächster Titel', ja: '次の曲', zh: '下一曲' }, 'media'),
  kc(consumer(0xb6), '⏮', { es: 'Anterior', en: 'Previous track', pt: 'Faixa anterior', fr: 'Piste précédente', de: 'Vorheriger Titel', ja: '前の曲', zh: '上一曲' }, 'media'),
  kc(consumer(0xb7), '⏹', { es: 'Detener', en: 'Stop', pt: 'Parar', fr: 'Arrêt', de: 'Stopp', ja: '停止', zh: '停止' }, 'media'),
  kc(consumer(0x6f), 'Scr+', { es: 'Brillo de pantalla +', en: 'Screen brightness +', pt: 'Brilho da tela +', fr: 'Luminosité écran +', de: 'Bildschirmhelligkeit +', ja: '画面の明るさ +', zh: '屏幕亮度 +' }, 'media'),
  kc(consumer(0x70), 'Scr−', { es: 'Brillo de pantalla −', en: 'Screen brightness −', pt: 'Brilho da tela −', fr: 'Luminosité écran −', de: 'Bildschirmhelligkeit −', ja: '画面の明るさ −', zh: '屏幕亮度 −' }, 'media'),
  kc(consumer(0x29f), 'MCtl', { es: 'Mission Control', en: 'Mission Control', pt: 'Mission Control', fr: 'Mission Control', de: 'Mission Control', ja: 'Mission Control', zh: '调度中心' }, 'media'),
  kc(consumer(0x2a2), 'LPad', { es: 'Launchpad', en: 'Launchpad', pt: 'Launchpad', fr: 'Launchpad', de: 'Launchpad', ja: 'Launchpad', zh: '启动台' }, 'media'),
  kc(consumer(0x221), 'Srch', { es: 'Buscar (Spotlight)', en: 'Search (Spotlight)', pt: 'Buscar (Spotlight)', fr: 'Rechercher (Spotlight)', de: 'Suchen (Spotlight)', ja: '検索 (Spotlight)', zh: '搜索 (聚焦)' }, 'media'),
  kc(consumer(0xcf), 'Dict', { es: 'Dictado', en: 'Dictation', pt: 'Ditado', fr: 'Dictée', de: 'Diktat', ja: '音声入力', zh: '听写' }, 'media'),
  kc(consumer(0xb3), '⏩', { es: 'Avance rápido', en: 'Fast forward', pt: 'Avançar', fr: 'Avance rapide', de: 'Vorspulen', ja: '早送り', zh: '快进' }, 'media'),
  kc(consumer(0xb4), '⏪', { es: 'Retroceso rápido', en: 'Rewind', pt: 'Retroceder', fr: 'Retour rapide', de: 'Zurückspulen', ja: '巻き戻し', zh: '快退' }, 'media'),
  kc(consumer(0xb8), '⏏', { es: 'Expulsar', en: 'Eject', pt: 'Ejetar', fr: 'Éjecter', de: 'Auswerfen', ja: '取り出す', zh: '推出' }, 'media'),
  kc(consumer(0x19e), 'LkScr', { es: 'Bloquear pantalla', en: 'Lock screen', pt: 'Bloquear tela', fr: 'Verrouiller l’écran', de: 'Bildschirm sperren', ja: '画面をロック', zh: '锁定屏幕' }, 'media'),
  kc(KC_RGB_TOGGLE, 'RGB', { es: 'Luces encendidas / apagadas', en: 'Lights on / off', pt: 'Luzes ligadas / desligadas', fr: 'Éclairage on / off', de: 'Beleuchtung an / aus', ja: 'ライト オン / オフ', zh: '灯光开 / 关' }, 'lighting'),
  kc(KC_RGB_BRIGHTER, 'RGB+', { es: 'Brillo de luces +', en: 'Light brightness +', pt: 'Brilho das luzes +', fr: 'Luminosité éclairage +', de: 'Beleuchtungshelligkeit +', ja: 'ライトの明るさ +', zh: '灯光亮度 +' }, 'lighting'),
  kc(KC_RGB_DIMMER, 'RGB−', { es: 'Brillo de luces −', en: 'Light brightness −', pt: 'Brilho das luzes −', fr: 'Luminosité éclairage −', de: 'Beleuchtungshelligkeit −', ja: 'ライトの明るさ −', zh: '灯光亮度 −' }, 'lighting'),
  kc(
    KC_RGB_HUE_UP,
    { es: 'Tono+', en: 'Hue+', pt: 'Tom+', fr: 'Teinte+', de: 'Ton+', ja: '色相+', zh: '色调+' },
    { es: 'Tono +', en: 'Hue +', pt: 'Tom +', fr: 'Teinte +', de: 'Farbton +', ja: '色相 +', zh: '色调 +' },
    'lighting',
  ),
  kc(
    KC_RGB_HUE_DOWN,
    { es: 'Tono−', en: 'Hue−', pt: 'Tom−', fr: 'Teinte−', de: 'Ton−', ja: '色相−', zh: '色调−' },
    { es: 'Tono −', en: 'Hue −', pt: 'Tom −', fr: 'Teinte −', de: 'Farbton −', ja: '色相 −', zh: '色调 −' },
    'lighting',
  ),
  kc(
    KC_RGB_NEXT_EFFECT,
    { es: 'Efecto', en: 'Effect', pt: 'Efeito', fr: 'Effet', de: 'Effekt', ja: '効果', zh: '灯效' },
    { es: 'Siguiente efecto de luz', en: 'Next light effect', pt: 'Próximo efeito de luz', fr: 'Effet lumineux suivant', de: 'Nächster Lichteffekt', ja: '次のライト効果', zh: '下一个灯效' },
    'lighting',
  ),
  kc(
    KC_RGB_SPEED_UP,
    { es: 'Vel+', en: 'Spd+', pt: 'Vel+', fr: 'Vit+', de: 'Tempo+', ja: '速度+', zh: '速度+' },
    { es: 'Velocidad del efecto +', en: 'Effect speed +', pt: 'Velocidade do efeito +', fr: 'Vitesse de l’effet +', de: 'Effekttempo +', ja: '効果の速度 +', zh: '灯效速度 +' },
    'lighting',
  ),
  kc(
    KC_RGB_SPEED_DOWN,
    { es: 'Vel−', en: 'Spd−', pt: 'Vel−', fr: 'Vit−', de: 'Tempo−', ja: '速度−', zh: '速度−' },
    { es: 'Velocidad del efecto −', en: 'Effect speed −', pt: 'Velocidade do efeito −', fr: 'Vitesse de l’effet −', de: 'Effekttempo −', ja: '効果の速度 −', zh: '灯效速度 −' },
    'lighting',
  ),
  kc(
    KC_RGB_COLOR_MODE,
    COLOR,
    {
      es: 'Modo de color: precisos / más brillo',
      en: 'Color mode: accurate / brighter',
      pt: 'Modo de cor: precisas / mais brilho',
      fr: 'Mode couleur : fidèles / plus lumineux',
      de: 'Farbmodus: präzise / heller',
      ja: 'カラーモード：正確 / 高輝度',
      zh: '色彩模式：精准 / 高亮',
    },
    'lighting',
  ),
  ...COLORS.map((color, n) => kc(KC_RGB_PRESET + n, `RGB${n}`, each((l) => `${COLOR[l]}: ${color[l]}`), 'lighting')),
  ...LIGHTING_EXTRA,
  ...Array.from({ length: 3 }, (_, n) => kc(KC_MODE + n, `M${n + 1}`, each((l) => MODE_SELECT[l](n + 1)), 'settings')),
  ...SETTINGS,
  kc(
    KC_BOOTLOADER,
    'Boot',
    {
      es: 'Modo actualización (bootloader)',
      en: 'Update mode (bootloader)',
      pt: 'Modo de atualização (bootloader)',
      fr: 'Mode mise à jour (bootloader)',
      de: 'Update-Modus (Bootloader)',
      ja: 'アップデートモード（ブートローダー）',
      zh: '升级模式（Bootloader）',
    },
    'settings',
  ),
  ...MOUSE,
  ...GAMEPAD,
  ...MIDI_KEYS,
  ...MACROS,
  ...LAYER_CODES,
]

const DKS_WORD = tr('Pulsación dinámica', 'Dynamic keystroke', 'Toque dinâmico', 'Frappe dynamique', 'Dynamischer Tastendruck', 'ダイナミックキーストローク', '动态键程')
const TOGGLE_WORD = tr('Tecla de alternancia', 'Toggle key', 'Tecla de alternância', 'Touche à bascule', 'Umschalttaste', 'トグルキー', '切换键')
const BY_CODE = new Map(KEYCODES.map((k) => [k.code, k]))

export function describeKeycode(code: number): KeycodeInfo {
  const known = BY_CODE.get(code)
  if (known) return known
  const layer = parseLayerCode(code)
  if (layer?.action === 'lt' && layer.key !== undefined) {
    const tap = BY_CODE.get(layer.key)
    return {
      code,
      label: each((l) => `${tap?.label[l] ?? '?'}·L${layer.layer}`),
      name: each((l) => `${TAP[l]}: ${tap?.name[l] ?? KEY[l]} · ${HOLD[l]}: ${LAYER[l]} ${layer.layer}`),
      category: 'layers',
    }
  }
  const dks = dksSlot(code)
  if (dks !== null) return { code, label: same(`DKS ${dks + 1}`), name: each((l) => `${DKS_WORD[l]} ${dks + 1}`), category: 'special' }
  const mt = modTapSlot(code)
  if (mt !== null) return { code, label: same(`MT ${mt + 1}`), name: same(`Mod Tap ${mt + 1}`), category: 'special' }
  const tk = toggleKeySlot(code)
  if (tk !== null) return { code, label: same(`TK ${tk + 1}`), name: each((l) => `${TOGGLE_WORD[l]} ${tk + 1}`), category: 'special' }
  const hex = `0x${code.toString(16).padStart(4, '0')}`
  return { code, label: same(hex), name: each((l) => `${CODE[l]} ${hex}`), category: 'special' }
}

export const CATEGORY_LABELS: Record<KeycodeCategory, Localized> = {
  basic: { es: 'Básicas', en: 'Basic', pt: 'Básicas', fr: 'Base', de: 'Grundtasten', ja: '基本', zh: '基本' },
  letters: { es: 'Letras', en: 'Letters', pt: 'Letras', fr: 'Lettres', de: 'Buchstaben', ja: '文字', zh: '字母' },
  numbers: { es: 'Números', en: 'Numbers', pt: 'Números', fr: 'Chiffres', de: 'Ziffern', ja: '数字', zh: '数字' },
  function: { es: 'Funciones', en: 'Function', pt: 'Funções', fr: 'Fonctions', de: 'Funktionstasten', ja: 'ファンクション', zh: '功能键' },
  navigation: { es: 'Navegación', en: 'Navigation', pt: 'Navegação', fr: 'Navigation', de: 'Navigation', ja: 'ナビゲーション', zh: '导航' },
  modifiers: { es: 'Modificadores', en: 'Modifiers', pt: 'Modificadores', fr: 'Modificateurs', de: 'Modifikatoren', ja: '修飾キー', zh: '修饰键' },
  symbols: { es: 'Símbolos', en: 'Symbols', pt: 'Símbolos', fr: 'Symboles', de: 'Symbole', ja: '記号', zh: '符号' },
  numpad: { es: 'Numérico', en: 'Numpad', pt: 'Teclado numérico', fr: 'Pavé numérique', de: 'Ziffernblock', ja: 'テンキー', zh: '小键盘' },
  media: { es: 'Multimedia', en: 'Media', pt: 'Mídia', fr: 'Multimédia', de: 'Medien', ja: 'メディア', zh: '多媒体' },
  lighting: { es: 'Luces', en: 'Lighting', pt: 'Iluminação', fr: 'Éclairage', de: 'Beleuchtung', ja: 'ライティング', zh: '灯光' },
  settings: { es: 'Ajustes', en: 'Settings', pt: 'Ajustes', fr: 'Réglages', de: 'Einstellungen', ja: '設定', zh: '设置' },
  mouse: { es: 'Ratón', en: 'Mouse', pt: 'Mouse', fr: 'Souris', de: 'Maus', ja: 'マウス', zh: '鼠标' },
  gamepad: { es: 'Mando', en: 'Gamepad', pt: 'Controle', fr: 'Manette', de: 'Gamepad', ja: 'ゲームパッド', zh: '手柄' },
  midi: { es: 'MIDI', en: 'MIDI', pt: 'MIDI', fr: 'MIDI', de: 'MIDI', ja: 'MIDI', zh: 'MIDI' },
  macros: { es: 'Macros', en: 'Macros', pt: 'Macros', fr: 'Macros', de: 'Makros', ja: 'マクロ', zh: '宏' },
  layers: { es: 'Capas', en: 'Layers', pt: 'Camadas', fr: 'Couches', de: 'Ebenen', ja: 'レイヤー', zh: '层' },
  special: { es: 'Especiales', en: 'Special', pt: 'Especiais', fr: 'Spéciales', de: 'Spezial', ja: '特殊', zh: '特殊' },
}
