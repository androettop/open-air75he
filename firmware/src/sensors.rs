//! Hall sensor readout: two external ADS795x-type ADCs (12-bit, 16 channels, manual mode; command
//! `0x1800 | ch << 7`, reply = channel in bits 15..12 and data in 11..0, 2 frames of latency).
//! ADC 0 on SPI1 (PA5/PA6/PA7), ADC 1 on SPI3 (PB3/PB4/PB5), shared chip-select on PC4, analog
//! mux select on PA0, PA1, PA3 (8 positions).

use core::ptr::{read_volatile, write_volatile};

pub const POSITIONS: usize = 8;
pub const CHANNELS: usize = 16;
pub const ADCS: usize = 2;

pub type Frame = [[[u16; CHANNELS]; POSITIONS]; ADCS];

const CRM: u32 = 0x4002_3800;
const GPIOA: u32 = 0x4002_0000;
const GPIOB: u32 = 0x4002_0400;
const GPIOC: u32 = 0x4002_0800;
const SPI1: u32 = 0x4001_3000;
const SPI3: u32 = 0x4000_3C00;

// GPIO offsets
const CFGR: u32 = 0x00;
const ODRVR: u32 = 0x08;
const PULL: u32 = 0x0C;
const ODT: u32 = 0x14;
const SCR: u32 = 0x18;
const MUXL: u32 = 0x20;
const MUXH: u32 = 0x24;
// SPI offsets
const CTRL1: u32 = 0x00;
const CTRL2: u32 = 0x04;
const STS: u32 = 0x08;
const DT: u32 = 0x0C;
const STS_RDBF: u32 = 1 << 0;
const SPIEN: u32 = 1 << 6;

#[inline(always)]
fn w(addr: u32, v: u32) {
    unsafe { write_volatile(addr as *mut u32, v) }
}
#[inline(always)]
fn r(addr: u32) -> u32 {
    unsafe { read_volatile(addr as *const u32) }
}

pub fn init() {
    // Clocks: GPIOA/B/C (AHB1 0x30 bits 0..2), SPI3 (APB1 0x40 bit 15), SPI1 (APB2 0x44 bit 12).
    w(CRM + 0x30, r(CRM + 0x30) | 0b111);
    w(CRM + 0x40, r(CRM + 0x40) | (1 << 15));
    w(CRM + 0x44, r(CRM + 0x44) | (1 << 12));

    // GPIOA: PA0..PA3, PA11, PA12 outputs (PA11/PA12 driven high); PA5..7 SPI1 (mux 5);
    // PA13/PA14 stay on SWD.
    w(GPIOA + ODT, 0x0000_1800);
    w(GPIOA + ODRVR, 0x0140_5455);
    w(GPIOA + PULL, 0x2400_5400);
    w(GPIOA + MUXL, 0x5550_0000);
    w(GPIOA + MUXH, 0x0000_0000);
    w(GPIOA + CFGR, 0x2940_A855);

    // GPIOB: PB3..PB5 SPI3 (mux 6).
    w(GPIOB + ODRVR, 0x0000_0540);
    w(GPIOB + PULL, 0x0000_0540);
    w(GPIOB + MUXL, 0x0066_6000);
    w(GPIOB + CFGR, (r(GPIOB + CFGR) & !(0x3F << 6)) | (0b10_10_10 << 6));

    // GPIOC: PC4 = chip-select (output, high).
    w(GPIOC + ODT, r(GPIOC + ODT) | (1 << 4));
    w(GPIOC + ODRVR, r(GPIOC + ODRVR) | (0b11 << 8));
    w(GPIOC + CFGR, (r(GPIOC + CFGR) & !(0b11 << 8)) | (0b01 << 8));

    // SPI: master, 16-bit, mode 0, software CS, 13.5 MHz on both (the ADC allows up to 20 MHz).
    // SPI1 is on APB2 (216 MHz) → /16; SPI3 on APB1 (108 MHz) → /8.
    w(SPI1 + CTRL1, 0x0B5C & !SPIEN);
    w(SPI1 + CTRL2, 0);
    w(SPI1 + CTRL1, 0x0B5C);
    w(SPI3 + CTRL1, 0x0B54 & !SPIEN);
    w(SPI3 + CTRL2, 0);
    w(SPI3 + CTRL1, 0x0B54);
    // Drain stale data.
    let _ = r(SPI1 + DT);
    let _ = r(SPI3 + DT);
}

