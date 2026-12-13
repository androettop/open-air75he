# Configuration protocol (v3)

64-byte reports, no report ID, on firmware interface 1 ([USB](TECHNICAL.md#usb)). The first byte
selects the protocol:

| First byte | Protocol |
|---|---|
| `0x01`–`0x09` | QMK OpenRGB rev. D ([OpenRGB](#openrgb)) |
| `0x40`–`0x6F` | Configuration (below) |
| `55 06 00 02 01 00 00 00 01` | Enter the bootloader ([BOOTLOADER.md](BOOTLOADER.md#entering-it)) |

Each response echoes the command in byte 0. 16-bit values are little-endian. `OK = 0`, `ERR = 1`;
unknown commands reply `[cmd, ERR]`. Code: `firmware/src/confproto.rs`, `packages/protocol`.

## Modes

- 3 modes (index 0–2), all held in RAM. Factory: M1 Gaming, M2 Windows, M3 Mac.
- The active mode changes with `SET_MODE`, a mode key, a routine or the switch on the back; the
  keyboard starts in the one its switch position selects, or else the last one used.
- The switch on the back has 3 positions (left, centre, right). Moving it to a position works like
  pressing a key, set per position with `SWITCH` (by default M1, M2, M3); the same on every mode and
  layer.
- Each mode: 8 layers (0 base, 1 Fn), key settings, 8 Snap Tap pairs and whether they apply,
  the mode of each pair, 16 dynamic keystrokes, 16 mod taps, 16 toggle keys, lighting, game mode, 12-byte name.
- Macros and gamepad settings are shared by all modes.
- Commands act on the active mode. Changes stay in RAM until `SAVE`.

## Commands

| Cmd | Name | Request | Response |
|---|---|---|---|
| `0x40` | GET_INFO | — | `[40, proto=3, fw_major, fw_minor, fw_patch, keys=84, layers=8, leds=96, modes=3, snap_tap_pairs=8, status, macros=32, macro_steps=120, usb_layout, dks_slots=16, dks_bindings=4, mod_taps=16, toggle_keys=16, pair_modes=5, travel=1, sliders=4, midi=1, field=1, rest=1]` |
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
| `0x4B` | GET_MODE | — | `[4B, mode, flags, brightness, name(12)]` |
| `0x4C` | SET_MODE | `[4C, mode]` | `[4C, OK/ERR]` |
| `0x4D` | SET_OPTIONS | `[4D, flags, brightness, name(12)?]` | `[4D, OK]`. Name kept if missing or starting with 0. |
| `0x4E` | CALIBRATION | `[4E, action]`: 0 status, 1 start, 2 finish + save, 3 factory, 4 measure the rest again (as at power-up; every key released, ~40 ms; a key whose rest dropped since power-up gets its travel shortened by that much until power-off, as its sensor saturates at the bottom) | `[4E, calibrating, 11-byte bitmap of measured keys, measuring_rest, keys_compensated]` |
| `0x4F` | GET_LAYER_STATE | — | `[4F, base_layer, active_layers_bitmap, switch_position, mode, config_rev, live_flags, playing_macro]` |
| `0x50` | SET_HID_MUTE | `[50, on]` | `[50, OK]` ([mute](#mute)) |
| `0x51` | COLOR_CAL | `[51, op, r, g, b, precise, side_r, side_g, side_b]` | `[51, r, g, b, precise, side_r, side_g, side_b]` ([below](#colour-calibration)) |
| `0x52` | LIGHTING | `[52, 0]` read, `[52, 1, fields]` set | `[52, fields, host]` ([below](#lighting)) |
| `0x53` | CUSTOM_COLORS | `[53, op, start, count≤19, (r, g, b) × count]` | `[53, start, count, (r, g, b) × count]` |
| `0x54` | DIAG | — | [Diagnostics](#diagnostics) |
| `0x55` | LED_FRAME | `[55, start, count≤20]` | `[55, start, count, frame, (r, g, b) × count]` |
| `0x56` | MACRO_HEADER | `[56, op, slot, (set: steps, repeat, delay u16, name(12))]` | `[56, slot, valid, steps, repeat, delay u16, name(12)]` ([macros](#macros)) |
| `0x57` | MACRO_STEPS | `[57, op, slot, start, count≤14, (set: step u32 × count)]` | `[57, slot, start, count, step u32 × count]` |
| `0x58` | MACRO_COMMIT | `[58, slot, 1 write / 2 erase]` | `[58, OK/ERR]` |
| `0x59` | MACRO_RECORD | `[59, 0 status / 1 start / 2 stop / 3 read, start]` | `[59, recording, total, start, count≤14, step u32 × count]` |
| `0x5A` | GAMEPAD | `[5A, 0 read / 1 write / 2 restart, flags]` | `[5A, flags, on, usb_layout]` ([gamepad](#gamepad)) |
| `0x5B` | MACRO_PLAY | `[5B, slot / FF stop]` | `[5B, OK/ERR]` |
| `0x5C` | ROUTINE_HEADER | `[5C, op, slot, (set: nodes, enabled, name(12))]` | `[5C, slot, valid, nodes, enabled, name(12)]` ([routines](#routines)) |
| `0x5D` | ROUTINE_NODES | `[5D, op, slot, start, count≤4, (set: node × count)]` | `[5D, slot, start, count, node × count]` |
| `0x5E` | ROUTINE_COMMIT | `[5E, slot, 1 write / 2 erase]` | `[5E, OK/ERR]` |
| `0x5F` | ROUTINE_STATUS | — | `[5F, running bitmap, disabled, routines=8, max_nodes=40, var i32 × 8]` |
| `0x60` | ROUTINE_RUN | `[60, slot / FF stop all]` | `[60, OK]` |
| `0x61` | SEC_STATUS | — | `[61, flags, attempts_left, enroll, length, classes, iterations u32, confirming]` ([encryption](#encryption)) |
| `0x62` | SEC_ENROLL | `[62, 1 start / 2 cancel]` | like SEC_STATUS |
| `0x63` | SEC_ENABLE | `[63, salt(16)]` | `[63, OK/ERR]` |
| `0x64` | SEC_CONFIRM | `[64, 1 read / 2 disable / 3 wipe / 0 cancel]` | `[64, OK/ERR]` |
| `0x65` | SEC_LOCK | — | `[65, OK]` |
| `0x66` | ROUTINE_PEEK | `[66, slot, start]` | `[66, slot, start, count, i32 × count]`: live value of each node from `start` (sensors; 0 for the rest, and for random numbers). The keyboard evaluates them about 10 times a second for 2 s after each request. |
| `0x67` | SWITCH | `[67, 0 read / 1 write, keycode u16 × 3]` | `[67, position, keycode u16 × 3]`: what each position of the switch on the back does (left to right); writing saves |
| `0x68` | MODE_NAMES | — | `[68, modes, name × modes]` (12 bytes each) |
| `0x69` | DKS | `[69, 0 read / 1 write, slot, (write: dks)]` | `[69, OK/ERR, slot, dks]`: a [dynamic keystroke](#dynamic-keystrokes) |
| `0x6A` | MOD_TAP | `[6A, 0 read / 1 write, slot, (write: tap u16, hold u16, term)]` | `[6A, OK/ERR, slot, tap u16, hold u16, term]`: a [mod tap](#mod-taps-and-toggle-keys) |
| `0x6B` | TOGGLE_KEY | `[6B, 0 read / 1 write, slot, (write: keycode u16)]` | `[6B, OK/ERR, slot, keycode u16]`: key of a [toggle key](#mod-taps-and-toggle-keys) |
| `0x6C` | SOCD_MODES | `[6C, 0 read / 1 write, (write: mode × 8)]` | `[6C, OK, pairs=8, mode × 8]`: [mode](#snap-tap-pair-modes) of each Snap Tap pair |
| `0x6D` | TRAVEL | `[6D, 0 read / 1 write, start, count≤29, (write: travel u16 × count)]`, `[6D, 2]` save | `[6D, OK/ERR, start, count, travel u16 × count]`: calibrated travel of each key (sensor counts, 400–4095), as measured by `CALIBRATION` |
| `0x6E` | SLIDERS | `[6E, 0 read / 1 write, (write: slider × 4: first, last, forward u16, back u16, spacing)]` | `[6E, OK, sliders=4, slider × 4]`: touch sliders, global (saved with the switch keys). A light swipe along keys `first..last` (one row, left to right) sends `forward` for every `spacing` moved right and `back` for every `spacing` moved left (1/16 keys, 4–64; 16 = one key), while none of them is pressed. Unused: `first = last = 0xFF` |
| `0x6F` | FIELD | `[6F, start, count ≤ 30, lights 0/1, full / 8]` | `[6F, start, count, field i16 × count]`: magnetic field at each key relative to its rest, in ADC counts (negative as when the key goes down). For 1.5 s after each request the rest baselines are held and, with `lights`, the LEDs show the field (red positive, blue negative, full colour at `full` counts) |

`op`: 0 read, 1 set.

### Status and flags

| Field | Bits |
|---|---|
| GET_INFO `status` | 0: safe mode ([TECHNICAL.md](TECHNICAL.md#safe-mode)). 1: macros and routines encrypted. 2: macros and routines unavailable (locked or safe mode). |
| GET_INFO `usb_layout` | Gamepad interface present since boot: 0 none, 1 HID, 2 XInput. |
| GET_INFO `dks_slots` | Dynamic keystrokes per mode; 0 on firmware up to 1.8, which has no `DKS` command. |
| GET_INFO `mod_taps`, `toggle_keys`, `pair_modes` | Mod taps and toggle keys per mode, and number of Snap Tap pair modes; 0 on firmware without commands `6A`–`6C`. |
| GET_INFO `travel` | 1: the `TRAVEL` command exists. |
| GET_INFO `sliders` | Touch sliders (command `SLIDERS`); 0 on firmware without them. |
| GET_INFO `rest` | 1: `CALIBRATION` action 4 (measure the rest) exists. |
| GET_INFO `field` | 1: the `FIELD` command exists. |
| GET_INFO `midi` | 1: MIDI keycodes (`0x2D00 + note`, `0x2D80` octave −, `0x2D81` octave +, `0x2D82` sustain) and the USB MIDI interfaces. |
| GET_MODE / SET_OPTIONS `flags` | 0: game mode. 1: Snap Tap off (pairs kept but not applied). |
| GET_LAYER_STATE `config_rev` | Increments when a key changes a setting (lighting, performance, game mode…), so the configurator re-reads the mode. |
| GET_LAYER_STATE `live_flags` | 0: gamepad on. 1: a macro is playing (`playing_macro`, else `FF`). 2: recording a macro. 3: encrypted. 4: macros and routines available. 5: reading confirmed on the keyboard. 6: the keyboard is taking keys for itself (passphrase, confirmation). |

### Key settings

`settings` = `actuation, flags, rt_press, rt_release`. Depth units: 0 (rest) to 250 (bottom). Values
are clamped.

| Field | Range | Meaning |
|---|---|---|
| `actuation` | 5–245 | Actuation point. |
| `flags` | bits 0–1 | 0: Rapid Trigger. 1: continuous RT (re-arms at any depth). |
| `rt_press`, `rt_release` | 1–200 | Travel down / up needed to re-press / release. |

### Dynamic keystrokes

A dynamic keystroke (DKS) sends up to four keys depending on how deep its key is pressed. Each mode
has 16 of them. A key uses dynamic keystroke `n` with the keycode `0x2A00 + n`, so it is set per
layer like any other key. Rapid Trigger and the key's actuation point do not apply to it; Snap Tap
does, to everything it sends.

`dks` = `top, bottom, keycode u16 × 4, actions × 4` (14 bytes), one per slot:

| Field | Range | Meaning |
|---|---|---|
| `top` | 5–225 | First point, in depth units. |
| `bottom` | `top + 20`–245 | Deep point. |
| `keycode` | [keycode](#keycodes) | Key of each binding (0 = none): anything but gamepad inputs, transparent, dynamic keystrokes, mod taps and toggle keys, which are stored as 0. |
| `actions` | 2 bits per point | What each binding does at each point, point 0 in bits 0–1. |

The key crosses four points, in this order on a full press: 0 going down past `top`, 1 going down
past `bottom`, 2 coming back up past `bottom`, 3 coming back up past `top` (the way up has 8 units
of hysteresis). Actions: 0 nothing, 1 tap (pressed in one report, released in the next), 2 press and
hold, 3 release. Everything still held is released at point 3. A binding held from point 0 to
point 3 behaves like a normal key with its actuation point at `top`; one held from 1 to 2 is down
only while the key is bottomed out.

A key past its first point keeps its dynamic keystroke until it is back up, whatever the layers do
meanwhile. If two keys share one dynamic keystroke, only one of them uses it at a time.

### Mod taps and toggle keys

Each mode has 16 mod taps and 16 toggle keys. Like dynamic keystrokes, a key uses one with a
keycode (`0x2B00 + n`, `0x2C00 + n`), per layer, and what they send can be any keycode except
gamepad inputs, transparent, dynamic keystrokes, mod taps and toggle keys.

- **Mod tap**: `tap u16, hold u16, term` (`term` in units of 10 ms, 5–100). The key sends `tap`
  (pressed in one report, released in the next) if it is released before `term`, and holds `hold`
  from then on otherwise. Pressing any other key before `term` also makes it a hold, and the hold
  applies to that key (a modifier, a layer).
- **Toggle key**: one keycode. A tap (under 200 ms) leaves the key held until the toggle key is
  pressed again; held longer, it is released when the toggle key is.

### Snap Tap pair modes

`SOCD_MODES` sets, for each pair of `SET_SOCD` by position, which key is sent while both are held:

| Mode | Sent |
|---|---|
| 0 | The last one pressed (Snap Tap). The default, and the only one on firmware without the command. |
| 1 | The one pressed deeper (Rapid Shift), with 8 units of hysteresis; both once both are past 235 units. |
| 2 | Neither. |
| 3 | The first key of the pair. |
| 4 | The second key of the pair. |

The modes apply only while Snap Tap is on, like the pairs.

### Lighting

`fields` = `mode, h, s, v, speed, dir, side_mode, side_h, side_s, side_speed, side_multicolour, side_v`.

| Field | Values |
|---|---|
| `mode` | Key effect 0–22. On set, `0xFF` (Direct) hands the LEDs to the host (OpenRGB, SignalRGB) and leaves every stored field as it is. Invalid → Static. |
| `h, s, v` | User colour (HSV) and effect brightness, 0–255. |
| `speed`, `side_speed` | 0 slowest – 255 fastest. |
| `dir` | Bit 0 direction, bit 1 multicolour. |
| `side_mode` | Side-bar effect 0–4. |
| `side_h, side_s, side_v` | Side-bar colour (HSV), 0–255. |
| `side_multicolour` | 0/1. |

`host` (answer only) is 1 while the host drives the LEDs (Direct mode). That state is in RAM only,
outside the modes: switching modes keeps it, nothing saves it, and the global brightness is not
applied while it lasts. Setting any other `mode` (or a non-Direct OpenRGB mode) gives the LEDs back
to the keyboard. Before 1.11 Direct was stored as the mode's `mode` (and could be saved); stored
modes with `0xFF` load as Static.

Effects: [LIGHTING.md](LIGHTING.md). Global brightness is set with `SET_OPTIONS`, Custom colours with
`CUSTOM_COLORS` (keys 0–83 only).

### Colour calibration

| Field | Meaning | Default |
|---|---|---|
| `r, g, b` | Key LED white-balance gains | 255, 125, 100 |
| `precise` | 1 precise, 0 bright ([modes](LIGHTING.md#colour-calibration)) | 1 |
| `side_r, side_g, side_b` | Side-bar gains | 255, 255, 255 |

On set, side gains all 0 means "keep current". Changes apply at once and persist on `SAVE`.

### Macros

32 slots shared by all modes, up to 120 steps each. A step is a u32: `kind << 24 | arg`.

| Kind | Step | `arg` |
|---|---|---|
| 1 | Key down | Keycode: HID key, media key or mouse button (`0x2700`–`0x2704`). |
| 2 | Key up | Keycode. |
| 3 | Tap (down, then up) | Keycode. |
| 4 | Wait | Milliseconds. |

`repeat`: 0 once, 1 while the key is held, 2 until pressed again. `delay` (ms): when non-zero, recorded
waits are ignored and this delay follows every key step. A macro changes one key per report.

Writing: stage the header (`MACRO_HEADER` op 1) and the steps (`MACRO_STEPS` op 1), then
`MACRO_COMMIT`, which rewrites the slot's flash sector (a few tens of ms). Reading (op 0) returns
what is stored; `valid = 0` is an empty slot.

Recording: `MACRO_RECORD` start makes the keyboard store every key press and release (HID, media,
mouse buttons) with the waits between them, until stop or 120 steps. The configurator mutes the
keyboard meanwhile.

### Routines

8 routines shared by all modes, run by the keyboard (not in [safe mode](TECHNICAL.md#safe-mode)).
Each is a graph of up to 40 nodes of 12 bytes:

| Bytes | Field |
|---|---|
| 0 | `type` (below) |
| 1, 2 | `next`, `alt`: node indices of the flow (`FF` = end); conditions go to `alt` when false |
| 3 | `refs`: bit k set → argument k is the index of a sensor node whose value is used |
| 4–9 | Arguments `a`, `b`, `c` (i16) |
| 10, 11 | Editor position (x, y) |

Node 0 is the trigger. A running routine executes up to 16 nodes per loop, stops at a wait, and
changes at most one key per report. Writing works like macros: stage the header and nodes, then
commit.

| Type | Trigger (node 0) | Arguments |
|---|---|---|
| 1, 2 | Key pressed, released | key |
| 3 | Key held | key, ms |
| 4 | Key pressed past a depth | key, % |
| 5 | Two keys together | key, key |
| 6, 7 | Layer on, off | layer |
| 8 | Mode changed | mode (−1 any) |
| 9 | Keyboard started | — |
| 10 | Every N seconds | s |
| 11, 12 | Idle for N s, back after N s idle | s |
| 13 | Host lock LED changed | 0 Num, 1 Caps, 2 Scroll; on/off |
| 14 | Double tap | key, ms |

| Type | Action | Arguments |
|---|---|---|
| 32, 33, 34 | Tap, press, release a keycode | keycode (HID, media, mouse buttons; other keycodes run their function) |
| 35 | Wait | ms |
| 36 | Play macro | slot |
| 37 | Brightness | 0–255 |
| 38 | Key effect | effect |
| 39, 40 | Key, side bar colour | hue, saturation |
| 41 | Light a key | key, hue (−1 white), ms |
| 42, 43 | Set, add to variable | variable 0–7, value |
| 44 | Layer | layer, 0 off / 1 on / 2 toggle |
| 45 | Mode | 0–2 |
| 46 | Gamepad | 0 off / 1 on / 2 toggle |
| 47 | Stop | — |
| 48 | Run routine | slot |
| 49 | Effect speed | 0–255 |
| 50 | Light all keys | hue (−1 white), ms |
| 51 | Lock the encrypted data | — |
| 64 | Compare (condition) | value, op (0 =, 1 ≠, 2 <, 3 >, 4 ≤, 5 ≥), value |
| 65 | Chance (condition) | % |

| Type | Sensor (value) | Arguments |
|---|---|---|
| 96 | Key depth (%) | key |
| 97 | Key pressed (0/1) | key |
| 98 | Layer active (0/1) | layer |
| 99 | Mode (1–3) | — |
| 100, 101 | Seconds since start, since the last key | — |
| 102 | Key presses per minute | — |
| 103 | Host lock LED (0/1) | which |
| 104 | Brightness | — |
| 105 | Variable | 0–7 |
| 106 | Random | 0…max−1 |
| 107 | Gamepad on (0/1) | — |
| 108 | Math | value, op (0 +, 1 −, 2 ×, 3 ÷, 4 mod, 5 min, 6 max), value |
| 109 | Key effect | — |

### Encryption

Optional. Macros and routines can be encrypted with a passphrase typed **on the keyboard**: the
sequence of physical keys (HID usage | Shift bit), so it doesn't depend on the computer's layout and
never reaches it — while it is typed the keyboard sends no keys.

- Key: PBKDF2-HMAC-SHA256(passphrase, salt, iterations) → HMAC labels give an AES-256 key and a
  check value. Only salt, iterations and check value are stored (sector `0x08037800`). Slots are
  stored as `[nonce (2 words), AES-256-CTR(slot)]`, with a nonce made of a counter bumped at each
  unlock and the writes since.
- Macros and routines run from a RAM copy, decrypted when the passphrase is typed (letters lit
  white, Enter submits, Backspace deletes, Esc skips). Three wrong tries or Esc: the keyboard keeps
  working without macros and routines.
- Turning it on: `SEC_ENROLL` start, the user types a passphrase (at least 8 characters) and
  repeats it, then `SEC_ENABLE` with 16 random bytes of salt.
- While encrypted, reading macro steps and routine nodes, writing them, turning encryption off and
  erasing need `SEC_CONFIRM` and Enter on the keyboard (Esc refuses, 30 s timeout). Reading stays
  allowed until the keyboard locks (`SEC_LOCK`, the Lock key `0x2900`, routine action 51) or
  restarts.

`flags`: bit 0 encrypted, 1 unlocked, 2 reading confirmed, 3 asking for the passphrase, 4 choosing
one, 5 deriving the key, 6 gave up (wrong 3 times or Esc), 7 macros and routines available.
`enroll`: 0 idle, 1 first entry, 2 confirmation, 3 match, 4 mismatch, 5 too short. `classes`: bit 0
lowercase, 1 uppercase, 2 digits, 3 symbols or space. `confirming`: 0 none, 1 read, 2 disable, 3
wipe.

### Robustness

Every report is handled as a full 64-byte buffer (a short one reads as zeros), so no command can
read past it; out-of-range indices and counts are clamped or refused. The MPU keeps 32 bytes between
the statics and the stack inaccessible, so a stack overflow faults instead of overwriting data.

### Gamepad

`flags`: bit 0 enabled, 1 XInput (else HID gamepad), 2 keyboard keys along with the gamepad, 3 keys
bound to the gamepad send only gamepad input (else also the key on the layers below), 4 circular
sticks (each stick's position is limited to a circle, so diagonals don't exceed full scale).

Writing applies bits 2–4 at once and saves. Bits 0–1 decide the USB interfaces, read at boot: if
`usb_layout` no longer matches, send op 2 to restart the keyboard. The keyboard can switch the
gamepad on and off (`on`) with keycode `0x2620`; when off, gamepad keys do nothing.

Sticks and triggers follow the analog depth of their keys (dead zone 4 %, full scale at 80 % of
travel); buttons follow each key's actuation.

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
| 21–24 | Stack headroom: bytes between the statics and the deepest the stack has reached since boot (u32). |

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
| `0x2100`–`0x210E` | Lighting: toggle, brightness +/−, hue +/−, next effect, speed +/−, colour mode, next side effect, saturation +/−, previous effect, direction, multicolour |
| `0x2110 + n` | Preset colour `n` (0 off, 1–9) |
| `0x2120 + n` | Key effect `n` (0–22, [LIGHTING.md](LIGHTING.md)) |
| `0x2140 + n` | Side bar effect `n` (0–4) |
| `0x2160`–`0x2167` | Side bars: brightness +/−, hue +/−, speed +/−, multicolour, previous effect |
| `0x2200` | Enter the bootloader |
| `0x2300 + n` | Mode M(n+1); `0x2303` next mode |
| `0x2400` | Toggle game mode |
| `0x2401` | Toggle Snap Tap |
| `0x2500`–`0x2505` | All keys: Rapid Trigger, continuous RT, actuation −/+ 0.1 mm, RT sensitivity finer/coarser |
| `0x2600 + n` | Gamepad button `n` (XInput order: D-pad ↑↓←→, Start, Back, LS, RS, LB, RB, Guide, —, A, B, X, Y) |
| `0x2610`–`0x2619` | Left stick ←→↑↓, right stick ←→↑↓, LT, RT |
| `0x2620` | Gamepad on / off |
| `0x2700`–`0x2704` | Mouse buttons 1–5 (left, right, middle, back, forward) |
| `0x2710`–`0x2717` | Mouse move ↑↓←→, wheel ↑↓←→ (speed follows key depth and ramps up) |
| `0x2718`, `0x2719` | Mouse slow, fast (while held) |
| `0x2800 + n` | Macro `n` (0–31) |
| `0x2900` | Lock the encrypted macros and routines |
| `0x2A00 + n` | [Dynamic keystroke](#dynamic-keystrokes) `n` (0–15) |
| `0x2B00 + n` | [Mod tap](#mod-taps-and-toggle-keys) `n` (0–15) |
| `0x2C00 + n` | [Toggle key](#mod-taps-and-toggle-keys) `n` (0–15) |
| `0x2D00 + note` | MIDI note 0–127 (60 = middle C), velocity from how fast the key goes down |
| `0x2D80` / `0x2D81` | MIDI octave − / + (±4) |
| `0x2D82` | MIDI sustain pedal (CC 64) while held |
| `0x3000 + (n << 8) + k` | `LT(n, k)`: tap (< 200 ms, no other key) = HID `k`, hold = layer `n` |

## OpenRGB

Add the keyboard in OpenRGB under Settings → QMK (VID `19F5`, PID `6120`). Supported commands:
`0x01`–`0x07`, plus `0x08`/`0x09` for direct LED writes.

OpenRGB only knows QMK effects, so each effect is listed under the closest QMK mode code
(`QMK_MODES` in `firmware/src/openrgb.rs`). `GET_ENABLED_MODES` returns those codes. `SET_MODE` and
`GET_MODE_INFO` number them from 1 in QMK order, with Direct last. Custom appears as Direct.
Direct is the host state above: `SET_MODE` to Direct is never saved (its save flag is ignored); any
other mode, saved or not, gives the LEDs back to the keyboard.
