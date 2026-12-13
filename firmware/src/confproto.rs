//! Configuration protocol v3 (commands 0x40..0x6F on interface 1, 64-byte reports).
//! See docs/CONFIG_PROTOCOL.md. Every response starts with the command byte.

use crate::config::{Config, Dks, ModTap, DKS_BINDINGS, DKS_LEN, DKS_SLOTS, MOD_TAPS, MOD_TAP_LEN, PAIR_SECOND, TOGGLE_KEYS, LAYERS, MODES, NAME_LEN, SOCD_PAIRS};
use crate::keyboard::Keyboard;
use crate::macros::{self, Staging, MACROS, MAX_STEPS};
use crate::routines::{self, Routines, ROUTINES};
use crate::security::{Purpose, Security};
use crate::store;
use crate::leds::{ColorCal, NUM_LEDS};
use crate::light::{KeyLight, LightState, SideLight};
use crate::matrix::{KeySettings, Matrix, N};
use crate::slider::{SliderConf, SLIDERS, SLIDER_LEN};

pub const PROTOCOL_VERSION: u8 = 3;

pub const GET_INFO: u8 = 0x40;
pub const GET_KEYMAP: u8 = 0x41;
pub const SET_KEYMAP: u8 = 0x42;
pub const GET_PRESSED: u8 = 0x43;
pub const GET_DEPTH: u8 = 0x44;
pub const GET_KEY_SETTINGS: u8 = 0x45;
pub const SET_KEY_SETTINGS: u8 = 0x46;
pub const SAVE: u8 = 0x47;
pub const RESET_DEFAULTS: u8 = 0x48;
pub const GET_SOCD: u8 = 0x49;
pub const SET_SOCD: u8 = 0x4A;
pub const GET_MODE: u8 = 0x4B;
pub const SET_MODE: u8 = 0x4C;
pub const SET_OPTIONS: u8 = 0x4D;
pub const CALIBRATION: u8 = 0x4E;
pub const GET_LAYER_STATE: u8 = 0x4F;
/// `[cmd, 1|0]`: suppress key reports for 1.5 s (the host renews it while capturing keys).
pub const SET_HID_MUTE: u8 = 0x50;
/// `[cmd, 0 read | 1 write, r, g, b, precise, side r, g, b]` → `[cmd, r, g, b, precise, side r, g, b]`:
/// colour calibration and mode.
pub const COLOR_CAL: u8 = 0x51;
/// `[cmd, 0 read | 1 write, key: mode, h, s, v, speed, dir, bars: mode, h, s, speed, rainbow]`
/// → same layout from byte 1: key and side bar effects.
pub const LIGHTING: u8 = 0x52;
/// `[cmd, 0 read | 1 write, start, count ≤ 19, (r, g, b) × count]`
/// → `[cmd, start, count, (r, g, b) × count]`: per-key colours of the Custom effect.
pub const CUSTOM_COLORS: u8 = 0x53;
/// `[cmd]` → `[cmd, loops/s u32, LED frames/s u16, mean µs per loop u16 × 5, ms u32, stack
/// bytes never used u32]`
/// (USB, sensors, matrix, effects, LED output).
pub const DIAG: u8 = 0x54;
/// `[cmd, start, count ≤ 20]` → `[cmd, start, count, frame, (r, g, b) × count]`: colours of the
/// last LED frame (used for the live preview).
pub const LED_FRAME: u8 = 0x55;
const MAX_LED_FRAME: usize = 20; // 4 + 20 * 3 = 64
/// `[cmd, 0 read | 1 stage, slot, (stage: steps, repeat, delay u16, name 12)]`
/// → `[cmd, slot, valid, steps, repeat, delay u16, name 12]`: macro header (read from flash).
pub const MACRO_HEADER: u8 = 0x56;
/// `[cmd, 0 read | 1 stage, slot, start, count ≤ 14, (stage: step u32 × count)]`
/// → `[cmd, slot, start, count, step u32 × count]`.
pub const MACRO_STEPS: u8 = 0x57;
/// `[cmd, slot, 1 write the staged macro | 2 erase]` → `[cmd, OK/ERR]`.
pub const MACRO_COMMIT: u8 = 0x58;
/// `[cmd, 0 status | 1 start | 2 stop | 3 read, start]`
/// → `[cmd, recording, total, start, count ≤ 14, step u32 × count]`.
pub const MACRO_RECORD: u8 = 0x59;
/// `[cmd, 0 read | 1 write | 2 restart, flags]` → `[cmd, flags, on, usb layout]`.
pub const GAMEPAD: u8 = 0x5A;
/// `[cmd, slot | 0xFF stop]` → `[cmd, OK/ERR]`: plays a macro (to try it).
pub const MACRO_PLAY: u8 = 0x5B;
const MAX_MACRO_STEPS: usize = 14; // 5 + 14 * 4 = 61
/// `[cmd, 0 read | 1 stage, slot, (stage: nodes, enabled, name 12)]`
/// → `[cmd, slot, valid, nodes, enabled, name 12]`.
pub const ROUTINE_HEADER: u8 = 0x5C;
/// `[cmd, 0 read | 1 stage, slot, start, count ≤ 4, (stage: node 12 B × count)]`
/// → `[cmd, slot, start, count, node 12 B × count]`.
pub const ROUTINE_NODES: u8 = 0x5D;
/// `[cmd, slot, 1 write the staged routine | 2 erase]` → `[cmd, OK/ERR]`.
pub const ROUTINE_COMMIT: u8 = 0x5E;
/// `[cmd]` → `[cmd, running bitmap, disabled (safe mode), max routines, max nodes, var i32 × 8]`.
pub const ROUTINE_STATUS: u8 = 0x5F;
/// `[cmd, slot | 0xFF stop all]` → `[cmd, OK/ERR]`: runs a routine now (to try it).
pub const ROUTINE_RUN: u8 = 0x60;
const MAX_ROUTINE_NODES: usize = 4; // 4 + 4 * 12 = 52
/// `[cmd]` → `[cmd, flags, attempts left, enroll state, length, classes, iterations u32, confirming]`.
pub const SEC_STATUS: u8 = 0x61;
/// `[cmd, 1 start | 2 cancel]` → like SEC_STATUS: type a new passphrase on the keyboard (twice).
pub const SEC_ENROLL: u8 = 0x62;
/// `[cmd, salt (16)]` → `[cmd, OK/ERR]`: encrypt with the enrolled passphrase.
pub const SEC_ENABLE: u8 = 0x63;
/// `[cmd, 1 read | 2 disable | 3 wipe | 0 cancel]` → `[cmd, OK/ERR]`: ask for Enter on the keyboard.
pub const SEC_CONFIRM: u8 = 0x64;
/// `[cmd]` → `[cmd, OK]`: lock now (or try the passphrase again after giving up).
pub const SEC_LOCK: u8 = 0x65;
/// `[66, slot, start]` → `[66, slot, start, count, i32 × count]`: live values of the routine's
/// sensor nodes (0 for other nodes), refreshed while asked for.
pub const ROUTINE_PEEK: u8 = 0x66;
/// `[67, 0 read | 1 write, keycodes u16 × 3]` → `[67, position, keycodes u16 × 3]`: what each
/// position of the switch on the back does.
pub const SWITCH: u8 = 0x67;
/// `[68]` → `[68, modes, name × modes]`: every mode's name (12 bytes each).
pub const MODE_NAMES: u8 = 0x68;
/// `[69, 0 read | 1 write, slot, (write: top, bottom, keycode u16 × 4, actions × 4)]`
/// → `[69, OK/ERR, slot, top, bottom, keycode u16 × 4, actions × 4]`: dynamic keystroke `slot` of
/// the mode, used by the keys with keycode `0x2A00 + slot`.
pub const DKS: u8 = 0x69;
/// `[6A, 0 read | 1 write, slot, (write: tap u16, hold u16, term)]` → `[6A, OK/ERR, slot, tap u16,
/// hold u16, term]`: mod tap `slot` of the mode (keycode `0x2B00 + slot`); `term` in 10 ms.
pub const MOD_TAP: u8 = 0x6A;
/// `[6B, 0 read | 1 write, slot, (write: keycode u16)]` → `[6B, OK/ERR, slot, keycode u16]`: key of
/// toggle key `slot` of the mode (keycode `0x2C00 + slot`).
pub const TOGGLE_KEY: u8 = 0x6B;
/// `[6C, 0 read | 1 write, (write: mode × pairs)]` → `[6C, OK, pairs, mode × pairs]`: how each Snap
/// Tap pair picks its key (0 last pressed, 1 deeper, 2 neither, 3 first key, 4 second key).
pub const SOCD_MODES: u8 = 0x6C;
/// `[6D, 0 read | 1 write, start, count ≤ 29, (write: travel u16 × count)]` → `[6D, OK/ERR, start,
/// count, travel u16 × count]`: calibrated travel of each key (ADC counts), as measured by
/// `CALIBRATION`. `[6D, 2]` saves what was written.
pub const TRAVEL: u8 = 0x6D;
/// `[6E, 0 read | 1 write, (write: slider × 4: first, last, forward u16, back u16, spacing)]` →
/// `[6E, OK, sliders, slider × 4]`: the touch sliders (`slider.rs`), saved with the global
/// settings; an unused one has `first = last = 0xFF`. `spacing`: finger movement per step in 1/16
/// keys (4–64).
pub const SLIDERS_CMD: u8 = 0x6E;
/// `[6F, start, count ≤ 30, lights (0/1), full / 8]` → `[6F, start, count, field i16 × count]`:
/// magnetic field at each key relative to its rest (ADC counts; negative as when the key goes
/// down). For 1.5 s after each request the rest baselines stay put and, with `lights`, the LEDs
/// show the field (full colour at `full` counts).
pub const FIELD: u8 = 0x6F;
const MAX_FIELD: usize = 30;
const TRAVEL_CHUNK: usize = 29;
/// Plausible travel of a switch (the sensors read 12 bits; a key measures about 1400).
const TRAVEL_MIN: u16 = 400;
const TRAVEL_MAX: u16 = 4095;
const PEEK_CHUNK: usize = 15;
/// GET_INFO status flags.
pub const STATUS_SAFE_MODE: u8 = 1 << 0;
/// Macros and routines are encrypted.
pub const STATUS_ENCRYPTED: u8 = 1 << 1;
/// Macros and routines can't be used now (locked, or safe mode).
pub const STATUS_DATA_LOCKED: u8 = 1 << 2;

