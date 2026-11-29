//! Layers, actions and HID reports. A key resolves on press from the highest active layer down
//! (`TRNS` falls through) and keeps that code until released. `LT(n, k)` taps `k` if released
//! within `TAP_MS` with no other key pressed meanwhile. Snap Tap: of a held pair, only the last
//! pressed key is reported.

use crate::config::{Config, LAYERS};
use crate::keycodes::{self as kc, Kind};
use crate::matrix::{Matrix, N};

const TAP_MS: u32 = 200;

/// Length of the NKRO keyboard report (see `NKRO_REPORT_DESC` in main.rs).
pub const NKRO_LEN: usize = 17;

pub struct Keyboard {
    active: [u16; N],
    /// Press order, for Snap Tap.
    seq: [u32; N],
    counter: u32,
    /// Press time of each key, for `LT`.
    pressed_at: [u32; N],
    /// Another key was pressed while this one was held (cancels the `LT` tap).
    interrupted: [bool; N],
    pub default_layer: u8,
    /// Layers enabled with `TG`/`TO`.
    toggled: u8,
    /// Number of held `MO`/`LT` keys per layer.
    held: [u8; LAYERS],
    /// HID key to send as a tap (pressed in one report, released in the next).
    tap: Option<u8>,
}

/// What happened in one update.
#[derive(Default)]
pub struct Events {
    /// The keyboard or consumer report changed.
    pub report_changed: bool,
    /// Lighting actions pressed in this update (0x21xx codes), up to 4.
    pub rgb: [u16; 4],
    pub rgb_count: usize,
    pub bootloader: bool,
    pub mode: Option<u8>,
    pub toggle_game_mode: bool,
}

impl Keyboard {
    pub const fn new() -> Self {
        Self {
            active: [kc::NO; N],
            seq: [0; N],
            counter: 0,
            pressed_at: [0; N],
            interrupted: [false; N],
            default_layer: 0,
            toggled: 0,
            held: [0; LAYERS],
            tap: None,
        }
    }

    /// Active layer bitmap (always includes the default layer).
    pub fn layer_mask(&self) -> u8 {
        let mut m = (1u8 << self.default_layer) | self.toggled;
        for (l, &h) in self.held.iter().enumerate() {
            if h > 0 {
                m |= 1 << l;
            }
        }
        m
    }

    /// Releases all layers and keys so nothing stays stuck across a mode change.
    pub fn reset_layers(&mut self) {
        self.default_layer = 0;
        self.toggled = 0;
        self.held = [0; LAYERS];
        self.active = [kc::NO; N];
    }

    fn resolve(&self, i: usize, cfg: &Config) -> u16 {
        let mask = self.layer_mask();
        for layer in (0..LAYERS).rev() {
            if mask & (1 << layer) == 0 {
                continue;
            }
            let code = cfg.keymap[layer][i];
            if code != kc::TRNS {
                return code;
            }
        }
        kc::NO
    }

    fn hold(&mut self, layer: u8, on: bool) {
        let l = (layer as usize).min(LAYERS - 1);
        self.held[l] = if on { self.held[l].saturating_add(1) } else { self.held[l].saturating_sub(1) };
    }

    pub fn update(&mut self, m: &Matrix, cfg: &Config, ms: u32) -> Events {
        let mut ev = Events::default();
        for i in 0..N {
            let pressed = m.is_pressed(i);
            let was = self.active[i] != kc::NO;
            if pressed && !was {
                let code = self.resolve(i, cfg);
                if code == kc::NO {
                    continue;
                }
                // Any new key cancels the tap of held LT keys.
                for j in 0..N {
                    if self.active[j] != kc::NO {
                        self.interrupted[j] = true;
                    }
                }
                self.active[i] = code;
                self.counter = self.counter.wrapping_add(1);
                self.seq[i] = self.counter;
                self.pressed_at[i] = ms;
                self.interrupted[i] = false;
                match kc::classify(code) {
                    Kind::Momentary(l) | Kind::LayerTap(l, _) => self.hold(l, true),
                    Kind::Toggle(l) => self.toggled ^= 1 << l,
                    Kind::To(l) => self.toggled = 1 << l,
                    Kind::Default(l) => self.default_layer = l.min(LAYERS as u8 - 1),
                    Kind::Rgb(c) => {
                        if ev.rgb_count < ev.rgb.len() {
                            ev.rgb[ev.rgb_count] = c;
                            ev.rgb_count += 1;
                        }
                    }
                    Kind::Bootloader => ev.bootloader = true,
                    Kind::Mode(p) => ev.mode = Some(p),
                    Kind::GameMode => ev.toggle_game_mode = true,
                    _ => ev.report_changed = true,
                }
            } else if !pressed && was {
                let code = self.active[i];
                self.active[i] = kc::NO;
                match kc::classify(code) {
                    Kind::Momentary(l) => self.hold(l, false),
                    Kind::LayerTap(l, k) => {
                        self.hold(l, false);
                        if !self.interrupted[i] && ms.wrapping_sub(self.pressed_at[i]) < TAP_MS {
                            self.tap = Some(k);
                        }
                    }
                    _ => {}
                }
                ev.report_changed = true;
            }
        }
        ev
    }

    /// Call after sending a report that included the pending tap.
    pub fn tap_sent(&mut self) -> bool {
        self.tap.take().is_some()
    }

    /// Snap Tap: key `i` is masked if its partner is held and was pressed later.
    fn masked(&self, i: usize, cfg: &Config) -> bool {
        cfg.socd.iter().any(|&(a, b)| {
            let (a, b) = (a as usize, b as usize);
            let other = if a == i {
                b
            } else if b == i {
                a
            } else {
                return false;
            };
            other < N && self.active[other] != kc::NO && self.seq[other] > self.seq[i]
        })
    }

    /// N-key rollover report: modifier byte + one bit per usage 0x00..0x7F.
    pub fn keyboard_report(&self, cfg: &Config) -> [u8; NKRO_LEN] {
        let mut rep = [0u8; NKRO_LEN];
        let tap = self.tap.map(|t| (usize::MAX, kc::NO, t));
        let held = self.active.iter().enumerate().filter_map(|(i, &code)| match kc::classify(code) {
            Kind::Hid(h) => Some((i, code, h)),
            _ => None,
        });
        for (i, _code, h) in held.chain(tap) {
            if i != usize::MAX && self.masked(i, cfg) {
                continue;
            }
            // Game mode disables the GUI keys.
            if cfg.game_mode && (h == 0xE3 || h == 0xE7) {
                continue;
            }
            if (0xE0..=0xE7).contains(&h) {
                rep[0] |= 1 << (h - 0xE0);
            } else if h < 0x80 {
                rep[1 + (h / 8) as usize] |= 1 << (h % 8);
            }
        }
        rep
    }

    /// Consumer usage of the first held media key (0 = none).
    pub fn consumer_usage(&self) -> u16 {
        for &code in &self.active {
            if let Kind::Consumer(u) = kc::classify(code) {
                return u;
            }
        }
        0
    }
}
