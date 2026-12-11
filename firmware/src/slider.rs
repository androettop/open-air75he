//! Touch sliders: a light swipe along a run of keys of a row (the number row, say) sends a key for
//! every step the finger moves (by default one key; `spacing`), one key for each direction (volume
//! up / down, brightness…).
//!
//! The finger is where the pressure is: the depth-weighted centre of the run's keys, which moves
//! smoothly from key to key even when they barely go in (a few hundredths of a millimetre). A swipe
//! only counts while none of its keys is pressed (past its actuation point): typing on those keys
//! works as always, and a swipe pressed that deep types instead.

use crate::keycodes as kc;
use crate::matrix::{Matrix, N};

pub const SLIDERS: usize = 4;
/// Stored size: first key, last key, forward keycode, back keycode, spacing.
pub const SLIDER_LEN: usize = 7;
/// Finger movement per step, in 1/16 keys: from a quarter of a key to four keys (default one).
const SPACING_MIN: u8 = 4;
const SPACING_MAX: u8 = 64;
const SPACING_DEFAULT: u8 = 16;
/// Keys of a run, at most (a row of the Air75 HE).
const MAX_RUN: usize = 16;
/// The run counts as touched from this total depth (travel units, ≈0.014 mm each).
const TOUCH: u32 = 2;
/// Untouched this long (ms) ends a swipe.
const LIFT_MS: u32 = 40;
/// Steps waiting to be sent, at most (a fast swipe sends them one per report).
const MAX_PENDING: i8 = 64;

/// A slider: keys `first..=last` (one row, left to right) and what a step towards each end sends.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct SliderConf {
    pub first: u8,
    pub last: u8,
    /// Sent per key moved towards `last` (right).
    pub forward: u16,
    /// Sent per key moved towards `first` (left).
    pub back: u16,
    /// Finger movement per step, in 1/16 keys.
    pub spacing: u8,
}

impl SliderConf {
    pub const NONE: Self = Self { first: 0xFF, last: 0xFF, forward: kc::NO, back: kc::NO, spacing: SPACING_DEFAULT };

    /// The run of keys, if this slider is in use.
    fn run(&self) -> Option<(usize, usize)> {
        let (a, b) = (self.first as usize, self.last as usize);
        (a < b && b < N && b - a < MAX_RUN).then_some((a, b))
    }

    pub fn sanitized(self) -> Self {
        if self.run().is_none() {
            return Self::NONE;
        }
        let spacing = if (SPACING_MIN..=SPACING_MAX).contains(&self.spacing) { self.spacing } else { SPACING_DEFAULT };
        Self { forward: kc::bindable(self.forward), back: kc::bindable(self.back), spacing, ..self }
    }

    pub fn to_bytes(self) -> [u8; SLIDER_LEN] {
        let [f0, f1] = self.forward.to_le_bytes();
        let [b0, b1] = self.back.to_le_bytes();
        [self.first, self.last, f0, f1, b0, b1, self.spacing]
    }

    pub fn from_bytes(b: &[u8]) -> Self {
        Self { first: b[0], last: b[1], forward: u16::from_le_bytes([b[2], b[3]]), back: u16::from_le_bytes([b[4], b[5]]), spacing: b[6] }.sanitized()
    }
}

#[derive(Clone, Copy)]
struct Track {
    touching: bool,
    /// One of its keys was pressed during this touch: it is typing, not a swipe.
    typing: bool,
    /// Where the last step was sent from (position in the run, in 1/256 keys).
    anchor: i32,
    /// Last time the run was touched.
    touched_at: u32,
}

const IDLE: Track = Track { touching: false, typing: false, anchor: 0, touched_at: 0 };

pub struct Sliders {
    track: [Track; SLIDERS],
    /// Steps to send: positive forward, negative back.
    pending: [i8; SLIDERS],
}

impl Sliders {
    pub const fn new() -> Self {
        Self { track: [IDLE; SLIDERS], pending: [0; SLIDERS] }
    }

    /// Follows the finger on every slider (after each scan).
    pub fn update(&mut self, conf: &[SliderConf; SLIDERS], m: &Matrix, ms: u32) {
        for ((c, t), pending) in conf.iter().zip(self.track.iter_mut()).zip(self.pending.iter_mut()) {
            let Some((a, b)) = c.run() else {
                *t = IDLE;
                *pending = 0;
                continue;
            };
            let (mut sum, mut weighted, mut pressed) = (0u32, 0u32, false);
            for (j, i) in (a..=b).enumerate() {
                let d = m.depth(i) as u32;
                sum += d;
                weighted += d * j as u32;
                pressed |= m.is_pressed(i);
            }
            if sum < TOUCH {
                if t.touching && ms.wrapping_sub(t.touched_at) > LIFT_MS {
                    *t = IDLE;
                }
                continue;
            }
            t.touched_at = ms;
            t.typing |= pressed;
            let at = ((weighted << 8) / sum) as i32;
            if !t.touching {
                t.touching = true;
                t.anchor = at;
                continue;
            }
            if t.typing {
                // Whatever it queued is not a swipe either.
                *pending = 0;
                continue;
            }
            // One step for every `spacing` moved since the last one.
            let step = c.spacing as i32 * 16;
            while at - t.anchor >= step {
                t.anchor += step;
                *pending = (*pending + 1).min(MAX_PENDING);
            }
            while t.anchor - at >= step {
                t.anchor -= step;
                *pending = (*pending - 1).max(-MAX_PENDING);
            }
        }
    }

    /// The next key a slider sends, if any (one per call).
    pub fn next(&mut self, conf: &[SliderConf; SLIDERS]) -> Option<u16> {
        for (c, pending) in conf.iter().zip(self.pending.iter_mut()) {
            if *pending > 0 {
                *pending -= 1;
                return Some(c.forward).filter(|&k| k != kc::NO);
            }
            if *pending < 0 {
                *pending += 1;
                return Some(c.back).filter(|&k| k != kc::NO);
            }
        }
        None
    }
}
