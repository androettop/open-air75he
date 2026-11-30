//! Macros and routines live in a RAM image (`IMAGE`), loaded from flash at boot or decrypted on
//! unlock, and written back to flash when the host saves one. Both modules read slots only
//! through `slot()`, so playback never touches flash and works the same when encrypted.
//!
//! Flash: macros `0x0803_9800..0x0803_D800` (32 slots), routines `0x0803_8000..0x0803_9000`
//! (8 slots), 512 B per slot, 4 per sector. An erased slot (all `FF`) is empty. When encryption
//! is on, a stored slot is `[nonce × 2 words, AES-256-CTR(plain words 0..126)]`; the plain slot's
//! last two words are unused, so it fits.

use aes::cipher::{KeyIvInit, StreamCipher};

use crate::safety;

pub const SLOT_WORDS: usize = 128;
const SLOTS_PER_SECTOR: usize = 4;
pub const MACRO_SLOTS: usize = 32;
pub const ROUTINE_SLOTS: usize = 8;
const SLOTS: usize = MACRO_SLOTS + ROUTINE_SLOTS;
/// Plain words that are encrypted (the rest of the slot holds the nonce).
const SEALED_WORDS: usize = SLOT_WORDS - 2;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Region {
    Macros,
    Routines,
}

impl Region {
    fn base(self) -> u32 {
        match self {
            Region::Macros => 0x0803_9800,
            Region::Routines => 0x0803_8000,
        }
    }
    fn slots(self) -> usize {
        match self {
            Region::Macros => MACRO_SLOTS,
            Region::Routines => ROUTINE_SLOTS,
        }
    }
    fn first(self) -> usize {
        match self {
            Region::Macros => 0,
            Region::Routines => MACRO_SLOTS,
        }
    }
}

type Slot = [u32; SLOT_WORDS];
const EMPTY: Slot = [0xFFFF_FFFF; SLOT_WORDS];

/// Zero-initialised (.bss, not 20 KB of flash): never read before `load` or `wipe` fills it.
static mut IMAGE: [Slot; SLOTS] = [[0; SLOT_WORDS]; SLOTS];

/// Whether the slots can be used: false while encrypted data is locked, and in safe mode.
static mut AVAILABLE: bool = false;
static mut KEY: Option<[u8; 32]> = None;
/// Nonce parts: a counter bumped at each unlock (persisted by `security`), and writes since.
static mut SESSION: u32 = 0;
static mut SEQ: u32 = 0;

type Cipher = ctr::Ctr32BE<aes::Aes256>;

fn flash_word(addr: u32) -> u32 {
    unsafe { core::ptr::read_volatile(addr as *const u32) }
}

fn flash_addr(region: Region, slot: usize) -> u32 {
    region.base() + (slot * SLOT_WORDS * 4) as u32
}

#[allow(static_mut_refs)]
fn image(region: Region, slot: usize) -> &'static mut Slot {
    unsafe { &mut IMAGE[region.first() + slot.min(region.slots() - 1)] }
}

/// A slot's words (all `FF` = empty) — empty while unavailable.
#[allow(static_mut_refs)]
pub fn slot(region: Region, slot: usize) -> &'static Slot {
    if !available() || slot >= region.slots() {
        return &EMPTY;
    }
    image(region, slot)
}

pub fn available() -> bool {
    unsafe { AVAILABLE }
}

pub fn encrypted() -> bool {
    unsafe { (*core::ptr::addr_of!(KEY)).is_some() }
}

fn keystream(key: &[u8; 32], nonce: [u32; 2], index: usize, words: &mut [u32]) {
    let mut iv = [0u8; 16];
    iv[0..4].copy_from_slice(&nonce[0].to_le_bytes());
    iv[4..8].copy_from_slice(&nonce[1].to_le_bytes());
    iv[8..12].copy_from_slice(&(index as u32).to_le_bytes());
    let mut c = Cipher::new(key.into(), &iv.into());
    for w in words.iter_mut() {
        let mut b = w.to_le_bytes();
        c.apply_keystream(&mut b);
        *w = u32::from_le_bytes(b);
    }
}