/// Per-second counters of the main loop.
#[derive(Clone, Copy, Default)]
pub struct Diag {
    pub loops: u32,
    pub frames: u16,
    /// Cycles spent in USB, sensors, matrix, effects, LEDs.
    pub cyc: [u32; 5],
    /// Firmware uptime in ms.
    pub ms: u32,
}
const MAX_CUSTOM: usize = 19; // 4 + 19 * 3 = 61

pub const OK: u8 = 0;
pub const ERR: u8 = 1;

const MAX_CODES: usize = 29; // 4 + 29 * 2 = 62
const MAX_DEPTHS: usize = 30; // 3 + 30 * 2 = 63
const MAX_SETTINGS: usize = 15; // 3 + 15 * 4 = 63

/// Follow-up work for the main loop after responding.
pub enum After {
    Nothing,
    Save,
    /// Reset the active mode to defaults, apply and save.
    Reset,
    Mode(u8),
    Options { brightness: u8 },
    CalibrationStart,
    CalibrationFinish,
    CalibrationClear,
    /// Measure every key's rest again, as at power-up.
    MeasureRest,
    /// Save the travel written with `TRAVEL`.
    TravelSave,
    /// Mute or unmute keyboard and consumer reports.
    Mute(bool),
    /// New colour calibration: applied live, saved with the global sector.
    ColorCal(ColorCal),
    /// Write (or erase) macro `slot` from the staging buffer.
    MacroCommit { slot: u8, erase: bool },
    /// Start / stop recording a macro.
    Record(bool),
    MacroPlay(Option<u8>),
    RoutineCommit { slot: u8, erase: bool },
    /// Run a routine now, or stop all (`None`).
    RoutineRun(Option<u8>),
    /// Lock the encrypted data (ask for the passphrase).
    Lock,
    /// New gamepad settings: applied, saved; USB changes need a restart.
    Gamepad(u8),
    Restart,
    /// New switch keys: saved with the global settings.
    SwitchKeys([u16; 3]),
    /// New touch sliders: saved with the global settings.
    Sliders([SliderConf; SLIDERS]),
    /// The field is being watched: hold the baselines (and show it on the LEDs, full colour at
    /// this many counts).
    Field { lights: Option<u16> },
    /// LIGHTING asked for Direct (true: the host drives the LEDs, nothing stored changes) or set an
    /// effect (false: the LEDs go back to the keyboard).
    Host(bool),
}

