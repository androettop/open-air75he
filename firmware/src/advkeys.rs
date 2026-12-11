//! Advanced keys: keys that send other keys depending on how they are pressed.
//!
//! - Dynamic keystroke (`DKS + n`): follows the key's depth across two points of the travel and
//!   presses, taps and releases up to four bindings.
//! - Mod tap (`MOD_TAP + n`): undecided until it is released (tap), held past its time or another
//!   key goes down (hold).
//! - Toggle key (`TOGGLE_KEY + n`): a tap leaves its key held until the next press.
//!
//! Each thing they can send is a virtual key that `keyboard` presses and releases like a real
//! one: slot · 4 + binding for dynamic keystrokes, then tap and hold of each mod tap, then one per
//! toggle key.

use crate::config::{Config, Dks, DKS_BINDINGS, DKS_MIN, DKS_PRESS, DKS_RELEASE, DKS_SLOTS, DKS_TAP, MOD_TAPS, TOGGLE_KEYS};
use crate::keyboard::TAP_MS;
use crate::keycodes::{self as kc, Kind};
use crate::matrix::{Matrix, HYST, N};

/// Number of virtual keys.
pub const VIRTUAL: usize = MT_BASE + MOD_TAPS * 2 + TOGGLE_KEYS;
const MT_BASE: usize = DKS_SLOTS * DKS_BINDINGS;
/// No key.
const NONE: u8 = 0xFF;

/// What a virtual key is.
enum Virtual {
    /// Binding of a dynamic keystroke (slot, binding).
    Binding(usize, usize),
    Tap(usize),
    Hold(usize),
    Toggle(usize),
}

