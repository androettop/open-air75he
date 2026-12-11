//! Layers, actions and HID reports. A key resolves on press from the highest active layer down
//! (`TRNS` falls through) and keeps that code until released. `LT(n, k)` taps `k` if released
//! within `TAP_MS` with no other key pressed meanwhile. Snap Tap: of a held pair, only the last
//! pressed key is reported.
//!
//! A key whose code is a dynamic keystroke (`DKS + n`) is not pressed or released as a whole: it
//! follows its depth across two points of the travel and presses, taps and releases up to four
//! bindings. Each binding is a virtual key after the physical ones, so it goes through the same
//! code as a real key press (any kind of keycode, Snap Tap by the physical key).
//!
//! Gamepad keys do nothing here (see `gamepad.rs`) unless the gamepad is on and not exclusive:
//! then the key also sends whatever it has on the layers below.

use crate::config::{Config, Dks, DKS_BINDINGS, DKS_MIN, DKS_PRESS, DKS_RELEASE, DKS_SLOTS, DKS_TAP, LAYERS};
use crate::keycodes::{self as kc, Kind};
use crate::macros::Recorder;
use crate::matrix::{Matrix, HYST, N};

const TAP_MS: u32 = 200;
/// A held key that does nothing until released (see `swallow_held`).
const SWALLOWED: u16 = 0xFFFF;

/// Length of the NKRO keyboard report (see `NKRO_REPORT_DESC` in main.rs).
pub const NKRO_LEN: usize = 17;

/// Physical keys, then one virtual key per dynamic keystroke binding (slot · 4 + binding).
const KEYS: usize = N + DKS_SLOTS * DKS_BINDINGS;

/// Where the key of a dynamic keystroke is in its travel, and what it holds.
#[derive(Clone, Copy)]
struct DksState {
    /// Key using the slot (the last one that went near its first point).
    key: u8,
    /// 0 above the first point, 1 past it, 2 past the deep point.
    stage: u8,
    /// Bindings held (one bit each).
    held: u8,
    /// Bindings down for one report: taps, and holds released before a report carried them.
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
            if d.codes[b] == kc::NO {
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
    /// Code each key (physical or virtual) is holding down.
    active: [u16; KEYS],
    dks: [DksState; DKS_SLOTS],
    /// Press order, for Snap Tap.
    seq: [u32; KEYS],
    counter: u32,
    /// Press time of each key, for `LT`.
    pressed_at: [u32; KEYS],
    /// Another key was pressed while this one was held (cancels the `LT` tap).
    interrupted: [bool; KEYS],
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
            active: [kc::NO; KEYS],
            dks: [DksState::IDLE; DKS_SLOTS],
            seq: [0; KEYS],
            counter: 0,
            pressed_at: [0; KEYS],
            interrupted: [false; KEYS],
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
        self.active = [kc::NO; KEYS];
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
            Kind::Mouse(n) => Some((self.physical(i), n)),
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

    /// Physical key behind key `i`: itself, or the key using a virtual key's dynamic keystroke.
    fn physical(&self, i: usize) -> usize {
        if i < N {
            i
        } else {
            (self.dks[(i - N) / DKS_BINDINGS].key as usize).min(N - 1)
        }
    }

    /// Virtual key `v` (slot · 4 + binding) is down.
    fn dks_down(&self, v: usize) -> bool {
        let s = &self.dks[v / DKS_BINDINGS];
        (s.held | s.tap) >> (v % DKS_BINDINGS) & 1 != 0
    }

    /// Dynamic keystrokes: follows the depth of their keys. Returns the keys they own now (one
    /// bit each), which don't act as normal keys.
    fn update_dks(&mut self, m: &Matrix, cfg: &Config, ev: &mut Events) -> u128 {
        // A key past its first point keeps its slot until it is back up, whatever the layers do.
        let mut keys = 0u128;
        for s in &self.dks {
            if s.stage > 0 {
                keys |= 1 << s.key;
            }
        }
        // Keys on their way down whose code now is a dynamic keystroke take its slot if it is free.
        for i in 0..N {
            if m.depth(i) < DKS_MIN as u16 || keys >> i & 1 != 0 || self.active[i] != kc::NO {
                continue;
            }
            if let Kind::Dks(n) = kc::classify(self.resolve(i, cfg)) {
                keys |= 1 << i;
                let s = &mut self.dks[n as usize];
                if s.stage == 0 {
                    s.key = i as u8;
                }
            }
        }
        for n in 0..DKS_SLOTS {
            let mut s = self.dks[n];
            if s.key as usize >= N || keys >> s.key & 1 == 0 {
                continue;
            }
            let d = &cfg.dks[n];
            let depth = m.depth(s.key as usize);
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
                if point == 0 {
                    // Press order of the physical key, for Snap Tap.
                    self.counter = self.counter.wrapping_add(1);
                    self.seq[s.key as usize] = self.counter;
                }
                ev.report_changed = true;
            }
            self.dks[n] = s;
        }
        keys
    }

    /// Call when no report is waiting to be sent: every one carrying the dynamic keystroke taps
    /// has gone out. True if there were taps (they are released in the next update).
    pub fn dks_reported(&mut self) -> bool {
        let mut any = false;
        for s in self.dks.iter_mut() {
            any |= s.tap != 0;
            s.tap = 0;
            s.fresh = 0;
        }
        any
    }

    pub fn update(&mut self, m: &Matrix, cfg: &Config, gp: GamepadKeys, ms: u32) -> Events {
        let mut ev = Events::default();
        let dks_keys = self.update_dks(m, cfg, &mut ev);
        for i in 0..KEYS {
            let pressed = if i < N { m.is_pressed(i) && dks_keys >> i & 1 == 0 } else { self.dks_down(i - N) };
            let was = self.active[i] != kc::NO;
            if pressed && !was {
                let mut code = if i < N { self.resolve(i, cfg) } else { cfg.dks[(i - N) / DKS_BINDINGS].codes[(i - N) % DKS_BINDINGS] };
                if i < N && gp.on && !gp.exclusive && matches!(kc::classify(code), Kind::Gamepad(_)) {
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
                for j in 0..KEYS {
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
                    Kind::Gamepad(_) | Kind::Dks(_) | Kind::None | Kind::Transparent => {}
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

    /// Call after sending a report that included the pending tap.
    pub fn tap_sent(&mut self) -> bool {
        self.tap.take().is_some()
    }

    /// Physical key `k` is held: as a normal key, or past the first point of a dynamic keystroke.
    fn is_down(&self, k: usize) -> bool {
        self.active[k] != kc::NO || self.dks.iter().any(|s| s.stage > 0 && s.key as usize == k)
    }

    /// Snap Tap: physical key `i` is masked if its partner is held and was pressed later.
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
            other < N && self.is_down(other) && self.seq[other] > self.seq[i]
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
        for (i, h) in held.chain(tap).chain(macro_keys) {
            if i != usize::MAX && self.masked(self.physical(i), cfg) {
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
