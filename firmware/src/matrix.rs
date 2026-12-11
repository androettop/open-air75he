//! Key sensing from the Hall sensor readings. The ADC value drops when pressed (~2900 at rest,
//! ~1500 bottomed out). Depth is in travel units `0..=250` (≈0.014 mm each on a 3.5 mm switch).
//! The rest baseline is averaged at boot and tracked while the key is released.

use crate::keymap::KEYS;
use crate::sensors::{Frame, CHANNELS, POSITIONS};

pub const N: usize = KEYS.len();
/// Depth scale: 0 = rest, 250 = bottomed out.
pub const FULL: u16 = 250;
const CALIB_SCANS: u32 = 128;
/// Hysteresis without Rapid Trigger (travel units).
pub const HYST: u16 = 8;
/// Rest dead zone in ADC counts (~0.02 mm), above the ±3..5 count sensor noise.
const DEADZONE: u32 = 8;

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct KeySettings {
    /// Actuation point (1..=249).
    pub actuation: u8,
    /// bit0: Rapid Trigger; bit1: continuous RT (re-arms at any depth).
    pub flags: u8,
    /// RT: travel down from the highest point to press again.
    pub rt_press: u8,
    /// RT: travel up from the lowest point to release.
    pub rt_release: u8,
}

pub const RT: u8 = 1 << 0;
pub const RT_CONTINUOUS: u8 = 1 << 1;

impl KeySettings {
    pub const DEFAULT: Self = Self { actuation: 100, flags: 0, rt_press: 15, rt_release: 15 };

    pub fn sanitized(self) -> Self {
        Self {
            actuation: self.actuation.clamp(5, 245),
            flags: self.flags & (RT | RT_CONTINUOUS),
            rt_press: self.rt_press.clamp(1, 200),
            rt_release: self.rt_release.clamp(1, 200),
        }
    }
}

pub struct Matrix {
    base: [u16; N],
    acc: [u32; N],
    calib: u32,
    pressed: [bool; N],
    depth: [u16; N],
    /// Filtered reading (EMA, α = 1/2) in 1/16 counts.
    filt: [u32; N],
    /// RT: extreme depth since the last change (peak if pressed, trough if not).
    extreme: [u16; N],
    /// RT: the key has crossed the actuation point and is armed.
    rt_active: [bool; N],
    track_tick: u32,
    pub settings: [KeySettings; N],
    /// Travel of each key in ADC counts.
    pub travel: [u16; N],
    /// Travel calibration in progress: tracks the maximum depth (counts) seen.
    calibrating: bool,
    calib_max: [u16; N],
    /// Counts-to-depth factor (`FULL << 16 / span`), cached per `travel` value to avoid a division
    /// per reading.
    scale: [u32; N],
    scale_for: [u16; N],
    /// Next key (index into `KEYS_BY_POS`) to process in the current scan.
    cursor: u8,
    /// Last ADC reading of each key (for the magnetic field view).
    reading: [u16; N],
    /// The rest baseline stays as it is (a magnet over the keyboard must not move it).
    pub hold_base: bool,
    /// Rest measured at power-up (healthy sensors), the reference for `measure_rest`.
    rest_ref: [u16; N],
    /// The rest is being measured again (`measure_rest`), not for the first time.
    remeasuring: bool,
    /// Travel taken off each key after `measure_rest` found its sensor drifted (counts).
    shrink: [u16; N],
    /// Keys `measure_rest` compensated the last time.
    pub shrunk: u8,
}

/// Keys sorted by mux position, and how many are ready after k positions have been read.
const KEYS_BY_POS: [u8; N] = {
    let mut t = [0u8; N];
    let mut n = 0;
    let mut pos = 0;
    while pos < POSITIONS {
        let mut i = 0;
        while i < N {
            if KEYS[i].pos as usize == pos {
                t[n] = i as u8;
                n += 1;
            }
            i += 1;
        }
        pos += 1;
    }
    t
};
const KEYS_READY: [u8; POSITIONS + 1] = {
    let mut t = [0u8; POSITIONS + 1];
    let mut pos = 0;
    while pos < POSITIONS {
        let mut c = 0;
        let mut i = 0;
        while i < N {
            if (KEYS[i].pos as usize) <= pos {
                c += 1;
            }
            i += 1;
        }
        t[pos + 1] = c;
        pos += 1;
    }
    t
};

/// Flat frame index of each key (adc · 128 + pos · 16 + ch).
const FRAME_INDEX: [u8; N] = {
    let mut t = [0u8; N];
    let mut i = 0;
    while i < N {
        let k = &KEYS[i];
        t[i] = (k.adc as usize * POSITIONS * CHANNELS + k.pos as usize * CHANNELS + k.ch as usize) as u8;
        i += 1;
    }
    t
};

