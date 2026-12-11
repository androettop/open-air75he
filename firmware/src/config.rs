//! Persistent configuration: one 2 KB sector per mode M1–M3 (`0x0803_D800 + n * 0x800`) and a global
//! sector (`0x0803_9000`) with per-key travel calibration, colour calibration and gamepad settings.
//! The last sector (`0x0803_F800`) belongs to the bootloader (see `safety::BOOT_MARKER_SECTOR`); old
//! firmware kept the global block there, so it is still read from there as a fallback.
//! Macros have their own sectors (`macros.rs`).
//! Each block is `MAGIC, VERSION, len, data, CRC32`; anything invalid falls back to defaults.

use crate::keycodes as kc;
use crate::keymap::KEYS;
use crate::leds::ColorCal;
use crate::light::{KeyLight, LightState, SideLight};
use crate::matrix::{KeySettings, N};
use crate::safety;

pub const LAYERS: usize = 8;
pub const MODES: usize = 3;
const FACTORY_GAMING: usize = 0;
const FACTORY_MAC: usize = 2;
const FACTORY_NAMES: [&[u8]; 3] = [b"Gaming", b"Windows", b"macOS"];
/// Mac top row: display brightness, Mission Control, Launchpad, backlight, media, volume.
const MAC_TOP_ROW: [u16; 12] = [
    kc::consumer(kc::C_SCREEN_DOWN),
    kc::consumer(kc::C_SCREEN_UP),
    kc::consumer(kc::C_MISSION_CONTROL),
    kc::consumer(kc::C_LAUNCHPAD),
    kc::RGB_DIMMER,
    kc::RGB_BRIGHTER,
    kc::consumer(kc::C_PREV),
    kc::consumer(kc::C_PLAY_PAUSE),
    kc::consumer(kc::C_NEXT),
    kc::consumer(kc::C_MUTE),
    kc::consumer(kc::C_VOL_DOWN),
    kc::consumer(kc::C_VOL_UP),
];
pub const SOCD_PAIRS: usize = 8;
pub const NAME_LEN: usize = 12;
/// Dynamic keystroke keys per mode.
pub const DKS_SLOTS: usize = 4;
/// Bindings of a dynamic keystroke key.
pub const DKS_BINDINGS: usize = 4;
/// Stored size of one `Dks`.
pub const DKS_LEN: usize = 3 + 2 * DKS_BINDINGS;

/// Dynamic keystroke: one key sends up to four keys depending on how deep it is pressed. Four
/// points of the travel can act on each binding: going down past `top`, going down past `bottom`,
/// coming back up past `bottom`, and coming back up past `top`.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Dks {
    /// Key index; `0xFF` = unused slot.
    pub key: u8,
    /// First point (travel units, like the actuation point).
    pub top: u8,
    /// Deep point.
    pub bottom: u8,
    /// HID usage of each binding (0 = none).
    pub codes: [u8; DKS_BINDINGS],
    /// What each binding does at each point: 2 bits per point (`DKS_*`), first point in bits 0–1.
    pub actions: [u8; DKS_BINDINGS],
}

/// Actions of a binding at a point (0 = nothing).
pub const DKS_TAP: u8 = 1;
pub const DKS_PRESS: u8 = 2;
pub const DKS_RELEASE: u8 = 3;
/// Closest the two points can be (travel units): room for the hysteresis between them.
pub const DKS_MIN_GAP: u8 = 20;

impl Dks {
    pub const UNUSED: Self = Self { key: 0xFF, top: 70, bottom: 215, codes: [0; DKS_BINDINGS], actions: [0; DKS_BINDINGS] };

    pub fn used(&self) -> bool {
        (self.key as usize) < N
    }

    pub fn sanitized(self) -> Self {
        if !self.used() {
            return Self::UNUSED;
        }
        let top = self.top.clamp(5, 245 - DKS_MIN_GAP);
        Self { top, bottom: self.bottom.clamp(top + DKS_MIN_GAP, 245), ..self }
    }

