//! AT32F405 clock: HEXT 12 MHz -> PLL -> 216 MHz.
//!
//! PLL: 12 MHz / ms(1) * ns(72) = 864 MHz VCO; / fp(4) = 216 MHz sclk; / fu(18) = 48 MHz USB.

use core::ptr::{read_volatile, write_volatile};

const CRM: u32 = 0x4002_3800;
const CRM_CTRL: *mut u32 = CRM as *mut u32;
const CRM_PLLCFG: *mut u32 = (CRM + 0x04) as *mut u32;
const CRM_CFG: *mut u32 = (CRM + 0x08) as *mut u32;
const CRM_AHBEN1: *mut u32 = (CRM + 0x30) as *mut u32;
const CRM_AHBRST1: *mut u32 = (CRM + 0x10) as *mut u32;
const CRM_APB1EN: *mut u32 = (CRM + 0x40) as *mut u32;
const CRM_MISC2: *mut u32 = (CRM + 0xA4) as *mut u32;
const FLASH_PSR: *mut u32 = 0x4002_3C00 as *mut u32;
const PWC_LDOOV: *mut u32 = 0x4000_7010 as *mut u32;

pub const SYSCLK_HZ: u32 = 216_000_000;

unsafe fn modify(r: *mut u32, f: impl FnOnce(u32) -> u32) {
    write_volatile(r, f(read_volatile(r)));
}

unsafe fn auto_step(on: bool) {
    modify(CRM_MISC2, |v| (v & !(0b11 << 4)) | if on { 0b11 << 4 } else { 0 });
}

/// Bounded wait; returns false on timeout.
unsafe fn wait(mut cond: impl FnMut() -> bool) -> bool {
    for _ in 0..2_000_000u32 {
        if cond() {
            return true;
        }
    }
    false
}

/// Switches to 216 MHz. Returns false if the crystal or PLL fails to start (the system then
/// stays on HICK 8 MHz).
pub fn init_216mhz() -> bool {
    unsafe {
        // Flash wait states for 216 MHz.
        write_volatile(FLASH_PSR, 0x1F6);
        // PWC clock on, LDO to 1.3 V.
        modify(CRM_APB1EN, |v| v | (1 << 28));
        write_volatile(PWC_LDOOV, 0x13);
        // Let the LDO settle before raising the frequency.
        cortex_m::asm::delay(100_000);

        // HEXT (12 MHz crystal X1).
        modify(CRM_CTRL, |v| v | (1 << 16));
        if !wait(|| read_volatile(CRM_CTRL) & (1 << 17) != 0) {
            return false;
        }

        // PLL: source HEXT (bit30), ms=1, ns=72, fp=2 (div4), fu=5 (div18), PLLUEN (bit29).
        modify(CRM_PLLCFG, |v| {
            let v = v & !((0xF) | (0x1FF << 6) | (0xF << 16) | (0x7 << 20) | (1 << 29) | (1 << 30));
            v | 1 | (72 << 6) | (2 << 16) | (5 << 20) | (1 << 29) | (1 << 30)
        });
        modify(CRM_CTRL, |v| v | (1 << 24));
        if !wait(|| read_volatile(CRM_CTRL) & (1 << 25) != 0) {
            return false;
        }

        // AHB /1, APB2 /1, APB1 /2 (apb1div = 4).
        auto_step(true);
        modify(CRM_CFG, |v| v & !(0xF << 4));
        auto_step(false);
        modify(CRM_CFG, |v| (v & !(0x7 << 13)) & !(0x7 << 10) | (4 << 10));

        // System clock from PLL.
        auto_step(true);
        modify(CRM_CFG, |v| (v & !0b11) | 0b10);
        let ok = wait(|| (read_volatile(CRM_CFG) >> 2) & 0b11 == 0b10);
        auto_step(false);
        modify(CRM_MISC2, |v| v | (1 << 30) | 0xD);
        ok
    }
}

/// Enables and resets OTG_HS (AHB1 bit 29).
pub fn enable_otghs() {
    unsafe {
        modify(CRM_AHBEN1, |v| v | (1 << 29));
        modify(CRM_AHBRST1, |v| v | (1 << 29));
        modify(CRM_AHBRST1, |v| v & !(1 << 29));
    }
}
