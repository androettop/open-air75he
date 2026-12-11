//! Layers, actions and HID reports. A key resolves on press from the highest active layer down
//! (`TRNS` falls through) and keeps that code until released. `LT(n, k)` taps `k` if released
//! within `TAP_MS` with no other key pressed meanwhile. Snap Tap: of a held pair, only the last
//! pressed key is reported.
//!
//! Dynamic keystroke keys (`Config::dks`) skip all of that on every layer: they press, tap and
//! release their own bindings as the key crosses two points of its travel.
//!
//! Gamepad keys do nothing here (see `gamepad.rs`) unless the gamepad is on and not exclusive:
//! then the key also sends whatever it has on the layers below.

use crate::config::{Config, Dks, DKS_BINDINGS, DKS_PRESS, DKS_RELEASE, DKS_SLOTS, DKS_TAP, LAYERS};
use crate::keycodes::{self as kc, Kind};
use crate::macros::Recorder;
use crate::matrix::{Matrix, HYST, N};

const TAP_MS: u32 = 200;
/// A held key that does nothing until released (see `swallow_held`).
const SWALLOWED: u16 = 0xFFFF;

/// Length of the NKRO keyboard report (see `NKRO_REPORT_DESC` in main.rs).
pub const NKRO_LEN: usize = 17;

/// Where a dynamic keystroke key is in its travel, and what it holds.
#[derive(Clone, Copy)]
struct DksState {
    /// Key the state is for (a slot given another key starts over).
    key: u8,
    /// 0 above the first point, 1 past it, 2 past the deep point.
    stage: u8,
    /// Bindings held (one bit each).
    held: u8,
    /// Bindings to send in one report: taps, and holds released before a report carried them.
    tap: u8,
    /// Held bindings that no report has carried yet.
    fresh: u8,
}

impl DksState {
    const IDLE: Self = Self { key: 0xFF, stage: 0, held: 0, tap: 0, fresh: 0 };

    fn release(&mut self, bits: u8) {
        self.tap |= self.fresh & bits;
        self.held &= !bits;
        self.fresh &= !bits;
    }

    /// The key crossed point `p` (0 down past the first point, 1 down past the deep one, 2 back
    /// up past the deep one, 3 back up past the first).
    fn cross(&mut self, d: &Dks, p: u8) {
        for b in 0..DKS_BINDINGS {
            let bit = 1u8 << b;
            if d.codes[b] == 0 {
                continue;
            }
            match (d.actions[b] >> (2 * p)) & 3 {
                DKS_TAP => {
                    self.release(bit);
                    self.tap |= bit;
                }
                DKS_PRESS => {
                    self.held |= bit;
                    self.fresh |= bit;
                }
                DKS_RELEASE => self.release(bit),
                _ => {}
            }
        }
        // Nothing stays held once the key is back up.
        if p == 3 {
            self.release(0xFF);
        }
    }
}

pub struct Keyboard {
    active: [u16; N],
    dks: [DksState; DKS_SLOTS],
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
    /// Held mouse keys.
    mouse_held: u8,
    /// Records presses for a new macro.
    pub rec: Recorder,
}

/// Gamepad settings that change how keys resolve.
#[derive(Clone, Copy, Default)]
pub struct GamepadKeys {
    /// The gamepad is enabled and on.
    pub on: bool,
    /// Bound keys send only gamepad input.
    pub exclusive: bool,
}

/// What happened in one update.
#[derive(Default)]
pub struct Events {
    /// The keyboard or consumer report changed.
    pub report_changed: bool,
    /// Mouse keys changed.
    pub mouse_changed: bool,
    /// Lighting and settings keys pressed in this update (`Kind::Rgb`, `Kind::Action`), up to 4.
    pub actions: [u16; 4],
    pub action_count: usize,
    pub bootloader: bool,
    pub mode: Option<u8>,
    pub macro_press: Option<u8>,
    pub macro_release: Option<u8>,
}

