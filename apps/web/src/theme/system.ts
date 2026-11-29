import { createSystem, defaultConfig, defineConfig, defineSlotRecipe } from '@chakra-ui/react'

/**
 * Configurator design system: flat, no glows or gradients.
 *
 * - `iris`: brand color, the lilac of the Air75 HE's accent keys.
 * - `ink`: neutral greys for surfaces and text.
 * - Semantic tokens `surface.*`, `line.*`, `ink.*`, `brand.*` adapt to light/dark mode.
 * - `keyboard.*` and `keycap.*`: the keyboard is drawn with outlines only.
 */

const iris = {
  50: { value: '#f3f1ff' },
  100: { value: '#e9e5ff' },
  200: { value: '#d5ceff' },
  300: { value: '#b7a9ff' },
  400: { value: '#9580fb' },
  500: { value: '#7a62f4' },
  600: { value: '#6a4fe8' },
  700: { value: '#5a3fcc' },
  800: { value: '#4a35a5' },
  900: { value: '#3e3083' },
  950: { value: '#251c4f' },
}

const ink = {
  50: { value: '#f7f7f8' },
  100: { value: '#efeff1' },
  200: { value: '#e1e1e5' },
  300: { value: '#c9c9cf' },
  400: { value: '#9e9ea7' },
  500: { value: '#76767f' },
  600: { value: '#5c5c64' },
  700: { value: '#44444b' },
  800: { value: '#2c2c31' },
  850: { value: '#222226' },
  900: { value: '#1a1a1d' },
  950: { value: '#111113' },
}

/** One color per layer (solid, legible over keycaps). */
export const LAYER_COLORS = ['#7a62f4', '#2f9e8f', '#d97a2b', '#c2417a', '#3f7fd6', '#8c9a2e', '#9c5cc9', '#5f6f86'] as const

const keycap = defineSlotRecipe({
  className: 'keycap',
  slots: ['root', 'top', 'legend', 'sublegend', 'marker'],
  base: {
    root: {
      position: 'absolute',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      overflow: 'hidden',
      // Legends sit on the top surface (see `top`).
      ps: '0.95cqw',
      pe: '0.95cqw',
      pt: '0.8cqw',
      pb: '1.05cqw',
      bg: 'transparent',
      borderWidth: '0.09cqw',
      borderStyle: 'solid',
      borderColor: 'keycap.border',
      rounded: '0.6cqw',
      color: 'keycap.legend',
      userSelect: 'none',
      outline: 'none',
      transitionProperty: 'border-color, color',
      transitionDuration: '100ms',
      _focusVisible: { borderColor: 'brand.solid', borderWidth: '0.16cqw' },
    },
    // Top surface of the cap, set back from the skirt like a real (sculpted) keycap: narrow sides,
    // a thin back edge and a deeper front edge. Follows the legend color (tint, selected, dim).
    top: {
      position: 'absolute',
      insetInline: '0.5cqw',
      top: '0.3cqw',
      bottom: '0.8cqw',
      borderWidth: '0.08cqw',
      borderStyle: 'solid',
      borderColor: 'currentColor',
      rounded: '0.4cqw',
      opacity: 0.22,
      pointerEvents: 'none',
    },
    legend: {
      position: 'relative',
      zIndex: '1',
      fontFamily: 'body',
      fontWeight: '500',
      fontSize: '1.15cqw',
      lineHeight: '1.1',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      maxW: '100%',
    },
    sublegend: {
      position: 'relative',
      zIndex: '1',
      alignSelf: 'flex-end',
      fontFamily: 'mono',
      fontSize: '0.85cqw',
      lineHeight: '1',
      color: 'ink.muted',
      whiteSpace: 'nowrap',
    },
    // Measured from the bottom like the live depth fill (LiveKeyLayers), so they meet exactly at actuation.
    // Starts inside the top surface's side border (its inset plus border width), not on the skirt.
    marker: { position: 'absolute', left: '0.58cqw', w: '22%', h: '0.1cqw', bg: 'ink.muted', opacity: 0.45, pointerEvents: 'none' },
  },
  variants: {
    interactive: {
      true: { root: { cursor: 'pointer', _hover: { borderColor: 'keycap.hover' } } },
      false: {},
    },
    state: {
      idle: {},
      selected: { root: { borderColor: 'brand.solid', borderWidth: '0.18cqw', color: 'brand.fg', _hover: { borderColor: 'brand.solid' } } },
      dim: { root: { color: 'ink.faint' } },
    },
  },
  defaultVariants: { interactive: false, state: 'idle' },
})

