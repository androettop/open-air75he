//! Macros: 32 slots of 512 B in 8 flash sectors (`0x0803_9800..0x0803_D800`), played straight
//! from flash. A slot is `[MAGIC, meta, name × 3 words, crc, step × MAX_STEPS]`; an erased or
//! invalid slot is an empty macro.
//!
//! A step is one word: `kind << 24 | arg`. Key steps (`DOWN`, `UP`, `TAP`) carry a 16-bit keycode
//! (HID key, media key or mouse button); `WAIT` carries milliseconds. With a fixed delay, recorded
//! waits are ignored and the fixed delay follows every key step.
//!
//! The player changes at most one key per call and only runs once the previous report has been
//! sent, so every press and release reaches the host in order.

use crate::keycodes::{self as kc, Kind};
use crate::safety;

pub const MACROS: usize = 32;
pub const MAX_STEPS: usize = 120;
pub const NAME_LEN: usize = 12;

const BASE: u32 = 0x0803_9800;
const SLOT_WORDS: usize = 128;
const SLOTS_PER_SECTOR: usize = 4;
const HEADER_WORDS: usize = 6;
const MAGIC: u32 = 0x434D_3741; // "A7MC"
const _: () = assert!(HEADER_WORDS + MAX_STEPS <= SLOT_WORDS);
const _: () = assert!(BASE + (MACROS / SLOTS_PER_SECTOR) as u32 * 0x800 <= 0x0803_D800);

pub const STEP_DOWN: u8 = 1;
pub const STEP_UP: u8 = 2;
pub const STEP_TAP: u8 = 3;
pub const STEP_WAIT: u8 = 4;

/// Play once, repeat while the key is held, or repeat until pressed again.
#[allow(dead_code)]
pub const REPEAT_ONCE: u8 = 0;
pub const REPEAT_HOLD: u8 = 1;
pub const REPEAT_TOGGLE: u8 = 2;

/// Keys a macro can hold at once.
const MAX_HELD: usize = 8;

#[derive(Clone, Copy, Default)]
pub struct Header {
    pub steps: u8,
    pub repeat: u8,
    /// Fixed delay after every key step (ms); 0 = use the recorded waits.
    pub fixed_delay: u16,
    pub name: [u8; NAME_LEN],
}

impl Header {
    fn meta(&self) -> u32 {
        self.steps as u32 | (self.repeat as u32) << 8 | (self.fixed_delay as u32) << 16
    }

    fn from_meta(meta: u32, name: [u8; NAME_LEN]) -> Self {
        Self { steps: (meta as u8).min(MAX_STEPS as u8), repeat: ((meta >> 8) as u8).min(REPEAT_TOGGLE), fixed_delay: (meta >> 16) as u16, name }
    }
}

pub const fn step(kind: u8, arg: u32) -> u32 {
    (kind as u32) << 24 | (arg & 0x00FF_FFFF)
}

/// Codes a macro step may press: HID keys, media keys and mouse buttons.
pub fn playable(code: u16) -> bool {
    match kc::classify(code) {
        Kind::Hid(_) | Kind::Consumer(_) => true,
        Kind::Mouse(n) => n < 5,
        _ => false,
    }
}

fn slot_addr(slot: usize) -> u32 {
    BASE + (slot * SLOT_WORDS * 4) as u32
}

fn word(addr: u32) -> u32 {
    unsafe { core::ptr::read_volatile(addr as *const u32) }
}

