//! Layers, actions and HID reports. A key resolves on press from the highest active layer down
//! (`TRNS` falls through) and keeps that code until released. `LT(n, k)` taps `k` if released
//! within `TAP_MS` with no other key pressed meanwhile. Snap Tap: of a held pair, only the last
//! pressed key is reported.
//!
//! Dynamic keystrokes, mod taps and toggle keys (`advkeys`) are not pressed or released as a
//! whole: what they send are virtual keys after the physical ones, which go through the same code
//! as a real key press (any kind of keycode; Snap Tap by the physical key).
//!
//! Gamepad keys do nothing here (see `gamepad.rs`) unless the gamepad is on and not exclusive:
//! then the key also sends whatever it has on the layers below.

use crate::advkeys::{self, AdvKeys};
use crate::config::{Config, LAYERS, PAIR_DEEPER, PAIR_FIRST, PAIR_LAST, PAIR_NEUTRAL};
use crate::keycodes::{self as kc, Kind};
use crate::macros::Recorder;
use crate::matrix::{Matrix, HYST, N};

/// A key released sooner than this was tapped (`LT`, toggle keys).
pub const TAP_MS: u32 = 200;
/// A held key that does nothing until released (see `swallow_held`).
const SWALLOWED: u16 = 0xFFFF;

/// Length of the NKRO keyboard report (see `NKRO_REPORT_DESC` in main.rs).
pub const NKRO_LEN: usize = 17;

/// Physical keys, then the virtual keys of the advanced ones (`advkeys`).
pub const KEYS: usize = N + advkeys::VIRTUAL;
/// Depth from which a key counts as bottomed out (Rapid Shift sends both keys of a pair then).
const BOTTOMED: u16 = 235;

pub struct Keyboard {
    /// Code each key (physical or virtual) is holding down.
    active: [u16; KEYS],
    /// Dynamic keystrokes, mod taps and toggle keys.
    adv: AdvKeys,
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
            adv: AdvKeys::new(),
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
        self.adv.reset();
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
        Self::resolve_in(self.layer_mask(), i, cfg, |c| c != kc::TRNS)
    }

    /// First keycode of key `i` that `take` accepts, from the highest layer of `mask` down.
    fn resolve_in(mask: u8, i: usize, cfg: &Config, take: impl Fn(u16) -> bool) -> u16 {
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

    /// Code key `i` (physical or virtual) is holding down (`NO` if released).
    pub fn held(&self, i: usize) -> u16 {
        match self.active[i] {
            SWALLOWED => kc::NO,
            c => c,
        }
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

    /// Physical key behind key `i`: itself, or the one using a virtual key (`>= N` if none is).
    pub fn physical(&self, i: usize) -> usize {
        if i < N {
            i
        } else {
            self.adv.key(i - N)
        }
    }

    /// Call when no report is waiting to be sent: every one carrying the taps of the advanced
    /// keys has gone out. True if there were taps (they are released in the next update).
    pub fn taps_reported(&mut self) -> bool {
        self.adv.reported()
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

    pub fn update(&mut self, m: &Matrix, cfg: &Config, gp: GamepadKeys, ms: u32) -> Events {
        let mut ev = Events::default();
        let (mask, active) = (self.layer_mask(), &self.active);
        // What a key not held yet would send, for the advanced keys to take theirs.
        let scan = self.adv.scan(m, cfg, ms, |i| if active[i] != kc::NO { kc::NO } else { Self::resolve_in(mask, i, cfg, |c| c != kc::TRNS) });
        ev.report_changed = scan.changed;
        for i in (0..N).filter(|i| scan.pressed >> i & 1 != 0) {
            self.counter = self.counter.wrapping_add(1);
            self.seq[i] = self.counter;
        }
        // Virtual keys first: a hold (a layer, a modifier) applies to the key that settled it.
        for i in (N..KEYS).chain(0..N) {
            let pressed = if i < N { m.is_pressed(i) && scan.owned >> i & 1 == 0 } else { self.adv.is_down(i - N) };
            let was = self.active[i] != kc::NO;
            if pressed && !was {
                let mut code = if i < N { self.resolve(i, cfg) } else { AdvKeys::code(i - N, cfg) };
                if i < N && gp.on && !gp.exclusive && matches!(kc::classify(code), Kind::Gamepad(_)) {
                    // Also type what the key has below its gamepad binding.
                    let below = Self::resolve_in(self.layer_mask(), i, cfg, |c| c != kc::TRNS && !matches!(kc::classify(c), Kind::Gamepad(_)));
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
                    // MIDI keys are sent by `midi.rs`.
                    Kind::Gamepad(_) | Kind::Dks(_) | Kind::ModTap(_) | Kind::ToggleKey(_) | Kind::Midi(_) | Kind::None | Kind::Transparent => {}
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

    /// Physical key `k` is held, as a normal key or as an advanced one.
    fn is_down(&self, k: usize) -> bool {
        self.active[k] != kc::NO || self.adv.holds(k)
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
