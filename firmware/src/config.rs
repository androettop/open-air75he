//! Persistent configuration: one 2 KB sector per mode M1–M3 (`0x0803_D800 + n * 0x800`) and a global
//! sector (`0x0803_F800`) with per-key travel calibration, colour calibration and gamepad settings.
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
    kc::consumer(0x070),
    kc::consumer(0x06F),
    kc::consumer(0x29F),
    kc::consumer(0x2A2),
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

const MODE_BASE: u32 = 0x0803_D800;
const GLOBAL_SECTOR: u32 = 0x0803_F800;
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
}

pub struct Global {
    /// Unused; kept for the storage format.
    pub active_mode: u8,
    /// Calibrated travel per key (ADC counts); 0 = default.
    pub travel: [u16; N],
    pub color: ColorCal,
    /// Gamepad settings (`gamepad::ENABLED`, …).
    pub gamepad: u8,
}

/// Keymap + per-key settings + Snap Tap + lighting (keys 6, bars 5, brightness 1, custom 3·N) +
/// game mode + name.
const MODE_LEN: usize = MODE_LEN_V1 + 1;
/// Mode block before the side bars had their own brightness.
const MODE_LEN_V1: usize = LAYERS * N * 2 + N * 4 + SOCD_PAIRS * 2 + 6 + 5 + 1 + N * 3 + 1 + NAME_LEN;
// The whole block must fit in a 2 KB sector.
const _: () = assert!(16 + MODE_LEN.div_ceil(4) * 4 <= 0x800);
const GLOBAL_LEN: usize = GLOBAL_LEN_V2 + 1;
/// Global block before the gamepad settings.
const GLOBAL_LEN_V2: usize = 1 + N * 2 + 7;
/// Global block before the side bars had their own gains.
const GLOBAL_LEN_V1: usize = 1 + N * 2 + 4;

impl Config {
    /// Factory defaults: M1 Gaming, M2 Windows, M3 Mac.
    pub fn factory(index: usize) -> Self {
        let mac = index == FACTORY_MAC;
        let gaming = index == FACTORY_GAMING;
        let mut keymap = [[kc::TRNS; N]; LAYERS];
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

        let mut keys = [KeySettings::DEFAULT; N];
        let mut socd = [(0xFF, 0xFF); SOCD_PAIRS];
        let mut light = LightState::DEFAULT;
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

        let mut name = [0u8; NAME_LEN];
        let label = FACTORY_NAMES[index.min(MODES - 1)];
        name[..label.len()].copy_from_slice(label);
        Self { keymap, keys, socd, light, brightness: 60, game_mode: gaming, snap_tap: true, name }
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
    }

    fn deserialize(b: &[u8], index: usize) -> Self {
        let mut c = Self::factory(index);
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
        if b.len() >= MODE_LEN {
            c.light.side.val = r.u8();
        }
        c
    }

    pub fn load(index: usize) -> Self {
        let mut buf = [0u8; MODE_LEN];
        let len = read_block_upto(mode_sector(index), MAGIC_MODE, &mut buf);
        if len == Some(MODE_LEN) || len == Some(MODE_LEN_V1) {
            Self::deserialize(&buf[..len.unwrap_or(0)], index)
        } else {
            Self::factory(index)
        }
    }

    pub fn save(&self, index: usize) {
        let mut buf = [0u8; MODE_LEN];
        self.serialize(&mut buf);
        write_block(mode_sector(index), MAGIC_MODE, &buf);
    }
}

impl Global {
    pub fn load() -> Self {
        let mut g = Self { active_mode: 0, travel: [0; N], color: ColorCal::DEFAULT, gamepad: crate::gamepad::DEFAULT_FLAGS };
        let mut buf = [0u8; GLOBAL_LEN];
        let len = read_block_upto(GLOBAL_SECTOR, MAGIC_GLOBAL, &mut buf);
        if matches!(len, Some(GLOBAL_LEN | GLOBAL_LEN_V2 | GLOBAL_LEN_V1)) {
            let mut r = Reader { b: &buf, o: 0 };
            g.active_mode = r.u8().min(MODES as u8 - 1);
            for t in g.travel.iter_mut() {
                *t = r.u16();
            }
            let gain = [r.u8(), r.u8(), r.u8()];
            let precise = r.u8() != 0;
            let side_gain = if len != Some(GLOBAL_LEN_V1) { [r.u8(), r.u8(), r.u8()] } else { ColorCal::DEFAULT.side_gain };
            g.color = ColorCal { gain, side_gain, precise };
            if len == Some(GLOBAL_LEN) {
                g.gamepad = r.u8();
            }
        }
        g
    }

    pub fn save(&self) {
        let mut buf = [0u8; GLOBAL_LEN];
        let mut w = Writer { b: &mut buf, o: 0 };
        w.bytes(&[self.active_mode]);
        for &t in &self.travel {
            w.u16(t);
        }
        let c = &self.color;
        w.bytes(&[c.gain[0], c.gain[1], c.gain[2], c.precise as u8]);
        w.bytes(&c.side_gain);
        w.bytes(&[self.gamepad]);
        write_block(GLOBAL_SECTOR, MAGIC_GLOBAL, &buf);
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

/// Erases the sector and writes a block. Takes a few tens of ms.
fn write_block(sector: u32, magic: u32, data: &[u8]) {
    let words = data.len().div_ceil(4);
    let mut buf = [0u32; 3 + MODE_LEN.div_ceil(4) + 1];
    buf[0] = magic;
    buf[1] = VERSION;
    buf[2] = data.len() as u32;
    for i in 0..words {
        let mut w = [0xFFu8; 4];
        for (k, byte) in w.iter_mut().enumerate() {
            if 4 * i + k < data.len() {
                *byte = data[4 * i + k];
            }
        }
        buf[3 + i] = u32::from_le_bytes(w);
    }
    buf[3 + words] = crc32(data);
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