    pub fn to_bytes(self) -> [u8; DKS_LEN] {
        let (c, a) = (self.codes, self.actions);
        [self.key, self.top, self.bottom, c[0], c[1], c[2], c[3], a[0], a[1], a[2], a[3]]
    }

    pub fn from_bytes(b: &[u8]) -> Self {
        Self { key: b[0], top: b[1], bottom: b[2], codes: [b[3], b[4], b[5], b[6]], actions: [b[7], b[8], b[9], b[10]] }.sanitized()
    }
}

const MODE_BASE: u32 = 0x0803_D800;
const GLOBAL_SECTOR: u32 = 0x0803_9000;
/// Where versions up to 1.3 stored it (read only: it is the bootloader's sector).
const OLD_GLOBAL_SECTOR: u32 = safety::BOOT_MARKER_SECTOR;
const MAGIC_MODE: u32 = 0x5046_3741; // "A7FP"
const MAGIC_GLOBAL: u32 = 0x4C47_3741; // "A7GL"
const VERSION: u32 = 5;

/// One mode.
#[derive(Clone, Copy)]
pub struct Config {
    pub keymap: [[u16; N]; LAYERS],
    pub keys: [KeySettings; N],
    /// Snap Tap pairs (key indices); `(0xFF, 0xFF)` = unused.
    pub socd: [(u8, u8); SOCD_PAIRS],
    pub light: LightState,
    pub brightness: u8,
    pub game_mode: bool,
    /// Snap Tap pairs are applied (stored inverted next to game mode).
    pub snap_tap: bool,
    pub name: [u8; NAME_LEN],
    pub dks: [Dks; DKS_SLOTS],
}

pub struct Global {
    /// Mode in use, for the next boot when the switch's position doesn't pick one.
    pub active_mode: u8,
    /// Calibrated travel per key (ADC counts); 0 = default.
    pub travel: [u16; N],
    pub color: ColorCal,
    /// Gamepad settings (`gamepad::ENABLED`, …).
    pub gamepad: u8,
    /// What each position of the switch on the back does (keycodes, left to right): by default
    /// the three modes.
    pub switch_keys: [u16; 3],
}

/// Keymap + per-key settings + Snap Tap + lighting (keys 6, bars 5, brightness 1, custom 3·N) +
/// game mode + name + side bar brightness + dynamic keystrokes.
const MODE_LEN: usize = MODE_LEN_V2 + DKS_SLOTS * DKS_LEN;
/// Mode block before dynamic keystrokes.
const MODE_LEN_V2: usize = MODE_LEN_V1 + 1;
/// Mode block before the side bars had their own brightness.
const MODE_LEN_V1: usize = LAYERS * N * 2 + N * 4 + SOCD_PAIRS * 2 + 6 + 5 + 1 + N * 3 + 1 + NAME_LEN;
// The whole block must fit in a 2 KB sector.
const _: () = assert!(16 + MODE_LEN.div_ceil(4) * 4 <= 0x800);
const GLOBAL_LEN: usize = GLOBAL_LEN_V3 + 6;
/// Global block before the switch keys.
const GLOBAL_LEN_V3: usize = GLOBAL_LEN_V2 + 1;
/// Global block before the gamepad settings.
const GLOBAL_LEN_V2: usize = 1 + N * 2 + 7;
/// Global block before the side bars had their own gains.
const GLOBAL_LEN_V1: usize = 1 + N * 2 + 4;