/// Live state reported by GET_INFO and GET_LAYER_STATE.
#[derive(Clone, Copy, Default)]
pub struct Status {
    pub safe_mode: bool,
    /// Bumped when a setting changes from the keyboard itself (so the host re-reads).
    pub config_rev: u8,
    pub gamepad_flags: u8,
    pub gamepad_on: bool,
    pub usb_layout: u8,
    pub playing: Option<u8>,
}

pub struct Ctx<'a> {
    pub cfg: &'a mut Config,
    pub matrix: &'a mut Matrix,
    pub kbd: &'a Keyboard,
    pub staging: &'a mut Staging,
    pub routines: &'a mut Routines,
    pub rstaging: &'a mut routines::Staging,
    pub security: &'a mut Security,
    pub status: Status,
    pub mode: u8,
    pub switch_position: u8,
    pub brightness: u8,
    pub color: ColorCal,
    pub light: &'a mut LightState,
    pub diag: Diag,
    pub leds: &'a crate::leds::Leds,
    pub mode_names: [[u8; NAME_LEN]; MODES],
    pub switch_keys: [u16; 3],
    pub sliders: [SliderConf; SLIDERS],
}

pub fn is_config_cmd(cmd: u8) -> bool {
    (0x40..=0x6F).contains(&cmd)
}

/// Macro steps and routine nodes can be read or changed: available, and when encrypted, the user
/// confirmed on the keyboard.
fn data_open(s: &Security) -> bool {
    store::available() && (!s.encrypted() || s.read_granted)
}

fn put_security(out: &mut [u8; 64], s: &Security) {
    out[1] = s.encrypted() as u8
        | (s.unlocked() as u8) << 1
        | (s.read_granted as u8) << 2
        | (s.prompting() as u8) << 3
        | (s.enrolling() as u8) << 4
        | (s.working() as u8) << 5
        | (s.locked_out as u8) << 6
        | (store::available() as u8) << 7;
    out[2] = s.attempts_left();
    out[3] = s.enroll as u8;
    out[4] = s.len() as u8;
    out[5] = s.classes();
    out[6..10].copy_from_slice(&s.iterations().to_le_bytes());
    out[10] = match s.confirming() {
        None => 0,
        Some(Purpose::Read) => 1,
        Some(Purpose::Disable) => 2,
        Some(Purpose::Wipe) => 3,
    };
}