#[inline(always)]
fn cs(high: bool) {
    w(GPIOC + SCR, if high { 1 << 4 } else { 1 << (4 + 16) });
}

#[inline(always)]
fn set_mux(pos: usize) {
    let b0 = pos & 1 != 0;
    let b1 = pos & 2 != 0;
    let b2 = pos & 4 != 0; // PA3
    let set = (b0 as u32) | ((b1 as u32) << 1) | ((b2 as u32) << 3);
    let reset = (!set) & 0b1011;
    w(GPIOA + SCR, set | (reset << 16));
}

/// One 16-bit frame to both ADCs at once; returns (ADC0 reply, ADC1 reply). `idle` runs while
/// SPI transmits (~1.2 µs) and must be shorter than that.
#[inline(always)]
fn xfer(cmd0: u16, cmd1: u16, idle: &mut impl FnMut()) -> (u16, u16) {
    cs(false);
    w(SPI1 + DT, cmd0 as u32);
    w(SPI3 + DT, cmd1 as u32);
    idle();
    let mut n = 0u32;
    while (r(SPI1 + STS) & STS_RDBF == 0 || r(SPI3 + STS) & STS_RDBF == 0) && n < 10_000 {
        n += 1;
    }
    let a = r(SPI1 + DT) as u16;
    let b = r(SPI3 + DT) as u16;
    cs(true);
    (a, b)
}

#[inline(always)]
fn cmd(ch: usize) -> u16 {
    0x1800 | ((ch as u16 & 0xF) << 7)
}

/// Scans the first `npos` positions × 16 channels of both ADCs. Keys sit on positions 0..4.
#[cfg(feature = "scanner")]
pub fn scan(frame: &mut Frame, npos: usize) {
    scan_with(frame, npos, |_, _| {});
}

/// Like `scan`, but calls `idle(frame, positions read so far)` during every SPI wait.
pub fn scan_with(frame: &mut Frame, npos: usize, mut idle: impl FnMut(&Frame, usize)) {
    for pos in 0..npos.min(POSITIONS) {
        set_mux(pos);
        // Mux and sensor settling (~3 µs at 216 MHz).
        cortex_m::asm::delay(700);
        // Only channels with a key (per ADC, in parallel), plus 2 padding frames for ADC latency.
        let (l0, l1) = (&USED[0][pos], &USED[1][pos]);
        let n = l0.len.max(l1.len) as usize;
        for i in 0..n + 2 {
            let c0 = l0.ch[i.min(l0.len as usize - 1)];
            let c1 = l1.ch[i.min(l1.len as usize - 1)];
            let (a, b) = xfer(cmd(c0 as usize), cmd(c1 as usize), &mut || idle(frame, pos));
            if i >= 2 {
                frame[0][pos][(a >> 12) as usize] = a & 0x0FFF;
                frame[1][pos][(b >> 12) as usize] = b & 0x0FFF;
            }
        }
    }
    set_mux(0);
}

/// Channels with a key for one ADC at one mux position.
#[derive(Clone, Copy)]
struct ChList {
    ch: [u8; CHANNELS],
    len: u8,
}

/// Used channels per ADC and position, derived from the keymap at compile time.
const USED: [[ChList; POSITIONS]; ADCS] = {
    let mut t = [[ChList { ch: [0; CHANNELS], len: 0 }; POSITIONS]; ADCS];
    let mut adc = 0;
    while adc < ADCS {
        let mut pos = 0;
        while pos < POSITIONS {
            let mut ch = 0;
            while ch < CHANNELS {
                let mut used = false;
                let mut i = 0;
                while i < crate::keymap::KEYS.len() {
                    let k = &crate::keymap::KEYS[i];
                    if k.adc as usize == adc && k.pos as usize == pos && k.ch as usize == ch {
                        used = true;
                    }
                    i += 1;
                }
                if used {
                    let l = &mut t[adc][pos];
                    l.ch[l.len as usize] = ch as u8;
                    l.len += 1;
                }
                ch += 1;
            }
            // Keep at least one channel so the list is never empty.
            if t[adc][pos].len == 0 {
                t[adc][pos].len = 1;
            }
            pos += 1;
        }
        adc += 1;
    }
    t
};
