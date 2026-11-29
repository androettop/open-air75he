# Configuration protocol (v2)

64-byte reports, no report ID, on firmware interface 1 ([USB](TECHNICAL.md#usb)). The first byte
selects the protocol:

| First byte | Protocol |
|---|---|
| `0x01`–`0x09` | QMK OpenRGB rev. D ([OpenRGB](#openrgb)) |
| `0x40`–`0x55` | Configuration (below) |
| `55 06 00 02 01 00 00 00 01` | Enter the bootloader ([BOOTLOADER.md](BOOTLOADER.md#entering-it)) |

Each response echoes the command in byte 0. 16-bit values are little-endian. `OK = 0`, `ERR = 1`;
unknown commands reply `[cmd, ERR]`. Code: `firmware/src/confproto.rs`, `packages/protocol`.

## Modes

- 3 modes, one per switch position: M1 left (index 0), M2 centre (1), M3 right (2), all held in RAM.
  Factory: M1 Gaming, M2 Windows, M3 Mac.
- `SET_MODE` or a mode key overrides the switch until it moves.
- Each mode: 8 layers (0 base, 1 Fn), key settings, 8 Snap Tap pairs, lighting, game mode, 12-byte
  name.
- Commands act on the active mode. Changes stay in RAM until `SAVE`.

## Commands

| Cmd | Name | Request | Response |
|---|---|---|---|
| `0x40` | GET_INFO | — | `[40, proto=2, fw_major, fw_minor, fw_patch, keys=84, layers=8, leds=96, modes=3, snap_tap_pairs=8]` |
| `0x41` | GET_KEYMAP | `[41, layer, start, count≤29]` | `[41, layer, start, count, code u16 × count]` or `[41, ERR]` |
| `0x42` | SET_KEYMAP | `[42, layer, start, count≤29, code u16 × count]` | `[42, OK/ERR]` |
| `0x43` | GET_PRESSED | — | `[43, 11-byte bitmap]`, bit `i` = key `i` |
| `0x44` | GET_DEPTH | `[44, start, count≤30]` | `[44, start, count, depth u16 × count]`, ‰ of travel |
| `0x45` | GET_KEY_SETTINGS | `[45, start, count≤15]` | `[45, start, count, settings × count]` |
| `0x46` | SET_KEY_SETTINGS | `[46, start, count≤15, settings × count]` | `[46, OK/ERR]` |
| `0x47` | SAVE | — | `[47, OK]`. Writes all modes, and the global sector if colour calibration changed. |
| `0x48` | RESET_DEFAULTS | — | `[48, OK]`. Active mode to factory, saved. |
| `0x49` | GET_SOCD | — | `[49, n, (a, b) × n]`, `FF FF` = empty |
| `0x4A` | SET_SOCD | `[4A, n, (a, b) × n]` | `[4A, OK]`. Invalid pairs (out of range, `a == b`) become empty. |
| `0x4B` | GET_MODE | — | `[4B, mode, game_mode, brightness, name(12)]` |
| `0x4C` | SET_MODE | `[4C, mode]` | `[4C, OK/ERR]` |
| `0x4D` | SET_OPTIONS | `[4D, game_mode, brightness, name(12)?]` | `[4D, OK]`. Name kept if missing or starting with 0. |
| `0x4E` | CALIBRATION | `[4E, action]`: 0 status, 1 start, 2 finish + save, 3 factory | `[4E, calibrating, 11-byte bitmap of measured keys]` |
| `0x4F` | GET_LAYER_STATE | — | `[4F, base_layer, active_layers_bitmap, switch_position, mode]` |
| `0x50` | SET_HID_MUTE | `[50, on]` | `[50, OK]` ([mute](#mute)) |
| `0x51` | COLOR_CAL | `[51, op, r, g, b, precise, side_r, side_g, side_b]` | `[51, r, g, b, precise, side_r, side_g, side_b]` ([below](#colour-calibration)) |
| `0x52` | LIGHTING | `[52, 0]` read, `[52, 1, fields]` set | `[52, fields]` ([below](#lighting)) |
| `0x53` | CUSTOM_COLORS | `[53, op, start, count≤19, (r, g, b) × count]` | `[53, start, count, (r, g, b) × count]` |
| `0x54` | DIAG | — | [Diagnostics](#diagnostics) |
| `0x55` | LED_FRAME | `[55, start, count≤20]` | `[55, start, count, frame, (r, g, b) × count]` |

`op`: 0 read, 1 set.

### Key settings

`settings` = `actuation, flags, rt_press, rt_release`. Depth units: 0 (rest) to 250 (bottom). Values
are clamped.

| Field | Range | Meaning |
|---|---|---|
| `actuation` | 5–245 | Actuation point. |
| `flags` | bits 0–1 | 0: Rapid Trigger. 1: continuous RT (re-arms at any depth). |
| `rt_press`, `rt_release` | 1–200 | Travel down / up needed to re-press / release. |

### Lighting

`fields` = `mode, h, s, v, speed, dir, side_mode, side_h, side_s, side_speed, side_multicolour, side_v`.

| Field | Values |
|---|---|
| `mode` | Key effect 0–22, or `0xFF` direct (OpenRGB). Invalid → Static. |
| `h, s, v` | User colour (HSV) and effect brightness, 0–255. |
| `speed`, `side_speed` | 0 slowest – 255 fastest. |
| `dir` | Bit 0 direction, bit 1 multicolour. |
| `side_mode` | Side-bar effect 0–4. |
| `side_h, side_s, side_v` | Side-bar colour (HSV), 0–255. |
| `side_multicolour` | 0/1. |

Effects: [LIGHTING.md](LIGHTING.md). Global brightness is set with `SET_OPTIONS`, Custom colours with
`CUSTOM_COLORS` (keys 0–83 only).

### Colour calibration

| Field | Meaning | Default |
|---|---|---|
| `r, g, b` | Key LED white-balance gains | 255, 125, 100 |
| `precise` | 1 precise, 0 bright ([modes](LIGHTING.md#colour-calibration)) | 1 |
| `side_r, side_g, side_b` | Side-bar gains | 255, 255, 255 |

On set, side gains all 0 means "keep current". Changes apply at once and persist on `SAVE`.

### Mute

While on, the keyboard sends empty key reports and ignores key actions (lighting, mode, game mode)
but still answers requests. The configurator uses it on screens that capture keys. It expires after
1.5 s unless renewed.

### Diagnostics

| Bytes | Value |
|---|---|
| 1–4 | Main loop iterations/s (u32). |
| 5–6 | LED frames/s (u16). |
| 7–16 | Average µs × 100 per loop (u16 × 5): USB, sensors, matrix, effects, LED output. |
| 17–20 | Firmware milliseconds (u32). |

### LED frame

Colours of the last frame sent, brightness applied. `frame` is a counter. The configurator polls it
for its live preview. LED order: [LIGHTING.md](LIGHTING.md#leds).

## Keycodes

| Code | Meaning |
|---|---|
| `0x0000` | None |
| `0x0001` | Transparent |
| `0x0004`–`0x00E7` | HID key (Keyboard page) |
| `0x1000 \| usage` | Media key (Consumer page) |
| `0x2000 + n` | `MO(n)`: layer while held |
| `0x2010 + n` | `TG(n)`: toggle layer |
| `0x2020 + n` | `TO(n)`: only layer `n` plus base |
| `0x2030 + n` | `DF(n)`: set base layer |
| `0x2100`–`0x2109` | Lighting: toggle, brightness +/−, hue +/−, next effect, speed +/−, colour mode, next side effect |
| `0x2110 + n` | Preset colour `n` (0 off, 1–9) |
| `0x2200` | Enter the bootloader |
| `0x2300 + n` | Mode M(n+1) until the switch moves |
| `0x2400` | Toggle game mode |
| `0x3000 + (n << 8) + k` | `LT(n, k)`: tap (< 200 ms, no other key) = HID `k`, hold = layer `n` |

## OpenRGB

Add the keyboard in OpenRGB under Settings → QMK (VID `19F5`, PID `6120`). Supported commands:
`0x01`–`0x07`, plus `0x08`/`0x09` for direct LED writes.

OpenRGB only knows QMK effects, so each effect is listed under the closest QMK mode code
(`QMK_MODES` in `firmware/src/openrgb.rs`). `GET_ENABLED_MODES` returns those codes. `SET_MODE` and
`GET_MODE_INFO` number them from 1 in QMK order, with Direct last. Custom appears as Direct.