impl Matrix {
    pub const fn new() -> Self {
        let mut travel = [0u16; N];
        let mut i = 0;
        while i < N {
            travel[i] = KEYS[i].travel;
            i += 1;
        }
        Self {
            base: [0; N],
            acc: [0; N],
            calib: 0,
            pressed: [false; N],
            depth: [0; N],
            filt: [0; N],
            extreme: [0; N],
            rt_active: [false; N],
            track_tick: 0,
            settings: [KeySettings::DEFAULT; N],
            travel,
            calibrating: false,
            reading: [0; N],
            hold_base: false,
            rest_ref: [0; N],
            remeasuring: false,
            shrink: [0; N],
            shrunk: 0,
            calib_max: [0; N],
            scale: [0; N],
            scale_for: [0; N],
            cursor: 0,
        }
    }

    pub fn is_pressed(&self, i: usize) -> bool {
        self.pressed[i]
    }

    /// Depth in travel units (0..=`FULL`).
    pub fn depth(&self, i: usize) -> u16 {
        self.depth[i]
    }

    /// Depth in permille of travel (0..=1000).
    pub fn depth_permille(&self, i: usize) -> u16 {
        self.depth[i] * 4
    }

    /// Starts learning each key's real travel (every key must be bottomed out).
    pub fn start_calibration(&mut self) {
        self.calib_max = [0; N];
        self.calibrating = true;
    }

    /// Ends calibration and applies the measured travel of keys that were actually bottomed out.
    /// Returns the number of calibrated keys.
    pub fn finish_calibration(&mut self) -> usize {
        self.calibrating = false;
        // The travel is measured from the rest as it is now.
        self.shrink = [0; N];
        self.rest_ref = self.base;
        let mut n = 0;
        for i in 0..N {
            let m = self.calib_max[i];
            // Ignore keys that did not reach half the default travel.
            if m >= KEYS[i].travel / 2 {
                self.travel[i] = m;
                n += 1;
            }
        }
        n
    }

    /// Magnetic field at key `i` relative to its rest, in ADC counts: negative as when the key goes
    /// down (a field like the key's own magnet), positive the other way.
    pub fn field(&self, i: usize) -> i16 {
        if self.calib < CALIB_SCANS {
            return 0;
        }
        (self.reading[i] as i32 - self.base[i] as i32) as i16
    }

    /// Measures every key's rest again, as at power-up (all keys must be released): over the next
    /// `CALIB_SCANS` scans (~40 ms) keys read as released. Keys whose sensor drifted get their
    /// travel shortened to match (`compensate_drift`).
    pub fn measure_rest(&mut self) {
        self.remeasuring = true;
        self.calib = 0;
        self.acc = [0; N];
        self.pressed = [false; N];
        self.depth = [0; N];
        self.filt = [0; N];
        self.rt_active = [false; N];
    }

    /// A sensor that drifted reads lower at rest than at power-up, but no lower at the bottom (its
    /// output saturates there): measured from the new rest, its travel is shorter by the drift and
    /// the key would never reach full depth. Takes that drift off its travel, until power-off (the
    /// sensor recovers then) or a travel calibration.
    fn compensate_drift(&mut self) {
        self.shrunk = 0;
        for i in 0..N {
            let drop = self.rest_ref[i].saturating_sub(self.base[i]);
            let travel = self.travel[i];
            // Below ~4 % it is ordinary drift.
            self.shrink[i] = if drop > travel / 25 { drop.min(travel / 2) } else { 0 };
            if self.shrink[i] > 0 {
                self.shrunk = self.shrunk.saturating_add(1);
            }
        }
    }

    /// The rest baseline has been measured (first scans after boot).
    pub fn baseline_ready(&self) -> bool {
        self.calib >= CALIB_SCANS
    }

    /// Key `i` was held down while the baseline was measured: its "rest" reading is well below
    /// the typical one. The baseline then corrects itself once the key is released.
    pub fn held_at_boot(&self, i: usize) -> bool {
        let mut b = self.base;
        b.sort_unstable();
        let median = b[N / 2];
        (self.base[i] as u32) + (KEYS[i].travel as u32) / 2 < median as u32
    }

    pub fn is_calibrating(&self) -> bool {
        self.calibrating
    }

    /// Bitmap (11 bytes) of keys that have bottomed out during calibration.
    pub fn calibration_progress(&self) -> [u8; 11] {
        let mut b = [0u8; 11];
        for i in 0..N {
            if self.calib_max[i] >= KEYS[i].travel * 8 / 10 {
                b[i / 8] |= 1 << (i % 8);
            }
        }
        b
    }