/// The flash form of a plain slot (encrypted with a fresh nonce when a key is set).
fn seal(plain: &Slot, index: usize) -> Slot {
    if plain[0] == 0xFFFF_FFFF {
        return EMPTY;
    }
    let Some(key) = (unsafe { KEY }) else { return *plain };
    let nonce = unsafe {
        SEQ = SEQ.wrapping_add(1);
        [SESSION, SEQ]
    };
    let mut out = EMPTY;
    out[0] = nonce[0];
    out[1] = nonce[1];
    out[2..].copy_from_slice(&plain[..SEALED_WORDS]);
    keystream(&key, nonce, index, &mut out[2..]);
    out
}

/// The plain form of a slot read from flash.
fn open(stored: &Slot, index: usize, key: Option<&[u8; 32]>) -> Slot {
    if stored.iter().all(|&w| w == 0xFFFF_FFFF) {
        return EMPTY;
    }
    let Some(key) = key else { return *stored };
    let mut plain = EMPTY;
    plain[..SEALED_WORDS].copy_from_slice(&stored[2..]);
    keystream(key, [stored[0], stored[1]], index, &mut plain[..SEALED_WORDS]);
    plain
}

fn read_flash(region: Region, slot: usize) -> Slot {
    let a = flash_addr(region, slot);
    core::array::from_fn(|i| flash_word(a + 4 * i as u32))
}

/// Loads every slot from flash (decrypting with `key`) and makes them available.
#[inline(never)]
pub fn load(key: Option<[u8; 32]>, session: u32) {
    unsafe {
        KEY = key;
        SESSION = session;
        SEQ = 0;
    }
    for region in [Region::Macros, Region::Routines] {
        for s in 0..region.slots() {
            let stored = read_flash(region, s);
            *image(region, s) = open(&stored, region.first() + s, key.as_ref());
        }
    }
    unsafe { AVAILABLE = true };
}

/// Forgets the key and the decrypted data.
#[allow(static_mut_refs)]
pub fn lock() {
    unsafe {
        AVAILABLE = false;
        KEY = None;
        for s in IMAGE.iter_mut() {
            *s = EMPTY;
        }
    }
}

/// Makes the slots unusable without touching them (safe mode).
pub fn disable() {
    unsafe { AVAILABLE = false };
}

/// Rewrites one sector from the image (sealing each slot) — or, with `keep`, keeps the other
/// slots' stored words as they are and only reseals `only`.
fn write_sector(region: Region, first: usize, only: Option<usize>) {
    let mut buf = [0xFFFF_FFFFu32; SLOT_WORDS * SLOTS_PER_SECTOR];
    for k in 0..SLOTS_PER_SECTOR {
        let s = first + k;
        let dst = &mut buf[k * SLOT_WORDS..(k + 1) * SLOT_WORDS];
        let words = match only {
            Some(o) if o != s => read_flash(region, s),
            _ => seal(image(region, s), region.first() + s),
        };
        dst.copy_from_slice(&words);
    }
    let addr = flash_addr(region, first);
    cortex_m::interrupt::free(|_| {
        safety::erase_sector(addr);
        safety::program_words(addr, &buf);
    });
}

/// Stores a slot: updates the image and rewrites its sector. Refused while unavailable.
#[inline(never)]
pub fn write(region: Region, slot: usize, plain: &Slot) -> bool {
    if !available() || slot >= region.slots() {
        return false;
    }
    *image(region, slot) = *plain;
    write_sector(region, slot - slot % SLOTS_PER_SECTOR, Some(slot));
    true
}

/// Rewrites every sector from the image with `key` (None: plain): turning encryption on or off.
#[inline(never)]
pub fn reseal_all(key: Option<[u8; 32]>, session: u32) {
    unsafe {
        KEY = key;
        SESSION = session;
        SEQ = 0;
    }
    for region in [Region::Macros, Region::Routines] {
        for first in (0..region.slots()).step_by(SLOTS_PER_SECTOR) {
            write_sector(region, first, None);
        }
    }
}

/// Erases every macro and routine (forgotten passphrase).
#[allow(static_mut_refs)]
pub fn wipe() {
    unsafe {
        KEY = None;
        for s in IMAGE.iter_mut() {
            *s = EMPTY;
        }
        AVAILABLE = true;
    }
    for region in [Region::Macros, Region::Routines] {
        for first in (0..region.slots()).step_by(SLOTS_PER_SECTOR) {
            cortex_m::interrupt::free(|_| safety::erase_sector(flash_addr(region, first)));
        }
    }
}
