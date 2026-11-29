import { chakra, type HTMLChakraProps } from '@chakra-ui/react'

/** Wave packet (Gaussian × cosine) engraved on the keycap's top surface. */
const WAVE = 'M7.50 14.01L7.85 14.06L8.21 14.13L8.56 14.21L8.92 14.26L9.27 14.25L9.62 14.15L9.98 13.92L10.33 13.59L10.69 13.21L11.04 12.89L11.40 12.76L11.75 12.94L12.10 13.48L12.46 14.36L12.81 15.42L13.17 16.40L13.52 17.01L13.88 17.01L14.23 16.28L14.58 14.92L14.94 13.18L15.29 11.49L15.65 10.25L16 9.80L16.35 10.25L16.71 11.49L17.06 13.18L17.42 14.92L17.77 16.28L18.12 17.01L18.48 17.01L18.83 16.40L19.19 15.42L19.54 14.36L19.90 13.48L20.25 12.94L20.60 12.76L20.96 12.89L21.31 13.21L21.67 13.59L22.02 13.92L22.38 14.15L22.73 14.25L23.08 14.26L23.44 14.21L23.79 14.13L24.15 14.06L24.50 14.01'
/** Its envelope ±|ψ|, dotted. */
const ENVELOPE = 'M8.50 13.73L9.25 13.52L10 13.20L10.75 12.74L11.50 12.13L12.25 11.38L13 10.56L13.75 9.74L14.50 9.04L15.25 8.57L16 8.40L16.75 8.57L17.50 9.04L18.25 9.74L19 10.56L19.75 11.38L20.50 12.13L21.25 12.74L22 13.20L22.75 13.52L23.50 13.73M8.50 14.27L9.25 14.48L10 14.80L10.75 15.26L11.50 15.87L12.25 16.62L13 17.44L13.75 18.26L14.50 18.96L15.25 19.43L16 19.60L16.75 19.43L17.50 18.96L18.25 18.26L19 17.44L19.75 16.62L20.50 15.87L21.25 15.26L22 14.80L22.75 14.48L23.50 14.27'

/**
 * open-air75he mark: a lilac keycap seen from above (skirt and top surface, like the Air75 HE's
 * iris keycaps) with a quantum wave packet and its envelope engraved on it. Same drawing as
 * `docs/images/logo.svg`; `public/favicon.svg` is a simplified version for 16 px.
 */
export function Logo(props: HTMLChakraProps<'svg'>) {
  return (
    <chakra.svg viewBox="0 0 32 32" fill="none" aria-hidden flexShrink="0" {...props}>
      <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" fill="#6a4fe8" fillOpacity="0.9" stroke="#5a3fcc" />
      <rect x="6" y="4" width="20" height="20" rx="5" fill="#c9bfff" fillOpacity="0.92" />
      <path d={ENVELOPE} stroke="#4a35a5" strokeOpacity="0.55" strokeWidth="0.7" strokeLinecap="round" strokeDasharray="0.1 1.3" />
      <path d={WAVE} stroke="#251c4f" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </chakra.svg>
  )
}
