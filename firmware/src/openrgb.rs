//! QMK OpenRGB protocol (revision D) on the raw HID interface (usage page 0xFF60, 64-byte reports).
//! In OpenRGB, add it under Settings → Manually Added Devices → QMK (OpenRGB Protocol)
//! (VID 19F5, PID 6120); see docs/OPENRGB.md.
//!
//! Direct mode is `Leds::host`, outside the modes: it is never saved (SET_MODE's save flag is ignored
//! for it) and switching modes keeps it. Any other mode gives the LEDs back to the keyboard.

use crate::leds::{Leds, NUM_LEDS};
use crate::light::{self, KeyLight, LightState};

const GET_PROTOCOL_VERSION: u8 = 1;
const GET_QMK_VERSION: u8 = 2;
const GET_DEVICE_INFO: u8 = 3;
const GET_MODE_INFO: u8 = 4;
const GET_LED_INFO: u8 = 5;
const GET_ENABLED_MODES: u8 = 6;
const SET_MODE: u8 = 7;
const DIRECT_SET_SINGLE_LED: u8 = 8;
const DIRECT_SET_LEDS: u8 = 9;

const PROTOCOL_VERSION: u8 = 0x0D;
const SUCCESS: u8 = 50;
const FAILURE: u8 = 25;

/// Key effects exposed to OpenRGB, each under the closest QMK mode code (sorted by that code, which
/// is how OpenRGB numbers them). `KEY_CUSTOM` is not listed; OpenRGB uses "Direct" instead.
const QMK_MODES: [(u8, u8); 22] = [
    (2, light::KEY_STATIC),       // Static
    (5, light::KEY_GRADIENT),     // Gradient Left Right ← Staircase
    (6, light::KEY_BREATHE),      // Breathing
    (13, light::KEY_SPECTRUM),    // Cycle All ← Spectrum
    (14, light::KEY_WAVE),        // Cycle Left Right ← Wave
    (15, light::KEY_WAVE_UPR),    // Cycle Up Down ← Up and down wave
    (16, light::KEY_FOUNTAIN),    // Cycle Out In ← Fountain
    (18, light::KEY_ACROSS),      // Rainbow Moving Chevron ← Flowing light
    (19, light::KEY_VORTEX),      // Cycle Pinwheel ← Rotation
    (22, light::KEY_STARRY),      // Rainbow Beacon ← Starry
    (24, light::KEY_GLISTEN),     // Raindrops ← Galaxy
    (25, light::KEY_FLOWER),      // Jellybean Raindrops ← Hundred flowers
    (26, light::KEY_TIDE),        // Hue Breathing ← Tide
    (27, light::KEY_SWING),       // Hue Pendulum ← Sea wave
    (28, light::KEY_WAVE_BAR),    // Hue Wave ← Wave band
    (30, light::KEY_RAIN),        // Digital Rain ← Falling rain
    (31, light::KEY_SINGLE),      // Solid Reactive Simple ← Single point
    (33, light::KEY_KNOCK),       // Solid Reactive Wide ← Piano
    (35, light::KEY_CELL),        // Solid Reactive Cross ← Grid
    (39, light::KEY_RIPPLE),      // Rainbow Reactive Splash ← Ripple
    (40, light::KEY_RIPPLE_ON),   // Rainbow Reactive Multisplash ← Constant ripple
    (42, light::KEY_FIREWORK),    // Solid Multisplash ← Firework
];
const QMK_DIRECT: u8 = 1;

/// Mode number for SET_MODE / GET_MODE_INFO: OpenRGB numbers enabled modes from 1 in QMK enum
/// order, with Direct last.
fn to_protocol(mode: u8) -> u8 {
    QMK_MODES.iter().position(|&(_, m)| m == mode).map_or(QMK_MODES.len() as u8 + 1, |i| i as u8 + 1)
}

fn from_protocol(index: u8) -> Option<u8> {
    if index as usize == QMK_MODES.len() + 1 {
        return Some(light::KEY_DIRECT);
    }
    QMK_MODES.get((index as usize).checked_sub(1)?).map(|&(_, m)| m)
}

#[derive(Default)]
pub struct OpenRgb {
    /// Set by SET_MODE with save = 1; handled by the main loop.
    pub save_requested: bool,
}

impl OpenRgb {
    pub const fn new() -> Self {
        Self { save_requested: false }
    }

