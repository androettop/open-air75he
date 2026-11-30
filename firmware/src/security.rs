//! Optional encryption of macros and routines with a passphrase typed on the keyboard itself.
//!
//! - The passphrase is the sequence of physical keys pressed (HID usage of the key | Shift bit),
//!   so it doesn't depend on the computer's layout, and it never reaches the host: while it is
//!   being typed the keyboard sends no keys.
//! - Key: PBKDF2-HMAC-SHA256(passphrase, salt, iterations), computed a few hundred iterations per
//!   loop so USB and the lights keep running. From it, an AES-256 key and a check value; only the
//!   salt, the iteration count and the check value are stored (sector `0x0803_7800`).
//! - At power-up with encryption on, the keyboard asks for the passphrase (letters and symbols lit
//!   white). Three wrong tries or Esc: it carries on without macros and routines (safe mode).
//! - Reading macro steps and routine nodes over USB, turning encryption off and erasing need a
//!   confirmation on the keyboard (Enter), so another program on the computer can't do them.

use hmac::{Hmac, Mac};
use sha2::Sha256;

use crate::keymap::KEYS;
use crate::leds::Leds;
use crate::matrix::{Matrix, N};
use crate::safety;
use crate::store;

type HmacSha256 = Hmac<Sha256>;

const SECTOR: u32 = 0x0803_7800;
const MAGIC: u32 = 0x4353_3741; // "A7SC"
const VERSION: u32 = 1;
/// PBKDF2 iterations (about a second on the keyboard).
pub const ITERATIONS: u32 = 60_000;
/// Iterations per main-loop pass while deriving.
const SLICE: u32 = 300;
pub const MAX_LEN: usize = 64;
pub const MIN_LEN: usize = 8;
const ATTEMPTS: u8 = 3;
/// A requested confirmation expires after this long.
const CONFIRM_MS: u32 = 30_000;

const HID_ENTER: u8 = 0x28;
const HID_ESC: u8 = 0x29;
const HID_BACKSPACE: u8 = 0x2A;
const HID_LSHIFT: u8 = 0xE1;
const HID_RSHIFT: u8 = 0xE5;

