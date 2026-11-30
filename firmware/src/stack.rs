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

/// Size of the no-access region the MPU keeps between the statics and the stack.
const GUARD: usize = 32;

fn guard_base() -> usize {
    (bottom() + GUARD - 1) & !(GUARD - 1)
}

/// Makes the `GUARD` bytes right above the statics inaccessible: a stack overflow then faults
/// (and the fault handler restarts into the bootloader, or the core stops) instead of silently
/// overwriting data. Call once, after `paint`.
pub fn guard(mpu: &mut cortex_m::peripheral::MPU) {
    unsafe {
        mpu.rnr.write(0);
        mpu.rbar.write(guard_base() as u32);
        // XN, no access (AP 000), 32 bytes (SIZE 4), enabled.
        mpu.rasr.write((1 << 28) | (4 << 1) | 1);
        // Enable, with the default memory map for everything else (PRIVDEFENA).
        mpu.ctrl.write((1 << 2) | 1);
    }
    cortex_m::asm::dsb();
    cortex_m::asm::isb();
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
    // Start above the guard (reading it would fault).
    let mut a = guard_base() + GUARD;
    let start = a;
    while unsafe { read_volatile(a as *const u32) } == PAINT {
        a += 4;
    }
    (a - start) as u32
}
