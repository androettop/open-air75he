//! Stack high-water mark: at boot the free RAM between the end of `.bss` and the stack is filled
//! with a pattern; the deepest overwritten word tells how close the stack came to the statics.

use core::ptr::{addr_of, read_volatile, write_volatile};

const PAINT: u32 = 0xC0DE_C0DE;

extern "C" {
    static __ebss: u32;
}

fn bottom() -> usize {
    addr_of!(__ebss) as usize
}

/// Paints from the end of `.bss` up to just below the current stack pointer.
#[inline(never)]
pub fn paint() {
    let sp = cortex_m::register::msp::read() as usize;
    let mut a = (bottom() + 3) & !3;
    while a + 64 < sp {
        unsafe { write_volatile(a as *mut u32, PAINT) };
        a += 4;
    }
}

/// Bytes the stack never reached (free above `.bss`), at worst so far.
pub fn min_free() -> u32 {
    let mut a = (bottom() + 3) & !3;
    let start = a;
    while unsafe { read_volatile(a as *const u32) } == PAINT {
        a += 4;
    }
    (a - start) as u32
}