/// Keys that make up a passphrase: letters, digits, space and symbols.
fn is_char(hid: u8) -> bool {
    matches!(hid, 0x04..=0x27 | 0x2C..=0x38)
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Purpose {
    /// Allow reading macros and routines over USB (until locked or restarted).
    Read,
    Disable,
    Wipe,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Capture {
    None,
    /// Typing the passphrase to unlock.
    Unlock,
    /// Choosing a passphrase: first entry, then the confirmation.
    Enroll1,
    Enroll2,
}

/// Enrolment result for the host.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Enroll {
    Idle = 0,
    First = 1,
    Confirm = 2,
    Match = 3,
    Mismatch = 4,
    TooShort = 5,
}

/// Something the main loop must do (needs the rest of the state).
pub enum Event {
    None,
    /// Unlocked: load the data with this key and session.
    Unlocked([u8; 32], u32),
    /// The user left the prompt or failed three times.
    GaveUp,
    /// Confirmed on the keyboard.
    Confirmed(Purpose),
    /// Encryption is on: re-seal the data with this key.
    Enabled([u8; 32], u32),
}

struct Kdf {
    mac: HmacSha256,
    u: [u8; 32],
    t: [u8; 32],
    left: u32,
    total: u32,
}

impl Kdf {
    fn new(pass: &[u8], salt: &[u8; 16], iterations: u32) -> Self {
        let mac = HmacSha256::new_from_slice(pass).unwrap_or_else(|_| HmacSha256::new_from_slice(&[0]).unwrap_or_else(|_| unreachable!()));
        let mut m = mac.clone();
        m.update(salt);
        m.update(&1u32.to_be_bytes());
        let u: [u8; 32] = m.finalize().into_bytes().into();
        Self { mac, u, t: u, left: iterations.max(1) - 1, total: iterations.max(1) }
    }

    /// Progress, 0..=224 (the LED layout's width).
    fn progress(&self) -> u32 {
        (self.total - self.left) * 224 / self.total
    }

    /// Runs up to `n` iterations; the derived key once done.
    fn step(&mut self, n: u32) -> Option<[u8; 32]> {
        for _ in 0..n.min(self.left) {
            let mut m = self.mac.clone();
            m.update(&self.u);
            self.u = m.finalize().into_bytes().into();
            for (t, u) in self.t.iter_mut().zip(self.u.iter()) {
                *t ^= u;
            }
            self.left -= 1;
        }
        (self.left == 0).then_some(self.t)
    }
}

fn tag(dk: &[u8; 32], label: &[u8]) -> [u8; 32] {
    let mut m = HmacSha256::new_from_slice(dk).unwrap_or_else(|_| unreachable!());
    m.update(label);
    m.finalize().into_bytes().into()
}

/// Encryption settings stored in flash.
#[derive(Clone, Copy)]
struct Stored {
    iterations: u32,
    salt: [u8; 16],
    check: [u8; 32],
    /// Bumped at each unlock: part of every nonce.
    session: u32,
}

fn word(addr: u32) -> u32 {
    unsafe { core::ptr::read_volatile(addr as *const u32) }
}

fn bytes_of<const L: usize>(addr: u32) -> [u8; L] {
    core::array::from_fn(|i| (word(addr + (i / 4 * 4) as u32) >> (8 * (i % 4))) as u8)
}

fn crc(words: &[u32]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for w in words {
        for b in w.to_le_bytes() {
            c ^= b as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
    }
    !c
}

const WORDS: usize = 2 + 1 + 4 + 8 + 1; // magic, version, iterations, salt, check, session

impl Stored {
    fn load() -> Option<Self> {
        if word(SECTOR) != MAGIC || word(SECTOR + 4) != VERSION {
            return None;
        }
        let w: [u32; WORDS] = core::array::from_fn(|i| word(SECTOR + 4 * i as u32));
        if crc(&w) != word(SECTOR + 4 * WORDS as u32) {
            return None;
        }
        Some(Self { iterations: w[2], salt: bytes_of(SECTOR + 12), check: bytes_of(SECTOR + 28), session: w[15] })
    }

    fn save(&self) {
        let mut w = [0u32; WORDS + 1];
        w[0] = MAGIC;
        w[1] = VERSION;
        w[2] = self.iterations;
        for i in 0..4 {
            w[3 + i] = u32::from_le_bytes([self.salt[4 * i], self.salt[4 * i + 1], self.salt[4 * i + 2], self.salt[4 * i + 3]]);
        }
        for i in 0..8 {
            w[7 + i] = u32::from_le_bytes([self.check[4 * i], self.check[4 * i + 1], self.check[4 * i + 2], self.check[4 * i + 3]]);
        }
        w[15] = self.session;
        w[WORDS] = crc(&w[..WORDS]);
        cortex_m::interrupt::free(|_| {
            safety::erase_sector(SECTOR);
            safety::program_words(SECTOR, &w);
        });
    }

    fn erase() {
        cortex_m::interrupt::free(|_| safety::erase_sector(SECTOR));
    }
}

/// What a derivation in progress is for.
enum Pending {
    Unlock(Stored),
    Enable(Stored),
}

pub struct Security {
    stored: Option<Stored>,
    capture: Capture,
    input: [u8; MAX_LEN],
    len: usize,
    first: [u8; MAX_LEN],
    first_len: usize,
    pub enroll: Enroll,
    attempts_left: u8,
    /// Gave up unlocking (wrong 3 times or Esc): running without the encrypted data.
    pub locked_out: bool,
    pub read_granted: bool,
    confirm: Option<(Purpose, u32)>,
    kdf: Option<(Kdf, Pending)>,
    prev: [bool; N],
    /// Light feedback: (until ms, color).
    flash: Option<(u32, [u8; 3])>,
}

impl Security {
    pub const fn new() -> Self {
        Self {
            stored: None,
            capture: Capture::None,
            input: [0; MAX_LEN],
            len: 0,
            first: [0; MAX_LEN],
            first_len: 0,
            enroll: Enroll::Idle,
            attempts_left: ATTEMPTS,
            locked_out: false,
            read_granted: false,
            confirm: None,
            kdf: None,
            prev: [false; N],
            flash: None,
        }
    }

    /// At boot: true if encryption is on (the caller then waits for the passphrase).
    pub fn init(&mut self) -> bool {
        self.stored = Stored::load();
        if self.stored.is_some() {
            self.capture = Capture::Unlock;
            true
        } else {
            false
        }
    }

    /// Safe mode at boot: don't ask for the passphrase (the data stays locked).
    pub fn skip(&mut self) {
        self.capture = Capture::None;
    }

    pub fn encrypted(&self) -> bool {
        self.stored.is_some()
    }

    pub fn iterations(&self) -> u32 {
        self.stored.map_or(ITERATIONS, |s| s.iterations)
    }

    pub fn unlocked(&self) -> bool {
        self.encrypted() && store::available() && store::encrypted()
    }

    /// The keyboard is taking keys for itself (passphrase, confirmation): no reports.
    pub fn captures_keys(&self) -> bool {
        self.capture != Capture::None || self.confirm.is_some() || self.kdf.is_some()
    }

    pub fn prompting(&self) -> bool {
        self.capture == Capture::Unlock
    }

    pub fn enrolling(&self) -> bool {
        matches!(self.capture, Capture::Enroll1 | Capture::Enroll2)
    }

    pub fn confirming(&self) -> Option<Purpose> {
        self.confirm.map(|c| c.0)
    }

    pub fn working(&self) -> bool {
        self.kdf.is_some()
    }

    pub fn attempts_left(&self) -> u8 {
        self.attempts_left
    }

    pub fn len(&self) -> usize {
        self.len
    }

    /// Character classes typed so far: bit 0 lower, 1 upper, 2 digit, 3 symbol/space.
    pub fn classes(&self) -> u8 {
        self.input[..self.len].iter().fold(0, |c, &b| {
            let (hid, shift) = (b & 0x7F, b & 0x80 != 0);
            c | match hid {
                0x04..=0x1D if shift => 2,
                0x04..=0x1D => 1,
                0x1E..=0x27 if !shift => 4,
                _ => 8,
            }
        })
    }

    pub fn start_enroll(&mut self) -> bool {
        if self.encrypted() || !store::available() || self.captures_keys() {
            return false;
        }
        self.capture = Capture::Enroll1;
        self.enroll = Enroll::First;
        self.len = 0;
        true
    }

    pub fn cancel(&mut self) {
        if self.enrolling() || self.enroll == Enroll::Match {
            self.enroll = Enroll::Idle;
            self.capture = Capture::None;
            // Don't keep a passphrase that won't be used.
            self.first.fill(0);
            self.first_len = 0;
        }
        self.input.fill(0);
        self.confirm = None;
        self.len = 0;
    }

    /// Asks for a confirmation on the keyboard. Disable needs the data unlocked; wipe is for a
    /// lost passphrase.
    pub fn request(&mut self, p: Purpose, ms: u32) -> bool {
        let ok = match p {
            Purpose::Read | Purpose::Disable => self.unlocked(),
            Purpose::Wipe => self.encrypted(),
        };
        if ok && self.capture == Capture::None && self.kdf.is_none() {
            self.confirm = Some((p, ms.wrapping_add(CONFIRM_MS)));
        }
        ok
    }

    /// Turns encryption on with the enrolled passphrase (derives the key over the next loops).
    pub fn enable(&mut self, salt: [u8; 16]) -> bool {
        if self.enroll != Enroll::Match || self.encrypted() || self.kdf.is_some() {
            return false;
        }
        let pending = Stored { iterations: ITERATIONS, salt, check: [0; 32], session: 1 };
        self.kdf = Some((Kdf::new(&self.first[..self.first_len], &salt, ITERATIONS), Pending::Enable(pending)));
        true
    }

    /// Lock now: forget the key and ask for the passphrase again.
    pub fn lock(&mut self) {
        if !self.encrypted() {
            return;
        }
        store::lock();
        self.read_granted = false;
        self.locked_out = false;
        self.attempts_left = ATTEMPTS;
        self.confirm = None;
        self.capture = Capture::Unlock;
        self.len = 0;
    }

    /// Encryption turned off (data re-sealed in plain by the caller).
    pub fn disabled(&mut self) {
        Stored::erase();
        self.stored = None;
        self.read_granted = false;
        self.enroll = Enroll::Idle;
    }

    /// Lost passphrase: everything encrypted is erased (by the caller) and encryption is off.
    pub fn wiped(&mut self) {
        self.disabled();
        self.locked_out = false;
        self.capture = Capture::None;
    }

    /// Keys pressed this loop while capturing, and the derivation in progress.
    pub fn step(&mut self, m: &Matrix, ms: u32) -> Event {
        if let Some((kdf, _)) = self.kdf.as_mut() {
            if let Some(dk) = kdf.step(SLICE) {
                let Some((_, pending)) = self.kdf.take() else { return Event::None };
                return self.derived(dk, pending, ms);
            }
            return Event::None;
        }
        if let Some((_, until)) = self.confirm {
            if (ms.wrapping_sub(until) as i32) >= 0 {
                self.confirm = None;
            }
        }
        let shift = KEYS.iter().enumerate().any(|(i, k)| (k.hid == HID_LSHIFT || k.hid == HID_RSHIFT) && m.is_pressed(i));
        let mut event = Event::None;
        for i in 0..N {
            let pressed = m.is_pressed(i);
            let edge = pressed && !self.prev[i];
            self.prev[i] = pressed;
            if edge && matches!(event, Event::None) {
                event = self.key(KEYS[i].hid, shift, ms);
            }
        }
        event
    }

    fn key(&mut self, hid: u8, shift: bool, ms: u32) -> Event {
        if let Some((p, _)) = self.confirm {
            match hid {
                HID_ENTER => {
                    self.confirm = None;
                    if p == Purpose::Read {
                        self.read_granted = true;
                    }
                    self.flash = Some((ms.wrapping_add(400), [0, 255, 80]));
                    return Event::Confirmed(p);
                }
                HID_ESC => self.confirm = None,
                _ => {}
            }
            return Event::None;
        }
        if self.capture == Capture::None {
            return Event::None;
        }
        match hid {
            HID_BACKSPACE => self.len = self.len.saturating_sub(1),
            HID_ESC => {
                self.len = 0;
                if self.capture == Capture::Unlock {
                    return self.give_up();
                }
                self.cancel();
            }
            HID_ENTER => return self.submit(ms),
            h if is_char(h) && self.len < MAX_LEN => {
                self.input[self.len] = h | if shift { 0x80 } else { 0 };
                self.len += 1;
            }
            _ => {}
        }
        Event::None
    }

    fn give_up(&mut self) -> Event {
        self.capture = Capture::None;
        self.locked_out = true;
        Event::GaveUp
    }

    fn submit(&mut self, ms: u32) -> Event {
        match self.capture {
            Capture::Unlock => {
                if let Some(s) = self.stored {
                    self.kdf = Some((Kdf::new(&self.input[..self.len], &s.salt, s.iterations), Pending::Unlock(s)));
                }
            }
            Capture::Enroll1 => {
                if self.len < MIN_LEN {
                    self.enroll = Enroll::TooShort;
                    self.flash = Some((ms.wrapping_add(500), [255, 0, 0]));
                } else {
                    self.first[..self.len].copy_from_slice(&self.input[..self.len]);
                    self.first_len = self.len;
                    self.capture = Capture::Enroll2;
                    self.enroll = Enroll::Confirm;
                }
            }
            Capture::Enroll2 => {
                let same = self.len == self.first_len && self.input[..self.len] == self.first[..self.first_len];
                if same {
                    self.capture = Capture::None;
                    self.enroll = Enroll::Match;
                    self.flash = Some((ms.wrapping_add(500), [0, 255, 80]));
                } else {
                    self.capture = Capture::Enroll1;
                    self.enroll = Enroll::Mismatch;
                    self.flash = Some((ms.wrapping_add(600), [255, 0, 0]));
                }
            }
            Capture::None => {}
        }
        self.input.fill(0);
        self.len = 0;
        Event::None
    }

    fn derived(&mut self, dk: [u8; 32], pending: Pending, ms: u32) -> Event {
        let key = tag(&dk, b"open-air75he/key");
        let check = tag(&dk, b"open-air75he/check");
        match pending {
            Pending::Unlock(mut s) => {
                if check != s.check {
                    self.attempts_left = self.attempts_left.saturating_sub(1);
                    self.flash = Some((ms.wrapping_add(700), [255, 0, 0]));
                    if self.attempts_left == 0 {
                        return self.give_up();
                    }
                    return Event::None;
                }
                s.session = s.session.wrapping_add(1);
                s.save();
                self.stored = Some(s);
                self.capture = Capture::None;
                self.flash = Some((ms.wrapping_add(500), [0, 255, 80]));
                Event::Unlocked(key, s.session)
            }
            Pending::Enable(mut s) => {
                s.check = check;
                s.save();
                self.stored = Some(s);
                self.first.fill(0);
                self.first_len = 0;
                self.enroll = Enroll::Idle;
                self.read_granted = true;
                self.flash = Some((ms.wrapping_add(500), [0, 255, 80]));
                Event::Enabled(key, s.session)
            }
        }
    }

    /// Lights while capturing: letters and symbols white (cyan to repeat a new passphrase),
    /// Enter green, Backspace amber, Esc red; how many characters were typed on the F row;
    /// a confirmation lights only Enter and Esc. A short green or red flash after each result.
    pub fn overlay(&mut self, leds: &mut Leds, ms: u32) {
        if let Some((until, rgb)) = self.flash {
            if (until.wrapping_sub(ms) as i32) > 0 {
                for i in 0..crate::leds::NUM_LEDS {
                    leds.set(i, rgb[0], rgb[1], rgb[2]);
                }
                return;
            }
            self.flash = None;
        }
        if let Some((kdf, _)) = &self.kdf {
            // Checking the passphrase: a blue progress bar sweeping left to right (never red or
            // green, which mean wrong and right).
            let done = kdf.progress();
            for i in 0..crate::leds::NUM_LEDS {
                let x = crate::led_layout::LED_LAYOUT[i].0 as u32;
                if x <= done {
                    leds.set(i, 0, 90, 255);
                } else {
                    leds.set(i, 0, 8, 30);
                }
            }
            return;
        }
        let confirm = self.confirm.is_some();
        if self.capture == Capture::None && !confirm {
            return;
        }
        let chars: [u8; 3] = if self.capture == Capture::Enroll2 { [0, 200, 255] } else { [180, 180, 180] };
        let pulse = ((ms / 3) % 256) as u8;
        let pulse = if pulse > 127 { 255 - pulse } else { pulse } as u16;
        for (i, k) in KEYS.iter().enumerate() {
            let rgb = match k.hid {
                HID_ENTER => [0, (80 + pulse) as u8, 40],
                HID_ESC => [200, 0, 0],
                HID_BACKSPACE if !confirm => [200, 110, 0],
                h if !confirm && is_char(h) => chars,
                0x3A..=0x45 if !confirm && ((k.hid - 0x3A) as usize) < self.len => [255, 150, 0],
                _ => [0, 0, 0],
            };
            leds.set(i, rgb[0], rgb[1], rgb[2]);
        }
        for i in N..crate::leds::NUM_LEDS {
            leds.set(i, 0, 0, 0);
        }
    }
}
