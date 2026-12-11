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
//! Mod taps and toggle keys work the same way, with virtual keys of their own: a mod tap key is
//! undecided until it is released (tap), held past its time or another key goes down (hold); a
//! toggle key leaves its key held after a tap.
//!
//! Gamepad keys do nothing here (see `gamepad.rs`) unless the gamepad is on and not exclusive:
//! then the key also sends whatever it has on the layers below.

use crate::config::{Config, Dks, DKS_BINDINGS, DKS_MIN, DKS_PRESS, DKS_RELEASE, DKS_SLOTS, DKS_TAP, LAYERS, MOD_TAPS, PAIR_DEEPER, PAIR_FIRST, PAIR_LAST, PAIR_NEUTRAL, TOGGLE_KEYS};
use crate::keycodes::{self as kc, Kind};
use crate::macros::Recorder;
use crate::matrix::{Matrix, HYST, N};

const TAP_MS: u32 = 200;
/// A held key that does nothing until released (see `swallow_held`).
const SWALLOWED: u16 = 0xFFFF;

/// Length of the NKRO keyboard report (see `NKRO_REPORT_DESC` in main.rs).
pub const NKRO_LEN: usize = 17;

/// Physical keys, then the virtual ones: one per dynamic keystroke binding (slot · 4 + binding),
/// two per mod tap (tap, hold) and one per toggle key.
const MT_BASE: usize = N + DKS_SLOTS * DKS_BINDINGS;
const TK_BASE: usize = MT_BASE + MOD_TAPS * 2;
const KEYS: usize = TK_BASE + TOGGLE_KEYS;
/// No key.
const NONE: u8 = 0xFF;
/// Depth from which a key counts as bottomed out (Rapid Shift sends both keys of a pair then).
const BOTTOMED: u16 = 235;

/// A mod tap and the key using it.
#[derive(Clone, Copy)]
struct ModTapState {
    key: u8,
    /// 0 idle, 1 pressed and undecided, 2 hold.
    phase: u8,
    since: u32,
    /// Its tap key is down for one report.
    tap: bool,
}

impl ModTapState {
    const IDLE: Self = Self { key: NONE, phase: 0, since: 0, tap: false };
}

/// A toggle key.
#[derive(Clone, Copy)]
struct ToggleState {
    /// Key holding it down now (`NONE`: not held).
    key: u8,
    /// This press turned it off: it sends nothing.
    off: bool,
    /// Left on by a tap.
    latched: bool,
    since: u32,
}

