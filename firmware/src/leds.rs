//! RGB LEDs: two ISSI IS31FL3733 (12 SW × 16 CS matrix) on I2C2, PF6 (SCL) / PF7 (SDA),
//! addresses 0x50 and 0x53. Per-LED wiring is in `led_table`.

use core::ptr::{read_volatile, write_volatile};

const CRM: u32 = 0x4002_3800;
const GPIOF: u32 = 0x4002_1400;
const I2C2: u32 = 0x4000_5800;

const CTRL1: u32 = 0x00;
const CTRL2: u32 = 0x04;
const CLKCTRL: u32 = 0x10;
const STS: u32 = 0x18;
const CLR: u32 = 0x1C;
const TXDT: u32 = 0x28;

const STS_TDIS: u32 = 1 << 1;
const STS_ACKFAIL: u32 = 1 << 4;
const STS_STOPF: u32 = 1 << 5;
const STS_BUSYF: u32 = 1 << 15;

pub const CHIPS: [u8; 2] = [0x50, 0x53];

#[inline(always)]
fn w(addr: u32, v: u32) {
    unsafe { write_volatile(addr as *mut u32, v) }
}
#[inline(always)]
fn r(addr: u32) -> u32 {
    unsafe { read_volatile(addr as *const u32) }
}

fn wait(mut cond: impl FnMut() -> bool) -> bool {
    for _ in 0..200_000u32 {
        if cond() {
            return true;
        }
    }
    false
}

/// Writes up to 255 bytes to 7-bit address `addr`. Returns false on failure.
fn i2c_write(addr: u8, data: &[u8]) -> bool {
    if data.is_empty() || data.len() > 255 {
        return false;
    }
    if !wait(|| r(I2C2 + STS) & STS_BUSYF == 0) {
        return false;
    }
    w(I2C2 + CLR, STS_ACKFAIL | STS_STOPF);
    // SADDR (7 bits <<1), write, CNT, ASTOPEN, GENSTART
    w(I2C2 + CTRL2, ((addr as u32) << 1) | ((data.len() as u32) << 16) | (1 << 25) | (1 << 13));
    for b in data {
        if !wait(|| r(I2C2 + STS) & (STS_TDIS | STS_ACKFAIL) != 0) {
            return false;
        }
        if r(I2C2 + STS) & STS_ACKFAIL != 0 {
            wait(|| r(I2C2 + STS) & STS_STOPF != 0);
            w(I2C2 + CLR, STS_ACKFAIL | STS_STOPF);
            return false;
        }
        w(I2C2 + TXDT, *b as u32);
    }
    let ok = wait(|| r(I2C2 + STS) & STS_STOPF != 0);
    let nack = r(I2C2 + STS) & STS_ACKFAIL != 0;
    w(I2C2 + CLR, STS_ACKFAIL | STS_STOPF);
    ok && !nack
}

fn reg(chip: u8, reg: u8, val: u8) -> bool {
    i2c_write(chip, &[reg, val])
}

fn page(chip: u8, p: u8) -> bool {
    reg(chip, 0xFE, 0xC5) && reg(chip, 0xFD, p)
}

pub fn init() -> bool {
    // Clocks: GPIOF (AHB1 bit 5), I2C2 (APB1 bit 22).
    w(CRM + 0x30, r(CRM + 0x30) | (1 << 5));
    w(CRM + 0x40, r(CRM + 0x40) | (1 << 22));

    // PF6/PF7: mux 4 (I2C2), open-drain, pull-up.
    w(GPIOF + 0x04, r(GPIOF + 0x04) | (0b11 << 6)); // OMODE
    w(GPIOF + 0x08, (r(GPIOF + 0x08) & !(0xF << 12)) | (0x5 << 12)); // ODRVR
    w(GPIOF + 0x0C, (r(GPIOF + 0x0C) & !(0xF << 12)) | (0x5 << 12)); // PULL
    w(GPIOF + 0x20, (r(GPIOF + 0x20) & !(0xFF << 24)) | (0x44 << 24)); // MUXL
    w(GPIOF + 0x00, (r(GPIOF + 0x00) & !(0xF << 12)) | (0xA << 12)); // CFGR

    // I2C2: disable, set timing, enable.
    w(I2C2 + CTRL1, 0);
    w(I2C2 + CLKCTRL, 0x10A0_101C);
    w(I2C2 + CTRL1, 1);

    let mut ok = true;
    for chip in CHIPS {
        // Page 0: enable all LEDs.
        ok &= page(chip, 0);
        for r_ in 0..0x18u8 {
            ok &= reg(chip, r_, 0xFF);
        }
        // Page 1: all PWM to 0.
        ok &= page(chip, 1);
        let zeros = [0u8; 1 + 0xC0]; // [start register 0, 192 x PWM 0]
        ok &= i2c_write(chip, &zeros);
        // Page 3: pull-up/down, global current, normal operation.
        ok &= page(chip, 3);
        ok &= reg(chip, 0x0F, 0x02);
        ok &= reg(chip, 0x10, 0x02);
        ok &= reg(chip, 0x01, 0xA0);
        ok &= reg(chip, 0x00, 0x11);
    }
    // Leave page 1 (PWM) selected so frames can be streamed without page switches (`Leds::poll`).
    for chip in CHIPS {
        ok &= page(chip, 1);
    }
    ok
}