impl Config {
    /// Resets to factory defaults in place (M1 Gaming, M2 Windows, M3 Mac): a `Config` is ~2 KB,
    /// so it is never built as a temporary on the stack.
    pub fn set_factory(&mut self, index: usize) {
        let mac = index == FACTORY_MAC;
        let gaming = index == FACTORY_GAMING;
        let keymap = &mut self.keymap;
        for layer in keymap.iter_mut() {
            layer.fill(kc::TRNS);
        }
        let fn_layer = kc::FN_LAYER as usize;
        for (i, k) in KEYS.iter().enumerate() {
            keymap[0][i] = match k.hid {
                0 => kc::mo(kc::FN_LAYER),
                0xE2 if mac => 0xE3, // Option / Command
                0xE3 if mac => 0xE2,
                0xE6 if mac => 0xE7,
                0x3A..=0x45 if mac => MAC_TOP_ROW[(k.hid - 0x3A) as usize],
                h => h as u16,
            };
            keymap[fn_layer][i] = match k.hid {
                0x3A..=0x45 if mac => k.hid as u16,
                0x2F if mac => kc::RGB_COLOR_MODE, // [
                0x30 if mac => kc::RGB_NEXT_SIDE,  // ]
                0x31 if mac => kc::RGB_NEXT_EFFECT, // \
                0x3A => kc::RGB_DIMMER,
                0x3B => kc::RGB_BRIGHTER,
                0x3C => kc::RGB_NEXT_EFFECT,
                0x3D => kc::RGB_COLOR_MODE,
                0x3E => kc::RGB_NEXT_SIDE,
                0x40 => kc::consumer(kc::C_PREV),
                0x41 => kc::consumer(kc::C_PLAY_PAUSE),
                0x42 => kc::consumer(kc::C_NEXT),
                0x43 => kc::consumer(kc::C_MUTE),
                0x44 => kc::consumer(kc::C_VOL_DOWN),
                0x45 => kc::consumer(kc::C_VOL_UP),
                0x1E..=0x26 => kc::RGB_PRESET + (k.hid as u16 - 0x1E + 1),
                0x27 => kc::RGB_PRESET,
                0x0A => kc::GAME_MODE,
                _ => kc::TRNS,
            };
        }

        let keys = &mut self.keys;
        keys.fill(KeySettings::DEFAULT);
        let socd = &mut self.socd;
        socd.fill((0xFF, 0xFF));
        self.light = LightState::DEFAULT;
        let light = &mut self.light;
        if gaming {
            for k in keys.iter_mut() {
                *k = KeySettings { actuation: 71, flags: crate::matrix::RT, rt_press: 11, rt_release: 11 };
            }
            let pos = |hid: u8| KEYS.iter().position(|k| k.hid == hid).unwrap_or(0xFF) as u8;
            socd[0] = (pos(0x04), pos(0x07)); // A / D
            light.key = KeyLight { mode: crate::light::KEY_WAVE, hue: 0, sat: 255, val: 255, speed: 160, dir: 2 };
            light.side = SideLight { mode: crate::light::SIDE_RAINBOW, hue: 0, sat: 255, val: 255, speed: 160, rainbow: true };
        } else {
            for k in keys.iter_mut() {
                k.actuation = 114;
            }
        }
        if mac {
            light.side.mode = crate::light::SIDE_ACROSS;
        }

        let label = FACTORY_NAMES[index.min(MODES - 1)];
        self.name = [0; NAME_LEN];
        self.name[..label.len()].copy_from_slice(label);
        self.brightness = 60;
        self.game_mode = gaming;
        self.snap_tap = true;
        self.dks = [Dks::UNUSED; DKS_SLOTS];
    }

    fn serialize(&self, b: &mut [u8]) {
        let mut w = Writer { b, o: 0 };
        for layer in &self.keymap {
            for &code in layer {
                w.u16(code);
            }
        }
        for s in &self.keys {
            w.bytes(&[s.actuation, s.flags, s.rt_press, s.rt_release]);
        }
        for &(a, c) in &self.socd {
            w.bytes(&[a, c]);
        }
        let (k, s) = (&self.light.key, &self.light.side);
        w.bytes(&[k.mode, k.hue, k.sat, k.val, k.speed, k.dir, s.mode, s.hue, s.sat, s.speed, s.rainbow as u8, self.brightness]);
        for c in &self.light.custom {
            w.bytes(c);
        }
        w.bytes(&[self.game_mode as u8 | (!self.snap_tap as u8) << 1]);
        w.bytes(&self.name);
        w.bytes(&[self.light.side.val]);
        for d in &self.dks {
            w.bytes(&d.to_bytes());
        }
    }

