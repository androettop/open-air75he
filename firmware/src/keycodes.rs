//! 16-bit keycodes shared with the web configurator; see docs/CONFIG_PROTOCOL.md.
//!
//! | Range              | Meaning                                                  |
//! |--------------------|----------------------------------------------------------|
//! | `0x0000`           | none                                                     |
//! | `0x0001`           | transparent (falls through to the next active layer)     |
//! | `0x0004..0x00E7`   | HID key (Keyboard/Keypad page)                           |
//! | `0x1000..0x1FFF`   | media: `0x1000 | usage` (Consumer page)                  |
//! | `0x2000 + n`       | `MO(n)`: layer n while held                              |
//! | `0x2010 + n`       | `TG(n)`: toggle layer n                                  |
//! | `0x2020 + n`       | `TO(n)`: only layer n (plus the default layer)           |
//! | `0x2030 + n`       | `DF(n)`: set the default layer                           |
//! | `0x21xx`           | lighting (0x2108: accurate colours / brighter)           |
//! | `0x2200`           | enter bootloader                                         |
//! | `0x2300 + n`       | mode M(n+1); `0x2303` next mode |
//! | `0x2400`           | toggle game mode (GUI keys disabled); `0x2401` Snap Tap  |
//! | `0x2500 + n`       | performance: Rapid Trigger, actuation, sensitivity       |
//! | `0x2600 + n`       | gamepad button n; `0x2610..0x2619` sticks and triggers   |
//! | `0x2620`           | gamepad on / off                                         |
//! | `0x2700 + n`       | mouse: buttons, movement, wheel, speed                   |
//! | `0x2800 + n`       | macro n                                                  |
//! | `0x2900`           | lock the encrypted macros and routines                   |
//! | `0x2A00 + n`       | dynamic keystroke n (`config::Dks`)                      |
//! | `0x2B00 + n`       | mod tap n (`config::ModTap`): one key tapped, another held |
//! | `0x2C00 + n`       | toggle key n: a tap leaves its key held until the next   |
//! | `0x3000 + n<<8 + k`| `LT(n, k)`: tap = HID key k, hold = layer n              |

pub const NO: u16 = 0x0000;
pub const TRNS: u16 = 0x0001;

pub const fn mo(n: u8) -> u16 {
    0x2000 | (n as u16 & 0x0F)
}

/// Layer of the Fn key in the default keymap.
pub const FN_LAYER: u8 = 1;

pub const CONSUMER_BASE: u16 = 0x1000;
pub const fn consumer(usage: u16) -> u16 {
    CONSUMER_BASE | (usage & 0x0FFF)
}

pub const RGB_TOGGLE: u16 = 0x2100;
pub const RGB_BRIGHTER: u16 = 0x2101;
pub const RGB_DIMMER: u16 = 0x2102;
pub const RGB_HUE_UP: u16 = 0x2103;
pub const RGB_HUE_DOWN: u16 = 0x2104;
pub const RGB_NEXT_EFFECT: u16 = 0x2105;
pub const RGB_SPEED_UP: u16 = 0x2106;
pub const RGB_SPEED_DOWN: u16 = 0x2107;
/// Colour mode: accurate / brighter.
pub const RGB_COLOR_MODE: u16 = 0x2108;
/// Next side bar effect.
pub const RGB_NEXT_SIDE: u16 = 0x2109;
pub const RGB_SAT_UP: u16 = 0x210A;
pub const RGB_SAT_DOWN: u16 = 0x210B;
pub const RGB_PREV_EFFECT: u16 = 0x210C;
/// Reverse the direction of directional effects.
pub const RGB_DIRECTION: u16 = 0x210D;
/// Multicolour on / off for the key effect.
pub const RGB_MULTICOLOR: u16 = 0x210E;
/// `RGB_PRESET + n` (n = 0..9): solid colours from `leds::PRESETS`.
pub const RGB_PRESET: u16 = 0x2110;
/// `RGB_KEY_EFFECT + mode`: select a key effect (`light::KEY_*`, 0..=22).
pub const RGB_KEY_EFFECT: u16 = 0x2120;
/// `RGB_SIDE_EFFECT + mode`: select a side bar effect (`light::SIDE_*`, 0..=4).
pub const RGB_SIDE_EFFECT: u16 = 0x2140;
pub const RGB_SIDE_BRIGHTER: u16 = 0x2160;
pub const RGB_SIDE_DIMMER: u16 = 0x2161;
pub const RGB_SIDE_HUE_UP: u16 = 0x2162;
pub const RGB_SIDE_HUE_DOWN: u16 = 0x2163;
pub const RGB_SIDE_SPEED_UP: u16 = 0x2164;
pub const RGB_SIDE_SPEED_DOWN: u16 = 0x2165;
pub const RGB_SIDE_MULTICOLOR: u16 = 0x2166;
pub const RGB_PREV_SIDE: u16 = 0x2167;