const FRAME: usize = 1 + 0xC0; // [start register 0, 192 x PWM]
/// Maximum bytes `poll` sends per call.
const BYTES_PER_POLL: usize = 12;

pub const NUM_LEDS: usize = 96;

/// Gamma 2.2 on the normalised colour (largest channel = 255), rescaled to the original level.
fn chroma_gamma(v: [u32; 3]) -> [u32; 3] {
    let m = v[0].max(v[1]).max(v[2]);
    if m == 0 {
        return v;
    }
    v.map(|x| crate::gamma::GAMMA[(x * 255 / m) as usize] as u32 * m / 255)
}

/// Per-channel white balance gain (applied after gamma).
fn balance(v: [u32; 3], gain: [u8; 3]) -> [u32; 3] {
    [v[0] * gain[0] as u32 / 255, v[1] * gain[1] as u32 / 255, v[2] * gain[2] as u32 / 255]
}

/// Colour calibration. `precise = true`: gamma 2.2 + per-channel gains (accurate colours, neutral
/// white, less brightness since red is the weakest channel). `precise = false`: no correction.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct ColorCal {
    pub gain: [u8; 3],
    /// Gains for the side bars (their diffuser shifts the white point).
    pub side_gain: [u8; 3],
    pub precise: bool,
}

impl ColorCal {
    /// Tuned by eye on an Air75 HE.
    pub const DEFAULT: Self = Self { gain: [255, 125, 100], side_gain: [255, 255, 255], precise: true };
}

/// Framebuffer: PWM values of both chips (192 each).
pub struct Leds {
    pwm: [[u8; 0xC0]; 2],
    dirty: bool,
    /// Global brightness 0..255, applied on output only.
    brightness: u8,
    /// The host drives the LEDs (OpenRGB / SignalRGB Direct mode). In RAM only, outside the modes:
    /// switching modes keeps it and nothing saves it. Effects stop, and the global brightness is not
    /// applied (the host's colours carry the brightness it wants; the modes' own is kept).
    host: bool,
    /// Frame being transmitted (brightness applied).
    tx: [[u8; FRAME]; 2],
    /// Chip being transmitted (0, 1), or 2 = idle.
    tx_chip: u8,
    tx_pos: usize,
    tx_started: bool,
    tx_spins: u32,
    cal: ColorCal,
    /// Colours of the last transmitted frame and its number, so host reads see whole frames.
    shown: [[u8; 3]; NUM_LEDS],
    frame_id: u8,
}

impl Leds {
    pub const fn new() -> Self {
        Self {
            pwm: [[0; 0xC0]; 2],
            dirty: true,
            brightness: 255,
            host: false,
            tx: [[0; FRAME]; 2],
            tx_chip: 2,
            tx_pos: 0,
            tx_started: false,
            tx_spins: 0,
            cal: ColorCal::DEFAULT,
            shown: [[0; 3]; NUM_LEDS],
            frame_id: 0,
        }
    }

    /// Sets logical LED `i` (0..95, `led_table` order).
    pub fn set(&mut self, i: usize, red: u8, green: u8, blue: u8) {
        if i >= NUM_LEDS {
            return;
        }
        let (chip, r_, g_, b_) = crate::led_table::LED_TABLE[i];
        let c = (chip & 1) as usize;
        let buf = &mut self.pwm[c];
        if buf[r_ as usize] != red || buf[g_ as usize] != green || buf[b_ as usize] != blue {
            buf[r_ as usize] = red;
            buf[g_ as usize] = green;
            buf[b_ as usize] = blue;
            self.dirty = true;
        }
    }

    pub fn get(&self, i: usize) -> (u8, u8, u8) {
        if i >= NUM_LEDS {
            return (0, 0, 0);
        }
        let (chip, r_, g_, b_) = crate::led_table::LED_TABLE[i];
        let buf = &self.pwm[(chip & 1) as usize];
        (buf[r_ as usize], buf[g_ as usize], buf[b_ as usize])
    }

    /// Colour of LED `i` in the last transmitted frame, and that frame's number.
    pub fn shown(&self, i: usize) -> ([u8; 3], u8) {
        (self.shown.get(i).copied().unwrap_or([0; 3]), self.frame_id)
    }

    pub fn set_cal(&mut self, cal: ColorCal) {
        if cal != self.cal {
            self.cal = cal;
            self.dirty = true;
        }
    }

    pub fn brightness(&self) -> u8 {
        self.brightness
    }

    pub fn set_brightness(&mut self, b: u8) {
        if b != self.brightness {
            self.brightness = b;
            self.dirty = true;
        }
    }

    pub fn host(&self) -> bool {
        self.host
    }

    /// Hands the LEDs to the host (Direct mode) or back to the keyboard's effects.
    pub fn set_host(&mut self, host: bool) {
        if host != self.host {
            self.host = host;
            self.dirty = true;
        }
    }