    /// Starts a scan. Keys are processed as their positions arrive (`process_ready`, during SPI
    /// idle time) and the rest at the end (`finish_scan`).
    pub fn begin_scan(&mut self) {
        self.cursor = 0;
        self.track_tick = self.track_tick.wrapping_add(1);
    }

    /// Processes at most one key whose position has been read (`ready` complete positions).
    /// Shorter than one SPI frame.
    #[inline]
    pub fn process_ready(&mut self, frame: &Frame, ready: usize) {
        if (self.cursor as usize) < N && (self.cursor as usize) < KEYS_READY[ready.min(POSITIONS)] as usize {
            let i = KEYS_BY_POS[self.cursor as usize] as usize;
            self.cursor += 1;
            self.process_key(frame, i);
        }
    }

    /// Processes the remaining keys and ends the scan.
    pub fn finish_scan(&mut self, frame: &Frame) {
        while (self.cursor as usize) < N {
            let i = KEYS_BY_POS[self.cursor as usize] as usize;
            self.cursor += 1;
            self.process_key(frame, i);
        }
        if self.calib < CALIB_SCANS {
            self.calib += 1;
            if self.calib == CALIB_SCANS {
                for i in 0..N {
                    self.base[i] = (self.acc[i] / CALIB_SCANS) as u16;
                }
                if self.remeasuring {
                    self.compensate_drift();
                } else {
                    self.rest_ref = self.base;
                }
                self.remeasuring = false;
            }
        }
    }

    fn process_key(&mut self, frame: &Frame, i: usize) {
        let flat = frame.as_flattened().as_flattened();
        let v = flat[FRAME_INDEX[i] as usize] as i32;
        self.reading[i] = v as u16;
        if self.calib < CALIB_SCANS {
            self.acc[i] += v as u32;
            return;
        }
        let track = self.track_tick & 63 == 0;
        let base = self.base[i] as i32;
        let travel = self.travel[i].saturating_sub(self.shrink[i]).max(100) as u32;
        if self.scale_for[i] != travel as u16 {
            let span = travel.saturating_sub(DEADZONE).max(1);
            self.scale[i] = ((FULL as u32) << 16) / span;
            self.scale_for[i] = travel as u16;
        }
        let raw = (base - v).max(0) as u32;
        // At most one scan of latency, but removes single-sample noise.
        self.filt[i] = (self.filt[i] + raw * 16) / 2;
        let smooth = self.filt[i] / 16;
        if self.calibrating && smooth as u16 > self.calib_max[i] {
            self.calib_max[i] = smooth as u16;
        }
        let d = ((smooth.saturating_sub(DEADZONE) * self.scale[i]) >> 16).min(FULL as u32) as u16;
        self.depth[i] = d;
        let p = self.step(i, d);
        self.pressed[i] = p;
        // Track the rest baseline.
        if track && !p && !self.hold_base {
            if v > base {
                self.base[i] = (base + ((v - base) / 8).max(1)) as u16;
                // A key held during `measure_rest`, now released: its rest was not that low.
                self.shrink[i] = self.shrink[i].min(self.rest_ref[i].saturating_sub(self.base[i]));
            } else if raw > 0 && raw < travel / 20 {
                self.base[i] = (base - 1) as u16;
            }
        }
    }

    /// Per-key state machine: fixed actuation or Rapid Trigger.
    fn step(&mut self, i: usize, d: u16) -> bool {
        let s = self.settings[i];
        let act = s.actuation as u16;
        let pressed = self.pressed[i];
        if s.flags & RT == 0 {
            self.rt_active[i] = false;
            return if pressed { d + HYST > act } else { d >= act };
        }
        let continuous = s.flags & RT_CONTINUOUS != 0;
        if !self.rt_active[i] {
            // First trigger at the actuation point.
            if d >= act {
                self.rt_active[i] = true;
                self.extreme[i] = d;
                return true;
            }
            return false;
        }
        // Near rest: disarm and release.
        let reset = if continuous { 3 } else { act.saturating_sub(HYST) };
        if d <= reset {
            self.rt_active[i] = false;
            return false;
        }
        if pressed {
            if d > self.extreme[i] {
                self.extreme[i] = d;
            }
            if d + s.rt_release as u16 <= self.extreme[i] {
                self.extreme[i] = d;
                return false;
            }
            true
        } else {
            if d < self.extreme[i] {
                self.extreme[i] = d;
            }
            if d >= self.extreme[i] + s.rt_press as u16 {
                self.extreme[i] = d;
                return true;
            }
            false
        }
    }
}
