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
//! | `0x2300 + n`       | mode M(n+1) (until the switch moves)                     |
//! | `0x2400`           | toggle game mode (GUI keys disabled)                     |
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
/// `RGB_PRESET + n` (n = 0..9): solid colours from `leds::PRESETS`.
pub const RGB_PRESET: u16 = 0x2110;

pub const BOOTLOADER: u16 = 0x2200;
pub const MODE: u16 = 0x2300;
pub const GAME_MODE: u16 = 0x2400;

// Consumer page usages
pub const C_NEXT: u16 = 0x00B5;
pub const C_PREV: u16 = 0x00B6;
pub const C_PLAY_PAUSE: u16 = 0x00CD;
pub const C_MUTE: u16 = 0x00E2;
pub const C_VOL_UP: u16 = 0x00E9;
pub const C_VOL_DOWN: u16 = 0x00EA;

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
    GameMode,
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
        GAME_MODE => Kind::GameMode,
        0x3000..=0x37FF if (code & 0xFF) >= 0x04 && (code & 0xFF) <= 0xE7 => {
            Kind::LayerTap(((code >> 8) & 0x07) as u8, code as u8)
        }
        _ => Kind::None,
    }
}