const config = defineConfig({
  globalCss: {
    'html, body': { bg: 'surface.canvas', color: 'ink.text' },
    '::selection': { bg: 'brand.muted' },
  },
  theme: {
    keyframes: {
      fxSlideX: { from: { backgroundPosition: '0% 50%' }, to: { backgroundPosition: '200% 50%' } },
      fxSlideY: { from: { backgroundPosition: '50% 0%' }, to: { backgroundPosition: '50% 200%' } },
      fxHue: { from: { filter: 'hue-rotate(0deg)' }, to: { filter: 'hue-rotate(360deg)' } },
      fxBreathe: { '0%, 100%': { opacity: 0.25 }, '50%': { opacity: 1 } },
      fxRipple: { from: { transform: 'scale(0.2)', opacity: 1 }, to: { transform: 'scale(2.4)', opacity: 0 } },
      fxBlink: { '0%, 60%, 100%': { opacity: 0.15 }, '10%': { opacity: 1 } },
    },
    tokens: {
      colors: { iris, ink },
      sizes: {
        /** Fixed bottom block: section tabs + tab content (constant at every window size). */
        'layout.header': { value: '56px' },
        'layout.tabs': { value: '44px' },
        'layout.content': { value: '336px' },
      },
      fonts: {
        heading: { value: "'Inter Variable', system-ui, sans-serif" },
        body: { value: "'Inter Variable', system-ui, sans-serif" },
        mono: { value: "'JetBrains Mono Variable', ui-monospace, monospace" },
      },
    },
    semanticTokens: {
      colors: {
        brand: {
          solid: { value: { _light: '{colors.iris.600}', _dark: '{colors.iris.500}' } },
          contrast: { value: 'white' },
          fg: { value: { _light: '{colors.iris.700}', _dark: '{colors.iris.300}' } },
          muted: { value: { _light: '{colors.iris.100}', _dark: '{colors.iris.900}' } },
          subtle: { value: { _light: '{colors.iris.50}', _dark: '{colors.iris.950}' } },
          emphasized: { value: { _light: '{colors.iris.200}', _dark: '{colors.iris.800}' } },
          focusRing: { value: '{colors.iris.500}' },
          border: { value: { _light: '{colors.iris.300}', _dark: '{colors.iris.700}' } },
        },
        surface: {
          canvas: { value: { _light: '{colors.ink.50}', _dark: '{colors.ink.950}' } },
          sidebar: { value: { _light: 'white', _dark: '{colors.ink.950}' } },
          raised: { value: { _light: 'white', _dark: '{colors.ink.900}' } },
          sunken: { value: { _light: '{colors.ink.100}', _dark: '{colors.ink.850}' } },
          hover: { value: { _light: '{colors.ink.100}', _dark: '{colors.ink.850}' } },
          overlay: { value: { _light: '{colors.ink.50}', _dark: '{colors.ink.950}' } },
        },
        line: {
          subtle: { value: { _light: '{colors.ink.200}', _dark: '{colors.ink.800}' } },
          strong: { value: { _light: '{colors.ink.300}', _dark: '{colors.ink.700}' } },
        },
        ink: {
          strong: { value: { _light: '{colors.ink.950}', _dark: '{colors.ink.50}' } },
          text: { value: { _light: '{colors.ink.800}', _dark: '{colors.ink.200}' } },
          muted: { value: { _light: '{colors.ink.500}', _dark: '{colors.ink.400}' } },
          faint: { value: { _light: '{colors.ink.400}', _dark: '{colors.ink.500}' } },
        },
        // Keyboard drawn with outlines only (no fills).
        keyboard: {
          /** Solid fill of the drawing (it sits over the patterned stage). */
          bg: { value: '{colors.surface.canvas}' },
          frame: { value: '{colors.line.strong}' },
          bar: { value: '{colors.line.strong}' },
        },
        stage: {
          /** Backdrop pattern: barely above the canvas. */
          pattern: { value: { _light: '{colors.ink.200}', _dark: '{colors.ink.800}' } },
        },
        keycap: {
          border: { value: { _light: '{colors.ink.300}', _dark: '{colors.ink.700}' } },
          hover: { value: { _light: '{colors.ink.500}', _dark: '{colors.ink.400}' } },
          legend: { value: '{colors.ink.text}' },
        },
        // Chakra component token aliases
        bg: {
          DEFAULT: { value: '{colors.surface.canvas}' },
          panel: { value: '{colors.surface.raised}' },
          muted: { value: '{colors.surface.sunken}' },
          subtle: { value: '{colors.surface.hover}' },
        },
        border: {
          DEFAULT: { value: '{colors.line.subtle}' },
          muted: { value: '{colors.line.subtle}' },
          emphasized: { value: '{colors.line.strong}' },
        },
        fg: {
          DEFAULT: { value: '{colors.ink.text}' },
          muted: { value: '{colors.ink.muted}' },
          subtle: { value: '{colors.ink.faint}' },
        },
      },
    },
    slotRecipes: { keycap },
  },
})

export const system = createSystem(defaultConfig, config)