impl ToggleState {
    const IDLE: Self = Self { key: NONE, off: false, latched: false, since: 0 };
}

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
    mod_taps: [ModTapState; MOD_TAPS],
    toggles: [ToggleState; TOGGLE_KEYS],
    /// Keys of Rapid Shift pairs that lose to their deeper partner (one bit each).
    shallower: u128,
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
            mod_taps: [ModTapState::IDLE; MOD_TAPS],
            toggles: [ToggleState::IDLE; TOGGLE_KEYS],
            shallower: 0,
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
        self.mod_taps = [ModTapState::IDLE; MOD_TAPS];
        self.toggles = [ToggleState::IDLE; TOGGLE_KEYS];
        self.shallower = 0;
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

    /// Physical key behind key `i`: itself, or the key using a virtual key's slot (`>= N` if no
    /// key is holding it: a latched toggle key).
    fn physical(&self, i: usize) -> usize {
        if i < N {
            i
        } else if i < MT_BASE {
            self.dks[(i - N) / DKS_BINDINGS].key as usize
        } else if i < TK_BASE {
            self.mod_taps[(i - MT_BASE) / 2].key as usize
        } else {
            self.toggles[i - TK_BASE].key as usize
        }
    }

    /// Virtual key `i` is down.
    fn virtual_down(&self, i: usize) -> bool {
        if i < MT_BASE {
            let s = &self.dks[(i - N) / DKS_BINDINGS];
            (s.held | s.tap) >> ((i - N) % DKS_BINDINGS) & 1 != 0
        } else if i < TK_BASE {
            let s = &self.mod_taps[(i - MT_BASE) / 2];
            if (i - MT_BASE) % 2 == 0 { s.tap } else { s.phase == 2 }
        } else {
            let s = &self.toggles[i - TK_BASE];
            s.latched || (s.key != NONE && !s.off)
        }
    }

    /// Keycode of virtual key `i`.
    fn virtual_code(i: usize, cfg: &Config) -> u16 {
        if i < MT_BASE {
            cfg.dks[(i - N) / DKS_BINDINGS].codes[(i - N) % DKS_BINDINGS]
        } else if i < TK_BASE {
            let t = &cfg.mod_taps[(i - MT_BASE) / 2];
            if (i - MT_BASE) % 2 == 0 { t.tap } else { t.hold }
        } else {
            cfg.toggle_keys[i - TK_BASE]
        }
    }

    /// Mod taps and toggle keys: claims the keys newly pressed on them and follows the ones in
    /// use. `taken` = keys used by dynamic keystrokes. Returns the keys they own now.
    fn update_tap_keys(&mut self, m: &Matrix, cfg: &Config, taken: u128, ms: u32) -> u128 {
        let mut owned = 0u128;
        for s in &self.mod_taps {
            if s.phase != 0 {
                owned |= 1 << s.key;
            }
        }
        for s in &self.toggles {
            if s.key != NONE {
                owned |= 1 << s.key;
            }
        }
        for i in 0..N {
            if !m.is_pressed(i) || (taken | owned) >> i & 1 != 0 || self.active[i] != kc::NO {
                continue;
            }
            let kind = kc::classify(self.resolve(i, cfg));
            if matches!(kind, Kind::None) {
                continue;
            }
            // Another key going down settles the undecided mod taps as holds.
            for s in self.mod_taps.iter_mut().filter(|s| s.phase == 1) {
                s.phase = 2;
            }
            match kind {
                Kind::ModTap(n) if self.mod_taps[n as usize].phase == 0 => {
                    let s = &mut self.mod_taps[n as usize];
                    (s.key, s.phase, s.since) = (i as u8, 1, ms);
                }
                Kind::ToggleKey(n) if self.toggles[n as usize].key == NONE => {
                    let s = &mut self.toggles[n as usize];
                    // Pressing it while it is on turns it off.
                    (s.key, s.off, s.since) = (i as u8, s.latched, ms);
                    s.latched = false;
                }
                _ => continue,
            }
            owned |= 1 << i;
            self.counter = self.counter.wrapping_add(1);
            self.seq[i] = self.counter;
        }
        for (s, t) in self.mod_taps.iter_mut().zip(&cfg.mod_taps) {
            if s.phase == 0 {
                continue;
            }
            if !m.is_pressed(s.key as usize) {
                s.tap = s.phase == 1;
                s.phase = 0;
            } else if s.phase == 1 && ms.wrapping_sub(s.since) >= t.term as u32 * 10 {
                s.phase = 2;
            }
        }
        for s in self.toggles.iter_mut() {
            if s.key != NONE && !m.is_pressed(s.key as usize) {
                s.latched = !s.off && ms.wrapping_sub(s.since) < TAP_MS;
                s.key = NONE;
            }
        }
        owned
    }

    /// Rapid Shift pairs: of two held keys the shallower one is not sent. True if that changed.
    fn update_pairs(&mut self, m: &Matrix, cfg: &Config) -> bool {
        let mut shallower = 0u128;
        for (&(a, b), &mode) in cfg.socd.iter().zip(&cfg.socd_modes) {
            let (a, b) = (a as usize, b as usize);
            if !cfg.snap_tap || mode != PAIR_DEEPER || a >= N || b >= N || !self.is_down(a) || !self.is_down(b) {
                continue;
            }
            let (da, db) = (m.depth(a), m.depth(b));
            if da >= BOTTOMED && db >= BOTTOMED {
                continue;
            }
            // The key losing now keeps losing until it is clearly deeper.
            let a_loses = if self.shallower >> a & 1 != 0 {
                da < db + HYST
            } else if self.shallower >> b & 1 != 0 {
                da + HYST <= db
            } else {
                da < db
            };
            shallower |= 1 << if a_loses { a } else { b };
        }
        let changed = shallower != self.shallower;
        self.shallower = shallower;
        changed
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
        for s in self.mod_taps.iter_mut() {
            any |= s.tap;
            s.tap = false;
        }
        any
    }

    pub fn update(&mut self, m: &Matrix, cfg: &Config, gp: GamepadKeys, ms: u32) -> Events {
        let mut ev = Events::default();
        let mut owned = self.update_dks(m, cfg, &mut ev);
        owned |= self.update_tap_keys(m, cfg, owned, ms);
        // Virtual keys first: a hold (a layer, a modifier) applies to the key that settled it.
        for i in (N..KEYS).chain(0..N) {
            let pressed = if i < N { m.is_pressed(i) && owned >> i & 1 == 0 } else { self.virtual_down(i) };
            let was = self.active[i] != kc::NO;
            if pressed && !was {
                let mut code = if i < N { self.resolve(i, cfg) } else { Self::virtual_code(i, cfg) };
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
                    Kind::Gamepad(_) | Kind::Dks(_) | Kind::ModTap(_) | Kind::ToggleKey(_) | Kind::None | Kind::Transparent => {}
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
        ev.report_changed |= self.update_pairs(m, cfg);
        ev
    }

    /// Call after sending a report that included the pending tap.
    pub fn tap_sent(&mut self) -> bool {
        self.tap.take().is_some()
    }

    /// Physical key `k` is held: as a normal key, past the first point of a dynamic keystroke, as
    /// the hold of a mod tap or on a toggle key.
    fn is_down(&self, k: usize) -> bool {
        self.active[k] != kc::NO
            || self.dks.iter().any(|s| s.stage > 0 && s.key as usize == k)
            || self.mod_taps.iter().any(|s| s.phase == 2 && s.key as usize == k)
            || self.toggles.iter().any(|s| !s.off && s.key as usize == k)
    }

    /// Snap Tap: physical key `i` is not sent because of the key it is paired with.
    fn masked(&self, i: usize, cfg: &Config) -> bool {
        i < N
            && cfg.snap_tap
            && cfg.socd.iter().zip(&cfg.socd_modes).any(|(&(a, b), &mode)| {
                let (a, b) = (a as usize, b as usize);
                let other = if a == i {
                    b
                } else if b == i {
                    a
                } else {
                    return false;
                };
                if other >= N || !self.is_down(other) {
                    return false;
                }
                match mode {
                    PAIR_LAST => self.seq[other] > self.seq[i],
                    PAIR_DEEPER => self.shallower >> i & 1 != 0,
                    PAIR_NEUTRAL => true,
                    PAIR_FIRST => i == b,
                    _ => i == a,
                }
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