fn put_steps(out: &mut [u8], at: usize, steps: impl Iterator<Item = u32>) {
    for (k, s) in steps.enumerate() {
        out[at + 4 * k..at + 4 * k + 4].copy_from_slice(&s.to_le_bytes());
    }
}

fn ver(s: &str) -> u8 {
    s.parse().unwrap_or(0)
}

pub fn handle(req: &[u8], c: Ctx) -> ([u8; 64], After) {
    let mut out = [0u8; 64];
    let cmd = req[0];
    out[0] = cmd;
    let arg = |i: usize| req.get(i).copied().unwrap_or(0);
    let mut after = After::Nothing;
    match cmd {
        GET_INFO => {
            out[1] = PROTOCOL_VERSION;
            out[2] = ver(env!("CARGO_PKG_VERSION_MAJOR"));
            out[3] = ver(env!("CARGO_PKG_VERSION_MINOR"));
            out[4] = ver(env!("CARGO_PKG_VERSION_PATCH"));
            out[5] = N as u8;
            out[6] = LAYERS as u8;
            out[7] = NUM_LEDS as u8;
            out[8] = MODES as u8;
            out[9] = SOCD_PAIRS as u8;
            out[10] = if c.status.safe_mode { STATUS_SAFE_MODE } else { 0 }
                | if c.security.encrypted() { STATUS_ENCRYPTED } else { 0 }
                | if store::available() { 0 } else { STATUS_DATA_LOCKED };
            out[11] = MACROS as u8;
            out[12] = MAX_STEPS as u8;
            out[13] = c.status.usb_layout;
            out[14] = DKS_SLOTS as u8;
            out[15] = DKS_BINDINGS as u8;
            out[16] = MOD_TAPS as u8;
            out[17] = TOGGLE_KEYS as u8;
            out[18] = PAIR_SECOND + 1;
            out[19] = 1; // TRAVEL
            out[20] = SLIDERS as u8;
            out[21] = 1; // MIDI keys
            out[22] = 1; // FIELD
            out[23] = 1; // CALIBRATION action 4 (measure the rest)
        }
        GET_KEYMAP => {
            let (layer, start) = (arg(1) as usize, arg(2) as usize);
            if layer >= LAYERS || start >= N {
                out[1] = ERR;
            } else {
                let count = (arg(3) as usize).min(MAX_CODES).min(N - start);
                out[1] = layer as u8;
                out[2] = start as u8;
                out[3] = count as u8;
                for k in 0..count {
                    let v = c.cfg.keymap[layer][start + k].to_le_bytes();
                    out[4 + 2 * k] = v[0];
                    out[5 + 2 * k] = v[1];
                }
            }
        }
        SET_KEYMAP => {
            let (layer, start) = (arg(1) as usize, arg(2) as usize);
            let count = (arg(3) as usize).min(MAX_CODES);
            if layer >= LAYERS || start + count > N {
                out[1] = ERR;
            } else {
                for k in 0..count {
                    c.cfg.keymap[layer][start + k] = u16::from_le_bytes([arg(4 + 2 * k), arg(5 + 2 * k)]);
                }
                out[1] = OK;
            }
        }
        GET_PRESSED => {
            for i in 0..N {
                if c.matrix.is_pressed(i) {
                    out[1 + i / 8] |= 1 << (i % 8);
                }
            }
        }
        GET_DEPTH => {
            let start = arg(1) as usize;
            let count = (arg(2) as usize).min(MAX_DEPTHS).min(N.saturating_sub(start));
            out[1] = start as u8;
            out[2] = count as u8;
            for k in 0..count {
                let d = c.matrix.depth_permille(start + k).to_le_bytes();
                out[3 + 2 * k] = d[0];
                out[4 + 2 * k] = d[1];
            }
        }
        GET_KEY_SETTINGS => {
            let start = arg(1) as usize;
            let count = (arg(2) as usize).min(MAX_SETTINGS).min(N.saturating_sub(start));
            out[1] = start as u8;
            out[2] = count as u8;
            for k in 0..count {
                let s = c.cfg.keys[start + k];
                out[3 + 4 * k..7 + 4 * k].copy_from_slice(&[s.actuation, s.flags, s.rt_press, s.rt_release]);
            }
        }
        SET_KEY_SETTINGS => {
            let start = arg(1) as usize;
            let count = (arg(2) as usize).min(MAX_SETTINGS);
            if start + count > N {
                out[1] = ERR;
            } else {
                for k in 0..count {
                    let o = 3 + 4 * k;
                    let s = KeySettings { actuation: arg(o), flags: arg(o + 1), rt_press: arg(o + 2), rt_release: arg(o + 3) }.sanitized();
                    c.cfg.keys[start + k] = s;
                    c.matrix.settings[start + k] = s;
                }
                out[1] = OK;
            }
        }
        SAVE => {
            out[1] = OK;
            after = After::Save;
        }
        RESET_DEFAULTS => {
            out[1] = OK;
            after = After::Reset;
        }
        GET_SOCD => {
            out[1] = SOCD_PAIRS as u8;
            for (k, &(a, b)) in c.cfg.socd.iter().enumerate() {
                out[2 + 2 * k] = a;
                out[3 + 2 * k] = b;
            }
        }
        SET_SOCD => {
            let n = (arg(1) as usize).min(SOCD_PAIRS);
            let mut pairs = [(0xFFu8, 0xFFu8); SOCD_PAIRS];
            for (k, p) in pairs.iter_mut().enumerate().take(n) {
                let (a, b) = (arg(2 + 2 * k), arg(3 + 2 * k));
                if (a as usize) < N && (b as usize) < N && a != b {
                    *p = (a, b);
                }
            }
            c.cfg.socd = pairs;
            out[1] = OK;
        }
        GET_MODE => {
            out[1] = c.mode;
            out[2] = c.cfg.game_mode as u8 | (!c.cfg.snap_tap as u8) << 1;
            out[3] = c.brightness;
            out[4..4 + NAME_LEN].copy_from_slice(&c.cfg.name);
        }
        SET_MODE => {
            let p = arg(1);
            if (p as usize) < MODES {
                out[1] = OK;
                after = After::Mode(p);
            } else {
                out[1] = ERR;
            }
        }
        SET_OPTIONS => {
            // [cmd, flags (bit 0 game mode, bit 1 Snap Tap off), brightness, name (12 bytes)]
            c.cfg.game_mode = arg(1) & 1 != 0;
            c.cfg.snap_tap = arg(1) & 2 == 0;
            if req.len() >= 3 + NAME_LEN && req[3] != 0 {
                c.cfg.name.copy_from_slice(&req[3..3 + NAME_LEN]);
            }
            out[1] = OK;
            after = After::Options { brightness: arg(2) };
        }
        CALIBRATION => {
            // [cmd, action: 0 status, 1 start, 2 finish, 3 reset to defaults, 4 measure the rest
            // again (as at power-up)] → [cmd, calibrating, progress × 11, measuring the rest, keys
            // whose drift the last measurement compensated]
            after = match arg(1) {
                1 => After::CalibrationStart,
                2 => After::CalibrationFinish,
                3 => After::CalibrationClear,
                4 => After::MeasureRest,
                _ => After::Nothing,
            };
            out[1] = c.matrix.is_calibrating() as u8;
            out[2..13].copy_from_slice(&c.matrix.calibration_progress());
            out[13] = (!c.matrix.baseline_ready() || arg(1) == 4) as u8;
            out[14] = c.matrix.shrunk;
        }
        GET_LAYER_STATE => {
            out[1] = c.kbd.default_layer;
            out[2] = c.kbd.layer_mask();
            out[3] = c.switch_position;
            out[4] = c.mode;
            out[5] = c.status.config_rev;
            out[6] = c.status.gamepad_on as u8
                | (c.status.playing.is_some() as u8) << 1
                | (c.kbd.rec.active as u8) << 2
                | (c.security.encrypted() as u8) << 3
                | (store::available() as u8) << 4
                | (c.security.read_granted as u8) << 5
                | (c.security.captures_keys() as u8) << 6;
            out[7] = c.status.playing.unwrap_or(0xFF);
        }
        MACRO_HEADER => {
            let slot = arg(2) as usize;
            if slot >= MACROS || (arg(1) == 1 && !data_open(c.security)) {
                out[1] = ERR;
            } else {
                if arg(1) == 1 {
                    let h = &mut c.staging.header;
                    h.steps = arg(3).min(MAX_STEPS as u8);
                    h.repeat = arg(4).min(macros::REPEAT_TOGGLE);
                    h.fixed_delay = u16::from_le_bytes([arg(5), arg(6)]);
                    for (k, ch) in h.name.iter_mut().enumerate() {
                        *ch = arg(7 + k);
                    }
                }
                let h = if arg(1) == 1 { Some(c.staging.header) } else { macros::header(slot) };
                out[1] = slot as u8;
                if let Some(h) = h {
                    out[2] = 1;
                    out[3] = h.steps;
                    out[4] = h.repeat;
                    out[5..7].copy_from_slice(&h.fixed_delay.to_le_bytes());
                    out[7..7 + macros::NAME_LEN].copy_from_slice(&h.name);
                }
            }
        }
        MACRO_STEPS => {
            let (slot, start) = (arg(2) as usize, arg(3) as usize);
            let count = (arg(4) as usize).min(MAX_MACRO_STEPS).min(MAX_STEPS.saturating_sub(start));
            if slot >= MACROS || start >= MAX_STEPS || !data_open(c.security) {
                out[1] = ERR;
            } else {
                if arg(1) == 1 {
                    for k in 0..count {
                        let o = 5 + 4 * k;
                        c.staging.steps[start + k] = u32::from_le_bytes([arg(o), arg(o + 1), arg(o + 2), arg(o + 3)]);
                    }
                }
                out[1] = slot as u8;
                out[2] = start as u8;
                out[3] = count as u8;
                if arg(1) == 1 {
                    put_steps(&mut out, 4, c.staging.steps[start..start + count].iter().copied());
                } else {
                    put_steps(&mut out, 4, (start..start + count).map(|i| macros::step_at(slot, i)));
                }
            }
        }
        MACRO_COMMIT => {
            let slot = arg(1);
            if (slot as usize) < MACROS && (arg(2) == 1 || arg(2) == 2) && data_open(c.security) {
                out[1] = OK;
                after = After::MacroCommit { slot, erase: arg(2) == 2 };
            } else {
                out[1] = ERR;
            }
        }
        MACRO_RECORD => {
            let rec = &c.kbd.rec;
            match arg(1) {
                1 => after = After::Record(true),
                2 => after = After::Record(false),
                _ => {}
            }
            let start = (arg(2) as usize).min(rec.count);
            let count = (rec.count - start).min(MAX_MACRO_STEPS);
            out[1] = (rec.active || arg(1) == 1) as u8;
            out[2] = if arg(1) == 1 { 0 } else { rec.count as u8 };
            out[3] = start as u8;
            if arg(1) == 3 {
                out[4] = count as u8;
                put_steps(&mut out, 5, rec.steps[start..start + count].iter().copied());
            }
        }
        GAMEPAD => {
            let mut flags = c.status.gamepad_flags;
            match arg(1) {
                1 => {
                    flags = arg(2) & 0x1F;
                    after = After::Gamepad(flags);
                }
                2 => after = After::Restart,
                _ => {}
            }
            out[1] = flags;
            out[2] = c.status.gamepad_on as u8;
            out[3] = c.status.usb_layout;
        }
        ROUTINE_HEADER => {
            let slot = arg(2) as usize;
            if slot >= ROUTINES || (arg(1) == 1 && !data_open(c.security)) {
                out[1] = ERR;
            } else {
                if arg(1) == 1 {
                    let h = &mut c.rstaging.header;
                    h.nodes = arg(3).min(routines::MAX_NODES as u8);
                    h.enabled = arg(4) != 0;
                    for (k, ch) in h.name.iter_mut().enumerate() {
                        *ch = arg(5 + k);
                    }
                }
                let h = if arg(1) == 1 { Some(c.rstaging.header) } else { routines::header(slot) };
                out[1] = slot as u8;
                if let Some(h) = h {
                    out[2] = 1;
                    out[3] = h.nodes;
                    out[4] = h.enabled as u8;
                    out[5..5 + routines::NAME_LEN].copy_from_slice(&h.name);
                }
            }
        }
        ROUTINE_NODES => {
            let (slot, start) = (arg(2) as usize, arg(3) as usize);
            let count = (arg(4) as usize).min(MAX_ROUTINE_NODES).min(routines::MAX_NODES.saturating_sub(start));
            if slot >= ROUTINES || start >= routines::MAX_NODES || !data_open(c.security) {
                out[1] = ERR;
            } else {
                out[1] = slot as u8;
                out[2] = start as u8;
                out[3] = count as u8;
                for k in 0..count {
                    let words = if arg(1) == 1 {
                        let o = 5 + 12 * k;
                        let w: [u32; 3] = core::array::from_fn(|j| u32::from_le_bytes([arg(o + 4 * j), arg(o + 4 * j + 1), arg(o + 4 * j + 2), arg(o + 4 * j + 3)]));
                        c.rstaging.nodes[start + k] = w;
                        w
                    } else {
                        routines::node_words(slot, start + k)
                    };
                    for (j, w) in words.iter().enumerate() {
                        out[4 + 12 * k + 4 * j..8 + 12 * k + 4 * j].copy_from_slice(&w.to_le_bytes());
                    }
                }
            }
        }
        ROUTINE_COMMIT => {
            let slot = arg(1);
            if (slot as usize) < ROUTINES && (arg(2) == 1 || arg(2) == 2) && data_open(c.security) {
                out[1] = OK;
                after = After::RoutineCommit { slot, erase: arg(2) == 2 };
            } else {
                out[1] = ERR;
            }
        }
        ROUTINE_STATUS => {
            out[1] = c.routines.running_mask();
            out[2] = c.routines.disabled as u8;
            out[3] = ROUTINES as u8;
            out[4] = routines::MAX_NODES as u8;
            for (k, v) in c.routines.vars.iter().enumerate() {
                out[5 + 4 * k..9 + 4 * k].copy_from_slice(&v.to_le_bytes());
            }
        }
        ROUTINE_RUN => {
            let slot = arg(1);
            out[1] = OK;
            after = After::RoutineRun(if (slot as usize) < ROUTINES { Some(slot) } else { None });
        }
        ROUTINE_PEEK => {
            let (slot, start) = (arg(1), arg(2) as usize);
            out[1] = slot;
            out[2] = start as u8;
            if (slot as usize) < ROUTINES && start < routines::MAX_NODES && data_open(c.security) {
                c.routines.peek(slot);
                let count = PEEK_CHUNK.min(routines::MAX_NODES - start);
                out[3] = count as u8;
                for k in 0..count {
                    out[4 + 4 * k..8 + 4 * k].copy_from_slice(&c.routines.peeked[start + k].to_le_bytes());
                }
            }
        }
        SWITCH => {
            let mut keys = c.switch_keys;
            if arg(1) == 1 {
                for (k, key) in keys.iter_mut().enumerate() {
                    *key = u16::from_le_bytes([arg(2 + 2 * k), arg(3 + 2 * k)]);
                }
                after = After::SwitchKeys(keys);
            }
            out[1] = c.switch_position;
            for (k, key) in keys.iter().enumerate() {
                out[2 + 2 * k..4 + 2 * k].copy_from_slice(&key.to_le_bytes());
            }
        }
        FIELD => {
            let start = (arg(1) as usize).min(N);
            let count = (arg(2) as usize).min(MAX_FIELD).min(N - start);
            out[1] = start as u8;
            out[2] = count as u8;
            for k in 0..count {
                out[3 + 2 * k..5 + 2 * k].copy_from_slice(&c.matrix.field(start + k).to_le_bytes());
            }
            after = After::Field { lights: (arg(3) != 0).then(|| (arg(4) as u16 * 8).max(8)) };
        }
        SLIDERS_CMD => {
            let mut sliders = c.sliders;
            if arg(1) == 1 {
                for (k, s) in sliders.iter_mut().enumerate() {
                    let b: [u8; SLIDER_LEN] = core::array::from_fn(|j| arg(2 + SLIDER_LEN * k + j));
                    *s = SliderConf::from_bytes(&b);
                }
                after = After::Sliders(sliders);
            }
            out[1] = OK;
            out[2] = SLIDERS as u8;
            for (k, s) in sliders.iter().enumerate() {
                out[3 + SLIDER_LEN * k..3 + SLIDER_LEN * (k + 1)].copy_from_slice(&s.to_bytes());
            }
        }
        MODE_NAMES => {
            out[1] = MODES as u8;
            for (k, name) in c.mode_names.iter().enumerate() {
                out[2 + NAME_LEN * k..2 + NAME_LEN * (k + 1)].copy_from_slice(name);
            }
        }
        DKS => {
            let slot = arg(2) as usize;
            if slot >= DKS_SLOTS {
                out[1] = ERR;
            } else {
                if arg(1) == 1 {
                    let bytes: [u8; DKS_LEN] = core::array::from_fn(|i| arg(3 + i));
                    c.cfg.dks[slot] = Dks::from_bytes(&bytes);
                }
                out[2] = slot as u8;
                out[3..3 + DKS_LEN].copy_from_slice(&c.cfg.dks[slot].to_bytes());
            }
        }
        MOD_TAP => {
            let slot = arg(2) as usize;
            if slot >= MOD_TAPS {
                out[1] = ERR;
            } else {
                if arg(1) == 1 {
                    let bytes: [u8; MOD_TAP_LEN] = core::array::from_fn(|i| arg(3 + i));
                    c.cfg.mod_taps[slot] = ModTap::from_bytes(&bytes);
                }
                out[2] = slot as u8;
                out[3..3 + MOD_TAP_LEN].copy_from_slice(&c.cfg.mod_taps[slot].to_bytes());
            }
        }
        TOGGLE_KEY => {
            let slot = arg(2) as usize;
            if slot >= TOGGLE_KEYS {
                out[1] = ERR;
            } else {
                if arg(1) == 1 {
                    c.cfg.toggle_keys[slot] = crate::keycodes::bindable(u16::from_le_bytes([arg(3), arg(4)]));
                }
                out[2] = slot as u8;
                out[3..5].copy_from_slice(&c.cfg.toggle_keys[slot].to_le_bytes());
            }
        }
        SOCD_MODES => {
            if arg(1) == 1 {
                for (k, m) in c.cfg.socd_modes.iter_mut().enumerate() {
                    *m = arg(2 + k).min(PAIR_SECOND);
                }
            }
            out[2] = SOCD_PAIRS as u8;
            out[3..3 + SOCD_PAIRS].copy_from_slice(&c.cfg.socd_modes);
        }
        TRAVEL => {
            let (start, count) = (arg(2) as usize, (arg(3) as usize).min(TRAVEL_CHUNK));
            if arg(1) == 2 {
                after = After::TravelSave;
            } else if start + count > N {
                out[1] = ERR;
            } else {
                out[2] = start as u8;
                out[3] = count as u8;
                for k in 0..count {
                    let t = &mut c.matrix.travel[start + k];
                    if arg(1) == 1 {
                        *t = u16::from_le_bytes([arg(4 + 2 * k), arg(5 + 2 * k)]).clamp(TRAVEL_MIN, TRAVEL_MAX);
                    }
                    out[4 + 2 * k..6 + 2 * k].copy_from_slice(&t.to_le_bytes());
                }
            }
        }
        SEC_STATUS => put_security(&mut out, c.security),
        SEC_ENROLL => {
            match arg(1) {
                1 => {
                    c.security.start_enroll();
                }
                2 => c.security.cancel(),
                _ => {}
            }
            put_security(&mut out, c.security);
        }
        SEC_ENABLE => {
            let salt: [u8; 16] = core::array::from_fn(|i| arg(1 + i));
            out[1] = if c.security.enable(salt) { OK } else { ERR };
        }
        SEC_CONFIRM => {
            let purpose = match arg(1) {
                1 => Some(Purpose::Read),
                2 => Some(Purpose::Disable),
                3 => Some(Purpose::Wipe),
                _ => None,
            };
            out[1] = match purpose {
                Some(p) => {
                    if c.security.request(p, c.diag.ms) {
                        OK
                    } else {
                        ERR
                    }
                }
                None => {
                    c.security.cancel();
                    OK
                }
            };
        }
        SEC_LOCK => {
            out[1] = OK;
            after = After::Lock;
        }
        MACRO_PLAY => {
            let slot = arg(1);
            if slot == 0xFF {
                out[1] = OK;
                after = After::MacroPlay(None);
            } else if (slot as usize) < MACROS {
                out[1] = OK;
                after = After::MacroPlay(Some(slot));
            } else {
                out[1] = ERR;
            }
        }
        LIGHTING => {
            let mut host = c.leds.host();
            if arg(1) == 1 {
                if arg(2) == crate::light::KEY_DIRECT {
                    // The host takes the LEDs; the mode's lighting stays as it is.
                    host = true;
                } else {
                    c.light.key = KeyLight { mode: arg(2), hue: arg(3), sat: arg(4), val: arg(5), speed: arg(6), dir: arg(7) };
                    c.light.side = SideLight { mode: arg(8), hue: arg(9), sat: arg(10), val: arg(13), speed: arg(11), rainbow: arg(12) != 0 };
                    *c.light = c.light.sanitized();
                    host = false;
                }
                after = After::Host(host);
            }
            let (k, s) = (c.light.key, c.light.side);
            out[1..13].copy_from_slice(&[k.mode, k.hue, k.sat, k.val, k.speed, k.dir, s.mode, s.hue, s.sat, s.speed, s.rainbow as u8, s.val]);
            out[13] = host as u8;
        }
        CUSTOM_COLORS => {
            let start = arg(2) as usize;
            let count = (arg(3) as usize).min(MAX_CUSTOM).min(N.saturating_sub(start));
            if arg(1) == 1 {
                for k in 0..count {
                    let o = 4 + 3 * k;
                    c.light.custom[start + k] = [arg(o), arg(o + 1), arg(o + 2)];
                }
            }
            out[1] = start as u8;
            out[2] = count as u8;
            for k in 0..count {
                out[3 + 3 * k..6 + 3 * k].copy_from_slice(&c.light.custom[start + k]);
            }
        }
        LED_FRAME => {
            let start = arg(1) as usize;
            let count = (arg(2) as usize).min(MAX_LED_FRAME).min(NUM_LEDS.saturating_sub(start));
            out[1] = start as u8;
            out[2] = count as u8;
            out[3] = c.leds.shown(0).1;
            for k in 0..count {
                out[4 + 3 * k..7 + 3 * k].copy_from_slice(&c.leds.shown(start + k).0);
            }
        }
        DIAG => {
            out[1..5].copy_from_slice(&c.diag.loops.to_le_bytes());
            out[5..7].copy_from_slice(&c.diag.frames.to_le_bytes());
            out[17..21].copy_from_slice(&c.diag.ms.to_le_bytes());
            out[21..25].copy_from_slice(&crate::stack::min_free().to_le_bytes());
            for (k, &cyc) in c.diag.cyc.iter().enumerate() {
                // Mean µs per loop in hundredths (216 cycles = 1 µs).
                let us100 = (cyc as u64 * 100 / 216 / c.diag.loops.max(1) as u64) as u16;
                out[7 + 2 * k..9 + 2 * k].copy_from_slice(&us100.to_le_bytes());
            }
        }
        COLOR_CAL => {
            let mut cal = c.color;
            if arg(1) == 1 {
                let side = [arg(6), arg(7), arg(8)];
                let side_gain = if side == [0; 3] { cal.side_gain } else { side };
                cal = ColorCal { gain: [arg(2), arg(3), arg(4)], side_gain, precise: arg(5) != 0 };
                after = After::ColorCal(cal);
            }
            out[1..5].copy_from_slice(&[cal.gain[0], cal.gain[1], cal.gain[2], cal.precise as u8]);
            out[5..8].copy_from_slice(&cal.side_gain);
        }
        SET_HID_MUTE => {
            out[1] = OK;
            after = After::Mute(arg(1) != 0);
        }
        _ => out[1] = ERR,
    }
    (out, after)
}