    /// Reads a stored block over the factory defaults (fields missing in older blocks keep them).
    fn deserialize_into(c: &mut Self, b: &[u8]) {
        let mut r = Reader { b, o: 0 };
        for layer in c.keymap.iter_mut() {
            for code in layer.iter_mut() {
                *code = r.u16();
            }
        }
        for s in c.keys.iter_mut() {
            *s = KeySettings { actuation: r.u8(), flags: r.u8(), rt_press: r.u8(), rt_release: r.u8() }.sanitized();
        }
        for p in c.socd.iter_mut() {
            *p = (r.u8(), r.u8());
        }
        c.light.key = KeyLight { mode: r.u8(), hue: r.u8(), sat: r.u8(), val: r.u8(), speed: r.u8(), dir: r.u8() };
        c.light.side = SideLight { mode: r.u8(), hue: r.u8(), sat: r.u8(), val: 255, speed: r.u8(), rainbow: r.u8() != 0 };
        c.brightness = r.u8();
        for px in c.light.custom.iter_mut() {
            *px = [r.u8(), r.u8(), r.u8()];
        }
        c.light = c.light.sanitized();
        let flags = r.u8();
        c.game_mode = flags & 1 != 0;
        c.snap_tap = flags & 2 == 0;
        for ch in c.name.iter_mut() {
            *ch = r.u8();
        }
        if b.len() >= MODE_LEN_V2 {
            c.light.side.val = r.u8();
        }
        if b.len() >= MODE_LEN {
            for d in c.dks.iter_mut() {
                *d = Dks::from_bytes(&b[r.o..r.o + DKS_LEN]);
                r.o += DKS_LEN;
            }
        }
    }

    /// Loads mode `index` into `self` (factory defaults if nothing valid is stored), reading the
    /// block straight from flash.
    pub fn load_into(&mut self, index: usize) {
        self.set_factory(index);
        if let Some(b) = flash_block(mode_sector(index), MAGIC_MODE, MODE_LEN) {
            if matches!(b.len(), MODE_LEN | MODE_LEN_V2 | MODE_LEN_V1) {
                Self::deserialize_into(self, b);
            }
        }
    }

    pub fn save(&self, index: usize) {
        write_block_with(mode_sector(index), MAGIC_MODE, MODE_LEN, |b| self.serialize(b));
    }
}

/// The switch selects M1, M2, M3 unless set otherwise.
pub const DEFAULT_SWITCH_KEYS: [u16; 3] = [crate::keycodes::MODE, crate::keycodes::MODE + 1, crate::keycodes::MODE + 2];

impl Global {
    pub fn load() -> Self {
        let mut g = Self { active_mode: 0, travel: [0; N], color: ColorCal::DEFAULT, gamepad: crate::gamepad::DEFAULT_FLAGS, switch_keys: DEFAULT_SWITCH_KEYS };
        let mut buf = [0u8; GLOBAL_LEN];
        let len = read_block_upto(GLOBAL_SECTOR, MAGIC_GLOBAL, &mut buf).or_else(|| read_block_upto(OLD_GLOBAL_SECTOR, MAGIC_GLOBAL, &mut buf));
        if matches!(len, Some(GLOBAL_LEN | GLOBAL_LEN_V3 | GLOBAL_LEN_V2 | GLOBAL_LEN_V1)) {
            let mut r = Reader { b: &buf, o: 0 };
            g.active_mode = r.u8().min(MODES as u8 - 1);
            for t in g.travel.iter_mut() {
                *t = r.u16();
            }
            let gain = [r.u8(), r.u8(), r.u8()];
            let precise = r.u8() != 0;
            let side_gain = if len != Some(GLOBAL_LEN_V1) { [r.u8(), r.u8(), r.u8()] } else { ColorCal::DEFAULT.side_gain };
            g.color = ColorCal { gain, side_gain, precise };
            if matches!(len, Some(GLOBAL_LEN | GLOBAL_LEN_V3)) {
                g.gamepad = r.u8();
            }
            if len == Some(GLOBAL_LEN) {
                for k in g.switch_keys.iter_mut() {
                    *k = r.u16();
                }
            }
        }
        g
    }