impl Keyboard {
    pub const fn new() -> Self {
        Self {
            active: [kc::NO; N],
            dks: [DksState::IDLE; DKS_SLOTS],
            seq: [0; N],
            counter: 0,
            pressed_at: [0; N],
            interrupted: [false; N],
            default_layer: 0,
            toggled: 0,
            held: [0; LAYERS],
            tap: None,
            mouse_held: 0,
            rec: Recorder::new(),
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
        self.mouse_held = 0;
        for s in self.dks.iter_mut() {
            s.release(0xFF);
            s.tap = 0;
        }
    }

    /// Layer `l` from a routine: 0 off, 1 on, 2 toggle, 3 only it (like `TO`).
    pub fn set_layer(&mut self, l: u8, how: u8) {
        let bit = 1u8 << (l as usize).min(LAYERS - 1);
        match how {
            0 => self.toggled &= !bit,
            1 => self.toggled |= bit,
            2 => self.toggled ^= bit,
            _ => self.toggled = bit,
        }
    }

    /// Keycode of key `i` on the active layers (highest first, `TRNS` falls through).
    pub fn resolve(&self, i: usize, cfg: &Config) -> u16 {
        self.resolve_where(i, cfg, |c| c != kc::TRNS)
    }

    fn resolve_where(&self, i: usize, cfg: &Config, take: impl Fn(u16) -> bool) -> u16 {
        let mask = self.layer_mask();
        for layer in (0..LAYERS).rev() {
            if mask & (1 << layer) == 0 {
                continue;
            }
            let code = cfg.keymap[layer][i];
            if take(code) {
                return code;
            }
        }
        kc::NO
    }

    pub fn has_mouse_keys(&self) -> bool {
        self.mouse_held > 0
    }

    /// Keys held now are ignored until released (after typing a passphrase).
    pub fn swallow_held(&mut self, m: &Matrix) {
        for i in 0..N {
            if m.is_pressed(i) && self.active[i] == kc::NO {
                self.active[i] = SWALLOWED;
            }
        }
    }

    /// Active mouse keys: (key index, mouse input).
    pub fn mouse_keys(&self) -> impl Iterator<Item = (usize, u8)> + '_ {
        let any = self.mouse_held > 0;
        self.active.iter().enumerate().filter(move |_| any).filter_map(|(i, &code)| match kc::classify(code) {
            Kind::Mouse(n) => Some((i, n)),
            _ => None,
        })
    }

    fn push_action(ev: &mut Events, code: u16) {
        if ev.action_count < ev.actions.len() {
            ev.actions[ev.action_count] = code;
            ev.action_count += 1;
        }
    }

    fn hold(&mut self, layer: u8, on: bool) {
        let l = (layer as usize).min(LAYERS - 1);
        self.held[l] = if on { self.held[l].saturating_add(1) } else { self.held[l].saturating_sub(1) };
    }

    /// Dynamic keystrokes: follows each key's depth. Returns the keys they own (one bit each).
    fn update_dks(&mut self, m: &Matrix, cfg: &Config, ev: &mut Events) -> u128 {
        let mut keys = 0u128;
        for (s, d) in self.dks.iter_mut().zip(&cfg.dks) {
            if s.key != d.key || !d.used() {
                ev.report_changed |= (s.held | s.tap) != 0;
                *s = DksState { key: d.key, ..DksState::IDLE };
                if !d.used() {
                    continue;
                }
            }
            keys |= 1 << d.key;
            let depth = m.depth(d.key as usize);
            let (top, bottom) = (d.top as u16, d.bottom as u16);
            // A fast press can cross both points in one scan.
            for _ in 0..2 {
                let point = match s.stage {
                    0 if depth >= top => 0,
                    1 if depth >= bottom => 1,
                    2 if depth + HYST < bottom => 2,
                    1 if depth + HYST < top => 3,
                    _ => break,
                };
                s.stage = [1, 2, 1, 0][point as usize];
                s.cross(d, point);
                ev.report_changed = true;
            }
        }
        keys
    }

