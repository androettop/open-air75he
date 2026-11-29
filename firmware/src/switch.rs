//! 3-position mode switch on PC8/PC9 (inputs with pull-up): left = 11 → M1, centre = 10 → M2,
//! right = 01 → M3. `00` only appears mid-transition and is ignored.

use core::ptr::{read_volatile, write_volatile};

const GPIOC: u32 = 0x4002_0800;
const CFGR: u32 = 0x00;
const PULL: u32 = 0x0C;
const IDT: u32 = 0x10;
const DEBOUNCE_MS: u32 = 20;

pub struct Switch {
    stable: u8,
    candidate: u8,
    since: u32,
}

fn modify(addr: u32, f: impl FnOnce(u32) -> u32) {
    unsafe { write_volatile(addr as *mut u32, f(read_volatile(addr as *const u32))) }
}

fn raw() -> Option<u8> {
    let v = unsafe { read_volatile((GPIOC + IDT) as *const u32) };
    match ((v >> 8) & 1, (v >> 9) & 1) {
        (1, 1) => Some(0),
        (1, 0) => Some(1),
        (0, 1) => Some(2),
        _ => None,
    }
}

impl Switch {
    pub fn init() -> Self {
        // PC8/PC9: input (00) with pull-up (01). GPIOC clock is enabled by sensors::init().
        modify(GPIOC + CFGR, |v| v & !(0b1111 << 16));
        modify(GPIOC + PULL, |v| (v & !(0b1111 << 16)) | (0b0101 << 16));
        cortex_m::asm::delay(10_000);
        let p = raw().unwrap_or(0);
        Self { stable: p, candidate: p, since: 0 }
    }

    /// Debounced position (0, 1 or 2).
    pub fn position(&self) -> u8 {
        self.stable
    }

    /// Returns `Some(position)` when the debounced position changes.
    pub fn poll(&mut self, ms: u32) -> Option<u8> {
        let p = raw()?;
        if p != self.candidate {
            self.candidate = p;
            self.since = ms;
        } else if p != self.stable && ms.wrapping_sub(self.since) >= DEBOUNCE_MS {
            self.stable = p;
            return Some(p);
        }
        None
    }
}