    pub fn save(&self) {
        write_block_with(GLOBAL_SECTOR, MAGIC_GLOBAL, GLOBAL_LEN, |b| {
            let mut w = Writer { b, o: 0 };
            w.bytes(&[self.active_mode]);
            for &t in &self.travel {
                w.u16(t);
            }
            let c = &self.color;
            w.bytes(&[c.gain[0], c.gain[1], c.gain[2], c.precise as u8]);
            w.bytes(&c.side_gain);
            w.bytes(&[self.gamepad]);
            for &k in &self.switch_keys {
                w.u16(k);
            }
        });
    }
}

fn mode_sector(index: usize) -> u32 {
    MODE_BASE + 0x800 * (index.min(MODES - 1) as u32)
}

struct Writer<'a> {
    b: &'a mut [u8],
    o: usize,
}
impl Writer<'_> {
    fn bytes(&mut self, v: &[u8]) {
        self.b[self.o..self.o + v.len()].copy_from_slice(v);
        self.o += v.len();
    }
    fn u16(&mut self, v: u16) {
        self.bytes(&v.to_le_bytes());
    }
}

struct Reader<'a> {
    b: &'a [u8],
    o: usize,
}
impl Reader<'_> {
    fn u8(&mut self) -> u8 {
        let v = self.b[self.o];
        self.o += 1;
        v
    }
    fn u16(&mut self) -> u16 {
        u16::from_le_bytes([self.u8(), self.u8()])
    }
}

fn word(addr: u32, i: usize) -> u32 {
    unsafe { core::ptr::read_volatile((addr + 4 * i as u32) as *const u32) }
}

/// Reads a `[MAGIC, VERSION, len, data…, crc]` block, accepting one shorter than `out`; returns its length.
fn read_block_upto(sector: u32, magic: u32, out: &mut [u8]) -> Option<usize> {
    let len = word(sector, 2) as usize;
    if word(sector, 0) != magic || word(sector, 1) != VERSION || len > out.len() {
        return None;
    }
    let out = &mut out[..len];
    let words = len.div_ceil(4);
    for i in 0..words {
        let w = word(sector, 3 + i).to_le_bytes();
        for (k, &byte) in w.iter().enumerate() {
            if 4 * i + k < out.len() {
                out[4 * i + k] = byte;
            }
        }
    }
    (crc32(out) == word(sector, 3 + words)).then_some(len)
}

/// A valid `[MAGIC, VERSION, len, data…, crc]` block of at most `max` bytes, read in place from
/// flash (blocks are written little-endian, so the bytes are the data as stored).
fn flash_block(sector: u32, magic: u32, max: usize) -> Option<&'static [u8]> {
    let len = word(sector, 2) as usize;
    if word(sector, 0) != magic || word(sector, 1) != VERSION || len > max {
        return None;
    }
    let data = unsafe { core::slice::from_raw_parts((sector + 12) as *const u8, len) };
    (crc32(data) == word(sector, 3 + len.div_ceil(4))).then_some(data)
}

/// Erases the sector and writes a `len`-byte block filled in by `fill`, built in one word
/// buffer (no separate byte copy on the stack). Takes a few tens of ms.
#[inline(never)]
fn write_block_with(sector: u32, magic: u32, len: usize, fill: impl FnOnce(&mut [u8])) {
    let words = len.div_ceil(4);
    let mut buf = [0xFFFF_FFFFu32; 3 + MODE_LEN.div_ceil(4) + 1];
    buf[0] = magic;
    buf[1] = VERSION;
    buf[2] = len as u32;
    let crc = {
        // The data words as bytes: little-endian, so byte order is the stored order.
        let data = unsafe { core::slice::from_raw_parts_mut(buf[3..].as_mut_ptr() as *mut u8, len) };
        fill(data);
        crc32(data)
    };
    buf[3 + words] = crc;
    cortex_m::interrupt::free(|_| {
        safety::erase_sector(sector);
        safety::program_words(sector, &buf[..4 + words]);
    });
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
        }
    }
    !crc
}