fn crc(meta: u32, name: &[u32; 3], steps: &[u32]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    let mut feed = |w: u32| {
        for b in w.to_le_bytes() {
            c ^= b as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
    };
    feed(meta);
    name.iter().for_each(|&w| feed(w));
    steps.iter().for_each(|&w| feed(w));
    !c
}

fn name_words(name: &[u8; NAME_LEN]) -> [u32; 3] {
    core::array::from_fn(|i| u32::from_le_bytes([name[4 * i], name[4 * i + 1], name[4 * i + 2], name[4 * i + 3]]))
}

/// Header of a stored macro, or `None` if the slot is empty or corrupt.
pub fn header(slot: usize) -> Option<Header> {
    if slot >= MACROS {
        return None;
    }
    let a = slot_addr(slot);
    if word(a) != MAGIC {
        return None;
    }
    let meta = word(a + 4);
    let nw = [word(a + 8), word(a + 12), word(a + 16)];
    let mut name = [0u8; NAME_LEN];
    for (i, w) in nw.iter().enumerate() {
        name[4 * i..4 * i + 4].copy_from_slice(&w.to_le_bytes());
    }
    let h = Header::from_meta(meta, name);
    let mut steps = [0u32; MAX_STEPS];
    for (i, s) in steps.iter_mut().enumerate().take(h.steps as usize) {
        *s = word(a + 4 * (HEADER_WORDS + i) as u32);
    }
    (crc(meta, &nw, &steps[..h.steps as usize]) == word(a + 20)).then_some(h)
}

/// Step `i` of a stored macro (no bounds check against the header).
pub fn step_at(slot: usize, i: usize) -> u32 {
    if slot >= MACROS || i >= MAX_STEPS {
        return 0;
    }
    word(slot_addr(slot) + 4 * (HEADER_WORDS + i) as u32)
}

/// A macro being uploaded by the host, written to flash on `commit`.
pub struct Staging {
    pub header: Header,
    pub steps: [u32; MAX_STEPS],
}

impl Staging {
    pub const fn new() -> Self {
        Self { header: Header { steps: 0, repeat: 0, fixed_delay: 0, name: [0; NAME_LEN] }, steps: [0; MAX_STEPS] }
    }

    /// Writes the staged macro to `slot` (`erase`: empties the slot). Rewrites the slot's sector,
    /// keeping the other three macros. Takes a few tens of ms with interrupts off.
    #[inline(never)]
    pub fn commit(&self, slot: usize, erase: bool) {
        if slot >= MACROS {
            return;
        }
        let first = slot - slot % SLOTS_PER_SECTOR;
        let sector = slot_addr(first);
        let mut buf = [0xFFFF_FFFFu32; SLOT_WORDS * SLOTS_PER_SECTOR];
        for (i, w) in buf.iter_mut().enumerate() {
            *w = word(sector + 4 * i as u32);
        }
        let off = (slot - first) * SLOT_WORDS;
        let dst = &mut buf[off..off + SLOT_WORDS];
        dst.fill(0xFFFF_FFFF);
        if !erase {
            let h = &self.header;
            let n = (h.steps as usize).min(MAX_STEPS);
            let nw = name_words(&h.name);
            dst[0] = MAGIC;
            dst[1] = h.meta();
            dst[2..5].copy_from_slice(&nw);
            dst[5] = crc(h.meta(), &nw, &self.steps[..n]);
            dst[HEADER_WORDS..HEADER_WORDS + n].copy_from_slice(&self.steps[..n]);
        }
        cortex_m::interrupt::free(|_| {
            safety::erase_sector(sector);
            safety::program_words(sector, &buf);
        });
    }
}

/// Records key presses and releases as macro steps (with the waits between them).
pub struct Recorder {
    pub active: bool,
    pub steps: [u32; MAX_STEPS],
    pub count: usize,
    last_ms: Option<u32>,
}

impl Recorder {
    pub const fn new() -> Self {
        Self { active: false, steps: [0; MAX_STEPS], count: 0, last_ms: None }
    }

    pub fn start(&mut self) {
        self.active = true;
        self.count = 0;
        self.last_ms = None;
    }

    pub fn stop(&mut self) {
        self.active = false;
    }

    fn push(&mut self, s: u32) {
        if self.count < MAX_STEPS {
            self.steps[self.count] = s;
            self.count += 1;
        }
        if self.count >= MAX_STEPS {
            self.active = false;
        }
    }

    /// A key went down (`down`) or up. Ignored unless recording and the code is playable.
    pub fn key(&mut self, code: u16, down: bool, ms: u32) {
        if !self.active || !playable(code) {
            return;
        }
        // Room for the wait and the key step, or nothing.
        if let Some(last) = self.last_ms {
            if self.count + 2 > MAX_STEPS {
                self.active = false;
                return;
            }
            let gap = ms.wrapping_sub(last).min(0x00FF_FFFF);
            if gap > 0 {
                self.push(step(STEP_WAIT, gap));
            }
        }
        self.last_ms = Some(ms);
        self.push(step(if down { STEP_DOWN } else { STEP_UP }, code as u32));
    }
}

/// Plays one macro at a time.
pub struct Player {
    slot: Option<u8>,
    header: Header,
    pc: usize,
    wait_until: Option<u32>,
    /// Key of a `TAP` step to release next.
    tap_up: Option<u16>,
    held: [u16; MAX_HELD],
    n_held: usize,
    /// The key that started it is still down (repeat while held).
    key_down: bool,
    /// Toggle macros: pressed again, stop at the end of this run.
    stop_after: bool,
}

impl Player {
    pub const fn new() -> Self {
        Self {
            slot: None,
            header: Header { steps: 0, repeat: 0, fixed_delay: 0, name: [0; NAME_LEN] },
            pc: 0,
            wait_until: None,
            tap_up: None,
            held: [0; MAX_HELD],
            n_held: 0,
            key_down: false,
            stop_after: false,
        }
    }

    pub fn playing(&self) -> Option<u8> {
        self.slot
    }

    /// Keys the macro is holding now.
    pub fn held(&self) -> &[u16] {
        &self.held[..self.n_held]
    }

    /// The macro key was pressed. Returns true if held keys were released (a report is needed).
    pub fn press(&mut self, slot: u8) -> bool {
        if self.slot == Some(slot) && self.header.repeat == REPEAT_TOGGLE {
            self.stop_after = true;
            return false;
        }
        let released = self.stop();
        let Some(h) = header(slot as usize) else { return released };
        if h.steps == 0 {
            return released;
        }
        *self = Self { slot: Some(slot), header: h, key_down: true, ..Self::new() };
        released
    }

    pub fn release(&mut self, slot: u8) {
        if self.slot == Some(slot) {
            self.key_down = false;
        }
    }

    /// Stops and releases everything; returns true if keys were held.
    pub fn stop(&mut self) -> bool {
        let had = self.n_held > 0;
        *self = Self::new();
        had
    }

    fn hold(&mut self, code: u16, down: bool) {
        if down {
            if self.n_held < MAX_HELD && !self.held().contains(&code) {
                self.held[self.n_held] = code;
                self.n_held += 1;
            }
        } else if let Some(i) = self.held().iter().position(|&c| c == code) {
            self.held.copy_within(i + 1..self.n_held, i);
            self.n_held -= 1;
        }
    }

    fn after_key(&mut self, ms: u32) {
        if self.header.fixed_delay > 0 {
            self.wait_until = Some(ms.wrapping_add(self.header.fixed_delay as u32));
        }
    }

    /// Advances the macro. Returns true if the held keys changed (send a report before calling
    /// again).
    pub fn step(&mut self, ms: u32) -> bool {
        let Some(slot) = self.slot else { return false };
        if let Some(t) = self.wait_until {
            if (ms.wrapping_sub(t) as i32) < 0 {
                return false;
            }
            self.wait_until = None;
        }
        if let Some(code) = self.tap_up.take() {
            self.hold(code, false);
            self.after_key(ms);
            return true;
        }
        // Waits and invalid steps don't change the report; bound the work per call.
        for _ in 0..16 {
            if self.pc >= self.header.steps as usize {
                let again = match self.header.repeat {
                    REPEAT_HOLD => self.key_down,
                    REPEAT_TOGGLE => !self.stop_after,
                    _ => false,
                };
                if again {
                    self.pc = 0;
                    if self.n_held > 0 {
                        self.n_held = 0;
                        return true;
                    }
                    continue;
                }
                return self.stop();
            }
            let s = step_at(slot as usize, self.pc);
            self.pc += 1;
            let (kind, arg) = ((s >> 24) as u8, s & 0x00FF_FFFF);
            let code = arg as u16;
            match kind {
                STEP_WAIT => {
                    if self.header.fixed_delay == 0 && arg > 0 {
                        self.wait_until = Some(ms.wrapping_add(arg));
                        return false;
                    }
                }
                STEP_DOWN | STEP_UP | STEP_TAP if playable(code) => {
                    self.hold(code, kind != STEP_UP);
                    if kind == STEP_TAP {
                        self.tap_up = Some(code);
                    } else {
                        self.after_key(ms);
                    }
                    return true;
                }
                _ => {}
            }
        }
        false
    }
}
