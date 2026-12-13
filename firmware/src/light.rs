//! Lighting state: key effect, side bar effect and per-key custom colours. Effect numbers are
//! part of the config protocol. `KEY_DIRECT` is never part of the state: on the wire it means the
//! host (OpenRGB, SignalRGB) drives every LED, which `Leds::host` tracks outside the modes.

use crate::matrix::N;

// Key effects.
pub const KEY_CUSTOM: u8 = 0;
pub const KEY_SPECTRUM: u8 = 1;
pub const KEY_GRADIENT: u8 = 2; // "Staircase"
pub const KEY_STATIC: u8 = 3;
pub const KEY_BREATHE: u8 = 4;
pub const KEY_FLOWER: u8 = 5; // "Hundred Flowers"
pub const KEY_WAVE: u8 = 6;
pub const KEY_WAVE_UPR: u8 = 7; // "Up and down wave"
pub const KEY_FOUNTAIN: u8 = 8;
pub const KEY_GLISTEN: u8 = 9; // "Galaxy"
pub const KEY_VORTEX: u8 = 10; // "Rotation"
pub const KEY_TIDE: u8 = 11;
pub const KEY_SWING: u8 = 12; // "Sea wave"
pub const KEY_RIPPLE: u8 = 13;
pub const KEY_RIPPLE_ON: u8 = 14; // "Constant ripple"
pub const KEY_SINGLE: u8 = 15; // "Single point"
pub const KEY_CELL: u8 = 16; // "Grid"
pub const KEY_KNOCK: u8 = 17; // "Piano"
pub const KEY_ACROSS: u8 = 18; // "Flowing light"
pub const KEY_RAIN: u8 = 19; // "Falling rain"
pub const KEY_STARRY: u8 = 20; // "Starry sky"
pub const KEY_FIREWORK: u8 = 21; // "Fireworks"
pub const KEY_WAVE_BAR: u8 = 22; // "Wave band"
/// On the wire only: the host (OpenRGB, SignalRGB) supplies the colours. Not stored in a mode.
pub const KEY_DIRECT: u8 = 0xFF;

pub const KEY_MODES: [u8; 23] = [
    KEY_SPECTRUM,
    KEY_GRADIENT,
    KEY_STATIC,
    KEY_BREATHE,
    KEY_FLOWER,
    KEY_CUSTOM,
    KEY_WAVE,
    KEY_WAVE_UPR,
    KEY_FOUNTAIN,
    KEY_GLISTEN,
    KEY_VORTEX,
    KEY_TIDE,
    KEY_SWING,
    KEY_RIPPLE,
    KEY_RIPPLE_ON,
    KEY_SINGLE,
    KEY_CELL,
    KEY_KNOCK,
    KEY_ACROSS,
    KEY_RAIN,
    KEY_STARRY,
    KEY_FIREWORK,
    KEY_WAVE_BAR,
];

/// "Next effect" order (Fn + F3).
const KEY_CYCLE: [u8; 19] = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 22, 1, 2, 4, 5];

// Side bar effects.
pub const SIDE_ACROSS: u8 = 0; // "Flowing light"
pub const SIDE_RAINBOW: u8 = 1; // "Neon"
pub const SIDE_STATIC: u8 = 2;
pub const SIDE_BREATHE: u8 = 3;
pub const SIDE_OFF: u8 = 4;
pub const SIDE_MODES: [u8; 5] = [SIDE_ACROSS, SIDE_RAINBOW, SIDE_STATIC, SIDE_BREATHE, SIDE_OFF];

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct KeyLight {
    pub mode: u8,
    pub hue: u8,
    pub sat: u8,
    /// Effect brightness (used by OpenRGB); global brightness is separate.
    pub val: u8,
    pub speed: u8,
    /// Bit 0: direction, bit 1: multicolour.
    pub dir: u8,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct SideLight {
    pub mode: u8,
    pub hue: u8,
    pub sat: u8,
    /// Brightness of the bars' colour (0 = off).
    pub val: u8,
    pub speed: u8,
    /// Multicolour instead of the chosen colour.
    pub rainbow: bool,
}

#[derive(Clone, Copy)]
pub struct LightState {
    pub key: KeyLight,
    pub side: SideLight,
    /// Per-key colours for `KEY_CUSTOM`.
    pub custom: [[u8; 3]; N],
}

impl LightState {
    pub const DEFAULT: Self = Self {
        key: KeyLight { mode: KEY_STATIC, hue: 0, sat: 0, val: 255, speed: 128, dir: 0 },
        side: SideLight { mode: SIDE_STATIC, hue: 0, sat: 0, val: 255, speed: 128, rainbow: false },
        custom: [[255, 255, 255]; N],
    };

    /// Clamps out-of-range values (old stored modes, malformed packets). Direct, which older
    /// firmware could save, becomes Static.
    pub fn sanitized(mut self) -> Self {
        if !KEY_MODES.contains(&self.key.mode) {
            self.key.mode = KEY_STATIC;
        }
        if !SIDE_MODES.contains(&self.side.mode) {
            self.side.mode = SIDE_STATIC;
        }
        self.key.dir &= 3;
        self
    }
}

pub fn next_key_mode(mode: u8) -> u8 {
    let i = KEY_CYCLE.iter().position(|&m| m == mode).map_or(0, |i| i + 1);
    KEY_CYCLE[i % KEY_CYCLE.len()]
}

pub fn next_side_mode(mode: u8) -> u8 {
    let i = SIDE_MODES.iter().position(|&m| m == mode).map_or(0, |i| i + 1);
    SIDE_MODES[i % SIDE_MODES.len()]
}

pub fn prev_key_mode(mode: u8) -> u8 {
    let i = KEY_CYCLE.iter().position(|&m| m == mode).unwrap_or(0);
    KEY_CYCLE[(i + KEY_CYCLE.len() - 1) % KEY_CYCLE.len()]
}

pub fn prev_side_mode(mode: u8) -> u8 {
    let i = SIDE_MODES.iter().position(|&m| m == mode).unwrap_or(0);
    SIDE_MODES[(i + SIDE_MODES.len() - 1) % SIDE_MODES.len()]
}