pub const BOOTLOADER: u16 = 0x2200;
pub const MODE: u16 = 0x2300;
pub const NEXT_MODE: u16 = 0x2303;
pub const GAME_MODE: u16 = 0x2400;
pub const SNAP_TAP: u16 = 0x2401;

// Performance, applied to every key of the mode.
pub const PERF_RT: u16 = 0x2500;
pub const PERF_RT_CONTINUOUS: u16 = 0x2501;
pub const PERF_ACTUATION_UP: u16 = 0x2502;
pub const PERF_ACTUATION_DOWN: u16 = 0x2503;
pub const PERF_RT_FINER: u16 = 0x2504;
pub const PERF_RT_COARSER: u16 = 0x2505;

/// `GAMEPAD + n`: button n (XInput bit order: D-pad up, down, left, right, Start, Back, LS, RS,
/// LB, RB, Guide, -, A, B, X, Y). `0x2610..=0x2619`: left stick ←→↑↓, right stick ←→↑↓, LT, RT.
pub const GAMEPAD: u16 = 0x2600;
pub const GAMEPAD_LAST: u16 = 0x2619;
pub const GAMEPAD_TOGGLE: u16 = 0x2620;

/// `MOUSE + n`: buttons 1–5 (0..=4), move ↑↓←→ (0x10..=0x13), wheel ↑↓←→ (0x14..=0x17),
/// slow (0x18), fast (0x19).
pub const MOUSE: u16 = 0x2700;
pub const MOUSE_LAST: u16 = 0x2719;

/// `MACRO + n`: play macro n.
pub const MACRO: u16 = 0x2800;
/// Lock the encrypted macros and routines (ask for the passphrase again).
pub const LOCK: u16 = 0x2900;
/// `DKS + n`: the key follows dynamic keystroke n of the mode.
pub const DKS: u16 = 0x2A00;
/// `MOD_TAP + n`: mod tap n of the mode.
pub const MOD_TAP: u16 = 0x2B00;
/// `TOGGLE_KEY + n`: toggle key n of the mode.
pub const TOGGLE_KEY: u16 = 0x2C00;
/// `MIDI + note`: plays MIDI note 0..=127 (60 = middle C) with the velocity of the press.
pub const MIDI: u16 = 0x2D00;
/// Shift the MIDI notes an octave down / up.
pub const MIDI_OCTAVE_DOWN: u16 = 0x2D80;
pub const MIDI_OCTAVE_UP: u16 = 0x2D81;
/// Sustain pedal (MIDI CC 64) while held.
pub const MIDI_SUSTAIN: u16 = 0x2D82;

// Consumer page usages
pub const C_NEXT: u16 = 0x00B5;
pub const C_PREV: u16 = 0x00B6;
pub const C_PLAY_PAUSE: u16 = 0x00CD;
pub const C_MUTE: u16 = 0x00E2;
pub const C_VOL_UP: u16 = 0x00E9;
pub const C_VOL_DOWN: u16 = 0x00EA;
pub const C_SCREEN_UP: u16 = 0x006F;
pub const C_SCREEN_DOWN: u16 = 0x0070;
/// AC Desktop Show All Windows: Mission Control on macOS.
pub const C_MISSION_CONTROL: u16 = 0x029F;
/// AC Desktop Show All Applications: Launchpad on macOS.
pub const C_LAUNCHPAD: u16 = 0x02A2;