fn virtual_key(v: usize) -> Virtual {
    if v < MT_BASE {
        Virtual::Binding(v / DKS_BINDINGS, v % DKS_BINDINGS)
    } else if v < MT_BASE + MOD_TAPS * 2 {
        let n = (v - MT_BASE) / 2;
        if (v - MT_BASE) % 2 == 0 { Virtual::Tap(n) } else { Virtual::Hold(n) }
    } else {
        Virtual::Toggle(v - MT_BASE - MOD_TAPS * 2)
    }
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
    const IDLE: Self = Self { key: NONE, stage: 0, held: 0, tap: 0, fresh: 0 };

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

/// What changed in one scan.
pub struct Scan {
    /// Keys used by an advanced key now (one bit each): they don't act as normal keys.
    pub owned: u128,
    /// Keys that went down as an advanced key in this scan (their place in the press order).
    pub pressed: u128,
    /// A dynamic keystroke crossed a point.
    pub changed: bool,
}

pub struct AdvKeys {
    dks: [DksState; DKS_SLOTS],
    mod_taps: [ModTapState; MOD_TAPS],
    toggles: [ToggleState; TOGGLE_KEYS],
}

impl AdvKeys {
    pub const fn new() -> Self {
        Self { dks: [DksState::IDLE; DKS_SLOTS], mod_taps: [ModTapState::IDLE; MOD_TAPS], toggles: [ToggleState::IDLE; TOGGLE_KEYS] }
    }

    /// Releases everything. A dynamic key that is still down stays where it is in its travel, so
    /// it does not start over.
    pub fn reset(&mut self) {
        for s in self.dks.iter_mut() {
            s.release(0xFF);
            s.tap = 0;
        }
        self.mod_taps = [ModTapState::IDLE; MOD_TAPS];
        self.toggles = [ToggleState::IDLE; TOGGLE_KEYS];
    }

    /// Follows the keys in use and takes the ones newly pressed. `code_of(i)` = what key `i` would
    /// send if it went down now (`NO` if it is already held as a normal key).
    pub fn scan(&mut self, m: &Matrix, cfg: &Config, ms: u32, code_of: impl Fn(usize) -> u16) -> Scan {
        let mut scan = Scan { owned: 0, pressed: 0, changed: false };
        self.scan_dks(m, cfg, &code_of, &mut scan);
        self.scan_tap_keys(m, cfg, ms, &code_of, &mut scan);
        scan
    }

    fn scan_dks(&mut self, m: &Matrix, cfg: &Config, code_of: &impl Fn(usize) -> u16, scan: &mut Scan) {
        // A key past its first point keeps its slot until it is back up, whatever the layers do.
        for s in &self.dks {
            if s.stage > 0 {
                scan.owned |= 1 << s.key;
            }
        }
        // Keys on their way down whose code now is a dynamic keystroke take its slot if it is free.
        for i in 0..N {
            if m.depth(i) < DKS_MIN as u16 || scan.owned >> i & 1 != 0 {
                continue;
            }
            if let Kind::Dks(n) = kc::classify(code_of(i)) {
                scan.owned |= 1 << i;
                let s = &mut self.dks[n as usize];
                if s.stage == 0 {
                    s.key = i as u8;
                }
            }
        }
        for (s, d) in self.dks.iter_mut().zip(&cfg.dks) {
            if s.key as usize >= N || scan.owned >> s.key & 1 == 0 {
                continue;
            }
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
                    scan.pressed |= 1 << s.key;
                }
                scan.changed = true;
            }
        }
    }

    fn scan_tap_keys(&mut self, m: &Matrix, cfg: &Config, ms: u32, code_of: &impl Fn(usize) -> u16, scan: &mut Scan) {
        for s in &self.mod_taps {
            if s.phase != 0 {
                scan.owned |= 1 << s.key;
            }
        }
        for s in &self.toggles {
            if s.key != NONE {
                scan.owned |= 1 << s.key;
            }
        }
        for i in 0..N {
            if !m.is_pressed(i) || scan.owned >> i & 1 != 0 {
                continue;
            }
            let kind = kc::classify(code_of(i));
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
            scan.owned |= 1 << i;
            scan.pressed |= 1 << i;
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
    }

    /// Virtual key `v` is down.
    pub fn is_down(&self, v: usize) -> bool {
        match virtual_key(v) {
            Virtual::Binding(n, b) => (self.dks[n].held | self.dks[n].tap) >> b & 1 != 0,
            Virtual::Tap(n) => self.mod_taps[n].tap,
            Virtual::Hold(n) => self.mod_taps[n].phase == 2,
            Virtual::Toggle(n) => self.toggles[n].latched || (self.toggles[n].key != NONE && !self.toggles[n].off),
        }
    }

    /// Keycode of virtual key `v`.
    pub fn code(v: usize, cfg: &Config) -> u16 {
        match virtual_key(v) {
            Virtual::Binding(n, b) => cfg.dks[n].codes[b],
            Virtual::Tap(n) => cfg.mod_taps[n].tap,
            Virtual::Hold(n) => cfg.mod_taps[n].hold,
            Virtual::Toggle(n) => cfg.toggle_keys[n],
        }
    }

    /// Physical key using virtual key `v` (`>= N` if none: a toggle key left on).
    pub fn key(&self, v: usize) -> usize {
        (match virtual_key(v) {
            Virtual::Binding(n, _) => self.dks[n].key,
            Virtual::Tap(n) | Virtual::Hold(n) => self.mod_taps[n].key,
            Virtual::Toggle(n) => self.toggles[n].key,
        }) as usize
    }

    /// Physical key `k` is held as an advanced key: past the first point of a dynamic keystroke,
    /// as the hold of a mod tap or on a toggle key.
    pub fn holds(&self, k: usize) -> bool {
        self.dks.iter().any(|s| s.stage > 0 && s.key as usize == k)
            || self.mod_taps.iter().any(|s| s.phase == 2 && s.key as usize == k)
            || self.toggles.iter().any(|s| !s.off && s.key as usize == k)
    }

    /// Every report carrying the taps has gone out: they end. True if there were any.
    pub fn reported(&mut self) -> bool {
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
}