    /// Handles one packet and returns the response, if any.
    pub fn handle(&mut self, req: &[u8], light: &mut LightState, leds: &mut Leds) -> Option<[u8; 64]> {
        let mut out = [0u8; 64];
        let cmd = *req.first()?;
        out[0] = cmd;
        match cmd {
            GET_PROTOCOL_VERSION => out[1] = PROTOCOL_VERSION,
            GET_QMK_VERSION => {
                put_str(&mut out, 1, concat!("open-air75he ", env!("CARGO_PKG_VERSION")).as_bytes());
            }
            GET_DEVICE_INFO => {
                out[1] = NUM_LEDS as u8;
                out[2] = NUM_LEDS as u8;
                let i = put_str(&mut out, 3, b"Air75 HE");
                put_str(&mut out, i, b"NuPhy");
            }
            GET_MODE_INFO => {
                let k = &light.key;
                out[1] = to_protocol(if leds.host() { light::KEY_DIRECT } else { k.mode });
                out[2] = k.speed;
                out[3] = k.hue;
                out[4] = k.sat;
                out[5] = k.val;
            }
            GET_LED_INFO => {
                let first = *req.get(1)? as usize;
                let count = (*req.get(2)? as usize).min(8);
                for k in 0..count {
                    let i = first + k;
                    let o = k * 7;
                    if i >= NUM_LEDS {
                        out[o + 3] = FAILURE;
                        continue;
                    }
                    let (x, y, flag, keycode) = led_info(i);
                    let (r, g, b) = leds.get(i);
                    out[o + 1] = x;
                    out[o + 2] = y;
                    out[o + 3] = flag;
                    out[o + 4] = r;
                    out[o + 5] = g;
                    out[o + 6] = b;
                    out[o + 7] = keycode;
                }
            }
            GET_ENABLED_MODES => {
                out[1] = QMK_DIRECT;
                for (k, &(qmk, _)) in QMK_MODES.iter().enumerate() {
                    out[2 + k] = qmk;
                }
            }
            SET_MODE => {
                // [cmd, h, s, v, mode, speed, save]
                match from_protocol(req[4]) {
                    Some(light::KEY_DIRECT) => {
                        leds.set_host(true);
                        out[1] = SUCCESS;
                    }
                    Some(mode) => {
                        leds.set_host(false);
                        if req.get(6).copied().unwrap_or(0) != 0 {
                            self.save_requested = true;
                        }
                        light.key = KeyLight { mode, hue: req[1], sat: req[2], val: req[3], speed: req[5], dir: light.key.dir };
                        out[1] = SUCCESS;
                    }
                    None => out[1] = FAILURE,
                }
            }
            DIRECT_SET_SINGLE_LED => {
                leds.set(req[1] as usize, req[2], req[3], req[4]);
                out[1] = SUCCESS;
            }
            DIRECT_SET_LEDS => {
                // [cmd, n, (idx, r, g, b) * n], no response
                let n = (req[1] as usize).min(15);
                for k in 0..n {
                    let o = 2 + k * 4;
                    leds.set(req[o] as usize, req[o + 1], req[o + 2], req[o + 3]);
                }
                return None;
            }
            _ => out[1] = FAILURE,
        }
        Some(out)
    }
}

fn put_str(out: &mut [u8; 64], mut i: usize, s: &[u8]) -> usize {
    for &c in s {
        if i >= 63 {
            break;
        }
        out[i] = c;
        i += 1;
    }
    out[i] = 0;
    i + 1
}

/// Position (x 0..224, y 0..64), flags and keycode of each LED.
fn led_info(i: usize) -> (u8, u8, u8, u8) {
    crate::led_layout::LED_LAYOUT[i]
}

/// QMK-style HSV (h 0..255) to RGB.
pub fn hsv_to_rgb(h: u8, s: u8, v: u8) -> (u8, u8, u8) {
    if s == 0 {
        return (v, v, v);
    }
    let region = h / 43;
    let rem = (h as u16 - region as u16 * 43) * 6;
    let p = ((v as u16 * (255 - s as u16)) >> 8) as u8;
    let q = ((v as u16 * (255 - ((s as u16 * rem) >> 8))) >> 8) as u8;
    let t = ((v as u16 * (255 - ((s as u16 * (255 - rem)) >> 8))) >> 8) as u8;
    match region {
        0 => (v, t, p),
        1 => (q, v, p),
        2 => (p, v, t),
        3 => (p, q, v),
        4 => (t, p, v),
        _ => (v, p, q),
    }
}

pub fn rgb_to_hsv(r: u8, g: u8, b: u8) -> (u8, u8, u8) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let v = max;
    if max == 0 {
        return (0, 0, 0);
    }
    let delta = (max - min) as i32;
    let s = (255 * delta / max as i32) as u8;
    if delta == 0 {
        return (0, 0, v);
    }
    let (r, g, b) = (r as i32, g as i32, b as i32);
    let h = if max as i32 == r {
        43 * (g - b) / delta
    } else if max as i32 == g {
        85 + 43 * (b - r) / delta
    } else {
        171 + 43 * (r - g) / delta
    };
    ((h + 256) % 256, s, v).into_u8()
}

trait IntoU8 {
    fn into_u8(self) -> (u8, u8, u8);
}
impl IntoU8 for (i32, u8, u8) {
    fn into_u8(self) -> (u8, u8, u8) {
        (self.0 as u8, self.1, self.2)
    }
}
