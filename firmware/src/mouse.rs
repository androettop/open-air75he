//! Mouse keys. Movement and wheel speed ramp up while held and scale with how deep the key is
//! pressed (a light press moves slowly). Reports go to their own HID interface.

use crate::keyboard::Keyboard;
use crate::matrix::Matrix;

/// 5 buttons, X/Y (i16, relative), wheel and horizontal wheel (i8).
pub const REPORT_DESC: &[u8] = &[
    0x05, 0x01, 0x09, 0x02, 0xA1, 0x01, // Generic Desktop / Mouse / Application
    0x09, 0x01, 0xA1, 0x00, // Pointer / Physical
    0x05, 0x09, 0x19, 0x01, 0x29, 0x05, 0x15, 0x00, 0x25, 0x01, 0x95, 0x05, 0x75, 0x01, 0x81, 0x02, // buttons
    0x95, 0x01, 0x75, 0x03, 0x81, 0x01, // padding
    0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x16, 0x01, 0x80, 0x26, 0xFF, 0x7F, 0x75, 0x10, 0x95, 0x02, 0x81, 0x06, // X, Y
    0x09, 0x38, 0x15, 0x81, 0x25, 0x7F, 0x75, 0x08, 0x95, 0x01, 0x81, 0x06, // wheel
    0x05, 0x0C, 0x0A, 0x38, 0x02, 0x95, 0x01, 0x81, 0x06, // AC Pan
    0xC0, 0xC0,
];
pub const REPORT_LEN: usize = 7;

// Speeds in units per second: pixels (movement) and notches (wheel), times 1000 per ms tick.
const MOVE_START: u32 = 400;
const MOVE_MAX: u32 = 1800;
const WHEEL_START: u32 = 10;
const WHEEL_MAX: u32 = 30;
const RAMP_MS: u32 = 800;

pub struct Mouse {
    /// Accumulated motion in thousandths: x, y, wheel, pan.
    acc: [i32; 4],
    since: Option<u32>,
    last_ms: u32,
    buttons: u8,
}

impl Mouse {
    pub const fn new() -> Self {
        Self { acc: [0; 4], since: None, last_ms: 0, buttons: 0 }
    }

    /// No buttons held and not moving.
    pub fn idle(&self) -> bool {
        self.buttons == 0 && self.since.is_none()
    }

    /// Builds the next report from the held mouse keys plus `extra_buttons` (macros), or `None`
    /// if there is nothing to send. Call once the previous report has been sent.
    pub fn report(&mut self, kbd: &Keyboard, m: &Matrix, extra_buttons: u8, ms: u32) -> Option<[u8; REPORT_LEN]> {
        let dt = ms.wrapping_sub(self.last_ms).min(50);
        if dt == 0 && self.since.is_some() {
            return None;
        }
        self.last_ms = ms;
        let mut buttons = extra_buttons;
        // Per direction: deepest key, in ‰.
        let mut dirs = [0u16; 8];
        let (mut slow, mut fast) = (false, false);
        for (i, n) in kbd.mouse_keys() {
            match n {
                0..=4 => buttons |= 1 << n,
                0x10..=0x17 => {
                    let d = &mut dirs[(n - 0x10) as usize];
                    // A key held without a finger on it (a latched toggle key) moves at full speed.
                    let depth = if i < crate::matrix::N { m.depth_permille(i) } else { 1000 };
                    *d = (*d).max(depth.max(1));
                }
                0x18 => slow = true,
                0x19 => fast = true,
                _ => {}
            }
        }
        let moving = dirs.iter().any(|&d| d > 0);
        if !moving {
            self.since = None;
            self.acc = [0; 4];
        }
        let held = match self.since {
            Some(t) => ms.wrapping_sub(t),
            None if moving => {
                self.since = Some(ms);
                // The first step happens at once.
                self.acc = [0; 4];
                0
            }
            None => 0,
        };
        let ramp = held.min(RAMP_MS);
        let speed = |start: u32, max: u32| {
            let v = start + (max - start) * ramp / RAMP_MS;
            if slow {
                v / 4
            } else if fast {
                v * 2
            } else {
                v
            }
        };
        let (mv, wh) = (speed(MOVE_START, MOVE_MAX), speed(WHEEL_START, WHEEL_MAX));
        // Depth 0..1000 ‰ → 35..100 % of the speed.
        let amount = |d: u16, v: u32| if d == 0 { 0 } else { (v * (350 + d as u32 * 65 / 100) / 1000 * dt.max(1)) as i32 };
        let first = held == 0;
        let mut out = [0i32; 4];
        // dirs: move ↑↓←→, wheel ↑↓←→. x = right − left, y = down − up, wheel = up − down,
        // pan = right − left.
        let axes = [(dirs[3], dirs[2], mv), (dirs[1], dirs[0], mv), (dirs[4], dirs[5], wh), (dirs[7], dirs[6], wh)];
        for (k, &(pos, neg, v)) in axes.iter().enumerate() {
            let delta = amount(pos, v) - amount(neg, v);
            if first && delta != 0 {
                // One unit right away, so a tap always moves.
                self.acc[k] += delta.signum() * 1000;
            }
            self.acc[k] += delta;
            out[k] = self.acc[k] / 1000;
            self.acc[k] -= out[k] * 1000;
        }
        let changed = buttons != self.buttons || out.iter().any(|&v| v != 0);
        self.buttons = buttons;
        if !changed {
            return None;
        }
        let x = out[0].clamp(-32767, 32767) as i16;
        let y = out[1].clamp(-32767, 32767) as i16;
        let mut r = [0u8; REPORT_LEN];
        r[0] = buttons;
        r[1..3].copy_from_slice(&x.to_le_bytes());
        r[3..5].copy_from_slice(&y.to_le_bytes());
        r[5] = out[2].clamp(-127, 127) as i8 as u8;
        r[6] = out[3].clamp(-127, 127) as i8 as u8;
        Some(r)
    }
}
