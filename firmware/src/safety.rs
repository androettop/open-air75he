//! Bootloader fallback. At boot the bootloader reads bit0 of the byte at `0x08020800`: 1 stays in
//! update mode (19f5:6f10), 0 jumps to the app. Erasing that sector sets it to 1.

use core::ptr::{read_volatile, write_volatile};

const FLASH_UNLOCK: *mut u32 = 0x4002_3C04 as *mut u32;
/// bit0 OBF (busy), bit2 PRGMERR, bit4 EPPERR, bit5 ODF (write 1 to clear).
const FLASH_STS: *mut u32 = 0x4002_3C0C as *mut u32;
const FLASH_CTRL: *mut u32 = 0x4002_3C10 as *mut u32;
const FLASH_ADDR: *mut u32 = 0x4002_3C14 as *mut u32;

const STS_OBF: u32 = 1 << 0;
const STS_CLEAR: u32 = (1 << 2) | (1 << 4) | (1 << 5);
const CTRL_FPRGM: u32 = 1 << 0;
const CTRL_SECERS: u32 = 1 << 1;
const CTRL_ERSTR: u32 = 1 << 6;
const CTRL_OPLK: u32 = 1 << 7;

/// Config sector read by the bootloader.
pub const CFG_SECTOR: u32 = 0x0802_0800;
/// Last flash sector: the bootloader keeps its "application valid" marker here (`BC FA` at
/// `0x0803_F802`, written by IAP). Without it the bootloader stays in update mode, so the firmware
/// never erases or writes this sector.
pub const BOOT_MARKER_SECTOR: u32 = 0x0803_F800;

/// Identity block and flag sector, handled only by `arm`/`disarm` (and IAP).
const BOOT_BLOCKS: core::ops::Range<u32> = 0x0802_0000..0x0802_1000;

/// Flash the firmware may erase or program: above the bootloader, outside the bootloader's identity
/// and flag sectors, and below its marker sector.
fn writable(addr: u32) -> bool {
    (0x0800_5000..BOOT_MARKER_SECTOR).contains(&addr) && !BOOT_BLOCKS.contains(&addr)
}
/// Config byte 0 with the IAP bit cleared.
pub const CFG_BOOT_APP: u8 = 0x50;

#[inline(always)]
unsafe fn wait_idle() {
    // Generous bound: a sector erase takes tens of ms.
    let mut n: u32 = 0x4000_0000;
    while read_volatile(FLASH_STS) & STS_OBF != 0 && n != 0 {
        n -= 1;
    }
}

#[inline(always)]
unsafe fn unlock() {
    if read_volatile(FLASH_CTRL) & CTRL_OPLK != 0 {
        write_volatile(FLASH_UNLOCK, 0x4567_0123);
        write_volatile(FLASH_UNLOCK, 0xCDEF_89AB);
    }
}

/// Erases the config sector so the next boot stays in the bootloader.
#[inline(never)]
pub fn arm() {
    unsafe {
        wait_idle();
        unlock();
        write_volatile(FLASH_STS, STS_CLEAR);
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) | CTRL_SECERS);
        write_volatile(FLASH_ADDR, CFG_SECTOR);
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) | CTRL_ERSTR);
        wait_idle();
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) & !CTRL_SECERS);
    }
}

/// Clears the IAP bit so the next boot runs the app. If this fails the bit stays set, which is
/// the safe outcome.
#[inline(never)]
#[allow(dead_code)]
pub fn disarm() {
    unsafe {
        wait_idle();
        unlock();
        write_volatile(FLASH_STS, STS_CLEAR);
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) | CTRL_FPRGM);
        write_volatile(CFG_SECTOR as *mut u8, CFG_BOOT_APP);
        wait_idle();
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) & !CTRL_FPRGM);
    }
}

/// Arms and resets into the bootloader.
pub fn enter_bootloader() -> ! {
    cortex_m::interrupt::disable();
    arm();
    cortex_m::peripheral::SCB::sys_reset();
}

/// Erases a 2 KB sector. Refuses the bootloader (< 0x0800_5000) and its marker sector.
#[allow(dead_code)]
pub fn erase_sector(addr: u32) {
    if !writable(addr) {
        return;
    }
    unsafe {
        wait_idle();
        unlock();
        write_volatile(FLASH_STS, STS_CLEAR);
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) | CTRL_SECERS);
        write_volatile(FLASH_ADDR, addr);
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) | CTRL_ERSTR);
        wait_idle();
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) & !CTRL_SECERS);
    }
}

/// Programs 32-bit words into an already erased area.
#[allow(dead_code)]
pub fn program_words(addr: u32, words: &[u32]) {
    if words.is_empty() || !writable(addr) || !writable(addr + 4 * words.len() as u32 - 1) {
        return;
    }
    unsafe {
        wait_idle();
        unlock();
        write_volatile(FLASH_STS, STS_CLEAR);
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) | CTRL_FPRGM);
        for (i, w) in words.iter().enumerate() {
            write_volatile((addr + 4 * i as u32) as *mut u32, *w);
            wait_idle();
        }
        write_volatile(FLASH_CTRL, read_volatile(FLASH_CTRL) & !CTRL_FPRGM);
    }
}