    pub fn busy(&self) -> bool {
        self.tx_chip < 2
    }

    /// Starts sending the framebuffer if it changed and no transfer is in progress. Non-blocking;
    /// the transfer advances with `poll()`. Returns true if a transfer started.
    pub fn flush(&mut self) -> bool {
        if !self.dirty || self.busy() {
            return false;
        }
        self.dirty = false;
        for i in 0..NUM_LEDS {
            let (r, g, b) = self.get(i);
            self.shown[i] = [r, g, b];
        }
        self.frame_id = self.frame_id.wrapping_add(1);
        let bright = if self.host { 255 } else { self.brightness as u32 };
        let cal = self.cal;
        for c in 0..2 {
            self.tx[c] = [0; FRAME]; // [start register 0 (auto-increment), PWM...]
        }
        for (i, &(chip, ri, gi, bi)) in crate::led_table::LED_TABLE.iter().enumerate() {
            let c = (chip & 1) as usize;
            let regs = [ri as usize, gi as usize, bi as usize];
            let mut v = [0u32; 3];
            for (k, &reg) in regs.iter().enumerate() {
                v[k] = self.pwm[c][reg] as u32;
            }
            // Precise mode corrects the channel ratio (hue) only; brightness stays linear because
            // the effects shape it with their own curves.
            let gain = if i >= crate::matrix::N { cal.side_gain } else { cal.gain };
            let out = if cal.precise { balance(chroma_gamma(v), gain) } else { v };
            for (k, &reg) in regs.iter().enumerate() {
                self.tx[c][1 + reg] = ((out[k] * bright + 127) / 255) as u8;
            }
        }
        self.tx_chip = 0;
        self.tx_pos = 0;
        self.tx_started = false;
        self.poll();
        true
    }

    /// Advances the transfer by at most one byte without waiting on the bus (fills SPI idle time).
    #[inline]
    pub fn poll_step(&mut self) {
        self.poll_bytes(1, 0);
    }

    /// Advances the transfer by up to `BYTES_PER_POLL` bytes, waiting on the bus (~100 µs).
    pub fn poll(&mut self) {
        self.poll_bytes(BYTES_PER_POLL, 2_500);
    }

    fn poll_bytes(&mut self, max_bytes: usize, max_spin: u32) {
        if !self.busy() {
            return;
        }
        let sts = r(I2C2 + STS);
        if !self.tx_started {
            if sts & STS_BUSYF != 0 {
                return;
            }
            w(I2C2 + CLR, STS_ACKFAIL | STS_STOPF);
            let addr = CHIPS[self.tx_chip as usize] as u32;
            w(I2C2 + CTRL2, (addr << 1) | ((FRAME as u32) << 16) | (1 << 25) | (1 << 13));
            self.tx_started = true;
            self.tx_spins = 0;
            return;
        }
        if sts & STS_ACKFAIL != 0 {
            // No ACK: drop this frame for this chip.
            w(I2C2 + CLR, STS_ACKFAIL | STS_STOPF);
            self.next_chip();
            return;
        }
        if self.tx_pos < FRAME {
            // Each byte takes ~9 µs on the bus.
            let mut sent = 0;
            let mut spin = 0u32;
            while self.tx_pos < FRAME && sent < max_bytes && spin <= max_spin {
                let st = r(I2C2 + STS);
                if st & STS_ACKFAIL != 0 {
                    break;
                }
                if st & STS_TDIS != 0 {
                    w(I2C2 + TXDT, self.tx[self.tx_chip as usize][self.tx_pos] as u32);
                    self.tx_pos += 1;
                    sent += 1;
                    spin = 0;
                } else {
                    spin += 1;
                }
            }
            self.tx_spins = if sent > 0 { 0 } else { self.tx_spins + 1 };
        } else if sts & STS_STOPF != 0 {
            w(I2C2 + CLR, STS_STOPF);
            self.next_chip();
        } else {
            self.tx_spins += 1;
        }
        // Bus stuck: reset the peripheral and drop the frame.
        if self.tx_spins > 200_000 {
            w(I2C2 + CTRL1, 0);
            w(I2C2 + CTRL1, 1);
            self.tx_chip = 2;
            self.dirty = true;
        }
    }

    fn next_chip(&mut self) {
        self.tx_chip += 1;
        self.tx_pos = 0;
        self.tx_started = false;
    }

    /// Sends the framebuffer and waits for completion (used at boot).
    pub fn flush_blocking(&mut self) {
        self.flush();
        let mut n = 0u32;
        while self.busy() && n < 5_000_000 {
            self.poll();
            n += 1;
        }
    }
}

/// Colours for Fn + 1..9, 0.
pub const PRESETS: [(u8, u8, u8); 10] = [
    (0, 0, 0),       // 0: off
    (255, 0, 0),     // 1: red
    (255, 80, 0),    // 2: orange
    (255, 200, 0),   // 3: yellow
    (0, 255, 0),     // 4: green
    (0, 255, 200),   // 5: turquoise
    (0, 0, 255),     // 6: blue
    (140, 0, 255),   // 7: violet
    (255, 0, 120),   // 8: pink
    (255, 255, 255), // 9: white
];
