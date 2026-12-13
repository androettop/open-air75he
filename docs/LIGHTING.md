# Lighting

Code: `firmware/src/effects.rs` (effects), `firmware/src/effect_tables.rs` (fixed tables),
`firmware/src/leds.rs` (output, calibration). Configured with `0x52` LIGHTING
([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md#lighting)), Fn keys, or OpenRGB.

## LEDs

| Index | LEDs |
|---|---|
| 0–83 | Keys |
| 84–89 | Left bar, top to bottom |
| 90–95 | Right bar, top to bottom |

- Refresh: every 20 ms (50 fps), sent without blocking the main loop.
- Global brightness is applied at send time, except in Direct mode (OpenRGB, SignalRGB), where the
  host's colours already carry the brightness. Each key effect also has its own brightness (`v`).

## Timing

- An effect advances one step when its counter passes `base + k·s`, then the counter resets.
- Key effects count half-milliseconds; side-bar effects count milliseconds.
- `s` = `4 · (255 − speed) / 255`: 0 fastest, 4 slowest.
- Example: Spectrum (`20 + 8s`) steps every 10 ms at full speed, 26 ms at the slowest.

## Geometry and colour

- Keys sit on a 23 × 6 grid (`GRID`).
- Reactive effects use four per-column row masks that spread diagonally. After `n` steps they form a
  diamond ring at distance `n` from the key.
- Colours come from a 224-hue rainbow (`RAINBOW`, with a white segment) or the user colour.
- Scaling: `(c · f + c) >> 8`.
- Nothing is random. Stars, drops and fireworks follow fixed tables.
- `dir` bit 0 reverses direction; bit 1 uses rainbow hues instead of the user colour.

## Key effects

| # | Name | Threshold | Description |
|---|---|---|---|
| 0 | Custom | 51 | Per-key colours from `CUSTOM_COLORS`. |
| 1 | Spectrum | > 20 + 8s | Whole keyboard cycles the rainbow. |
| 2 | Staircase | 51 | Per column, a colour that lightens and fades to the right. |
| 3 | Static | 51 | Solid colour; multicolour = rainbow across columns. |
| 4 | Breathing | > 22 + 10s | Breathing; multicolour cycles `PALETTE` (8 colours). |
| 5 | Hundred flowers | > 25 + 12s | Each key's own hue (`FLOWER_STEP`), advancing. |
| 6 | Wave | > 15 + 8s | Column wave (rainbow or `WAVE` brightness). |
| 7 | Up & down wave | > 15 + 8s | Row wave. |
| 8 | Fountain | ≥ 25 + 8s | Rings from the centre (`FOUNTAIN`). |
| 9 | Galaxy | > 5 + 10s | Each key twinkles with its own phase (`STAR_ORDER`). |
| 10 | Rotation | > 20 + 5s | 11 sectors rotating around the centre (`VORTEX`). |
| 11 | Tide | > 20 + 6s | Everything pulses (`TIDE`); bottom row brighter. |
| 12 | Sea wave | ≥ 8 + 5s | Vertical bar sweeping back and forth with a trail. |
| 13 | Ripple | ≥ 20 + 10s | Rings from each pressed key. |
| 14 | Constant ripple | ≥ 15 + 10s | Fully lit; each press sends a dark ring carrying the next colour. |
| 15 | Single point | > 5 + 10s | Pressed key lights, fades on release. |
| 16 | Grid | ≥ 15 + 10s | Neighbours of the pressed key light up. |
| 17 | Piano | ≥ 18 + 10s | Column bars grow while a key is held. |
| 18 | Flowing light | > 20 + 8s | Heads run along rows with a trail (`PULSE`). |
| 19 | Falling rain | > 24 + 12s | Drops fall down columns (`RAIN_COLUMNS`). |
| 20 | Starry | > 22 + 8s | Stars in `STAR_ORDER`. |
| 21 | Firework | > 20 + 15s | Bursts expanding in rings (`FIREWORK`). |
| 22 | Wave band | > 20 + 8s | V-shaped band descending from column 8, bouncing. |

Mode `0xFF` (Direct) gives the LEDs to OpenRGB or SignalRGB, in RAM only and outside the modes
([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md#lighting)). **Fn + F3** cycles 6–19, 22, 1, 2, 4, 5.

## Side-bar effects

| # | Name | Threshold | Description |
|---|---|---|---|
| 0 | Flowing light | > 10 + 10s | Light running along the bar (rainbow or `WAVE`). |
| 1 | Neon | > 10 + 10s | Whole bar cycles the rainbow. |
| 2 | Static | 51 | Solid colour. |
| 3 | Breathe | > 8 + 10s | Breathing; multicolour cycles `PALETTE`. |
| 4 | Off | — | Off. |

**Fn + F5** selects the next one. The bars have their own hue, saturation, speed and multicolour flag.

## Colour calibration

Toggle with **Fn + F4** or `0x51` ([fields and defaults](CONFIG_PROTOCOL.md#colour-calibration)).

| Mode | Processing | Result |
|---|---|---|
| Precise (default) | Gamma 2.2 on the hue only (channel ratios), then per-channel gains. | Accurate colours, neutral white, less brightness. Brightness stays linear, so effect curves keep their shape. |
| Bright | None. | Full output; white looks slightly blue. |

- Red is the weakest channel, so the key gains lower green and blue. The defaults were set by eye.
- The side bars have separate gains because their diffuser shifts the white point.
- The drivers' global current is the same in both modes.