pub enum Kind {
    None,
    Transparent,
    Hid(u8),
    Consumer(u16),
    Momentary(u8),
    Toggle(u8),
    To(u8),
    Default(u8),
    LayerTap(u8, u8),
    Rgb(u16),
    Bootloader,
    Mode(u8),
    /// A setting changed from the keyboard (game mode, Snap Tap, performance, next mode, gamepad).
    Action(u16),
    /// Gamepad input `code - GAMEPAD` (0..=0x19).
    Gamepad(u8),
    /// Mouse input `code - MOUSE`.
    Mouse(u8),
    Macro(u8),
    /// Dynamic keystroke `code - DKS`.
    Dks(u8),
    /// Mod tap `code - MOD_TAP`.
    ModTap(u8),
    /// Toggle key `code - TOGGLE_KEY`.
    ToggleKey(u8),
    /// MIDI `code - MIDI`: a note (< 0x80) or a control key (`midi.rs`).
    Midi(u8),
}

/// A key sent by another one (a dynamic keystroke binding, a mod tap, a toggle key) can be
/// anything but one of those, a gamepad input (they follow the key's depth) or a fall-through.
pub fn bindable(code: u16) -> u16 {
    match classify(code) {
        Kind::Dks(_) | Kind::ModTap(_) | Kind::ToggleKey(_) | Kind::Gamepad(_) | Kind::Transparent => NO,
        _ => code,
    }
}

pub fn classify(code: u16) -> Kind {
    match code {
        NO => Kind::None,
        TRNS => Kind::Transparent,
        0x0004..=0x00E7 => Kind::Hid(code as u8),
        0x1000..=0x1FFF => Kind::Consumer(code & 0x0FFF),
        0x2000..=0x2007 => Kind::Momentary((code & 0x0F) as u8),
        0x2010..=0x2017 => Kind::Toggle((code & 0x0F) as u8),
        0x2020..=0x2027 => Kind::To((code & 0x0F) as u8),
        0x2030..=0x2037 => Kind::Default((code & 0x0F) as u8),
        0x2100..=0x21FF => Kind::Rgb(code),
        BOOTLOADER => Kind::Bootloader,
        c if (MODE..MODE + 3).contains(&c) => Kind::Mode((code & 0x03) as u8),
        NEXT_MODE | GAME_MODE | SNAP_TAP | GAMEPAD_TOGGLE | LOCK => Kind::Action(code),
        PERF_RT..=PERF_RT_COARSER => Kind::Action(code),
        GAMEPAD..=GAMEPAD_LAST if code != GAMEPAD + 11 => Kind::Gamepad((code - GAMEPAD) as u8),
        c if (MOUSE..=MOUSE + 4).contains(&c) || (MOUSE + 0x10..=MOUSE_LAST).contains(&c) => Kind::Mouse((code - MOUSE) as u8),
        c if (MACRO..MACRO + crate::macros::MACROS as u16).contains(&c) => Kind::Macro((code - MACRO) as u8),
        c if (DKS..DKS + crate::config::DKS_SLOTS as u16).contains(&c) => Kind::Dks((code - DKS) as u8),
        c if (MOD_TAP..MOD_TAP + crate::config::MOD_TAPS as u16).contains(&c) => Kind::ModTap((code - MOD_TAP) as u8),
        c if (TOGGLE_KEY..TOGGLE_KEY + crate::config::TOGGLE_KEYS as u16).contains(&c) => Kind::ToggleKey((code - TOGGLE_KEY) as u8),
        MIDI..=MIDI_SUSTAIN => Kind::Midi((code - MIDI) as u8),
        0x3000..=0x37FF if (code & 0xFF) >= 0x04 && (code & 0xFF) <= 0xE7 => {
            Kind::LayerTap(((code >> 8) & 0x07) as u8, code as u8)
        }
        _ => Kind::None,
    }
}