    pub fn update(&mut self, m: &Matrix, cfg: &Config, gp: GamepadKeys, ms: u32) -> Events {
        let mut ev = Events::default();
        let dks_keys = self.update_dks(m, cfg, &mut ev);
        for i in 0..N {
            // A dynamic keystroke key never acts as a normal key.
            let pressed = m.is_pressed(i) && dks_keys >> i & 1 == 0;
            let was = self.active[i] != kc::NO;
            if pressed && !was {
                let mut code = self.resolve(i, cfg);
                if gp.on && !gp.exclusive && matches!(kc::classify(code), Kind::Gamepad(_)) {
                    // Also type what the key has below its gamepad binding.
                    let below = self.resolve_where(i, cfg, |c| c != kc::TRNS && !matches!(kc::classify(c), Kind::Gamepad(_)));
                    if below != kc::NO {
                        code = below;
                    }
                }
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
                    Kind::Rgb(c) | Kind::Action(c) => Self::push_action(&mut ev, c),
                    Kind::Bootloader => ev.bootloader = true,
                    Kind::Mode(p) => ev.mode = Some(p),
                    Kind::Macro(n) => ev.macro_press = Some(n),
                    Kind::Gamepad(_) | Kind::None | Kind::Transparent => {}
                    Kind::Mouse(_) => {
                        self.mouse_held = self.mouse_held.saturating_add(1);
                        ev.mouse_changed = true;
                        self.rec.key(code, true, ms);
                    }
                    Kind::Hid(_) | Kind::Consumer(_) => {
                        ev.report_changed = true;
                        self.rec.key(code, true, ms);
                    }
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
                            self.rec.key(k as u16, true, ms);
                            self.rec.key(k as u16, false, ms);
                        }
                    }
                    Kind::Macro(n) => ev.macro_release = Some(n),
                    Kind::Mouse(_) => {
                        self.mouse_held = self.mouse_held.saturating_sub(1);
                        ev.mouse_changed = true;
                        self.rec.key(code, false, ms);
                    }
                    Kind::Hid(_) | Kind::Consumer(_) => self.rec.key(code, false, ms),
                    _ => {}
                }
                ev.report_changed = true;
            }
        }
        ev
    }

    /// Call after sending a report that included the pending taps. True if there were any (the
    /// next report releases them).
    pub fn tap_sent(&mut self) -> bool {
        let mut any = self.tap.take().is_some();
        for s in self.dks.iter_mut() {
            any |= s.tap != 0;
            s.tap = 0;
            s.fresh = 0;
        }
        any
    }

    /// Snap Tap: key `i` is masked if its partner is held and was pressed later.
    fn masked(&self, i: usize, cfg: &Config) -> bool {
        cfg.snap_tap && cfg.socd.iter().any(|&(a, b)| {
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

    /// N-key rollover report: modifier byte + one bit per usage 0x00..0x7F. `extra` = keys held
    /// by a macro.
    pub fn keyboard_report(&self, cfg: &Config, extra: &[u16]) -> [u8; NKRO_LEN] {
        let mut rep = [0u8; NKRO_LEN];
        let tap = self.tap.map(|t| (usize::MAX, t));
        let held = self.active.iter().enumerate().filter_map(|(i, &code)| match kc::classify(code) {
            Kind::Hid(h) => Some((i, h)),
            _ => None,
        });
        let macro_keys = extra.iter().filter_map(|&code| match kc::classify(code) {
            Kind::Hid(h) => Some((usize::MAX, h)),
            _ => None,
        });
        let dks = self.dks.iter().zip(&cfg.dks).flat_map(|(s, d)| {
            let down = s.held | s.tap;
            (0..DKS_BINDINGS).filter(move |b| down >> b & 1 != 0).map(move |b| (usize::MAX, d.codes[b]))
        });
        for (i, h) in held.chain(tap).chain(macro_keys).chain(dks) {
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

    /// Consumer usage of the first held media key (0 = none); `extra` = keys held by a macro.
    pub fn consumer_usage(&self, extra: &[u16]) -> u16 {
        for &code in self.active.iter().chain(extra) {
            if let Kind::Consumer(u) = kc::classify(code) {
                return u;
            }
        }
        0
    }
}
