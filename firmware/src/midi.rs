//! MIDI: keys can play notes (`MIDI + note`), with the velocity of the press, plus octave and
//! sustain keys. The keyboard is a class-compliant USB MIDI device (interfaces after the others).
//!
//! A note sounds while its key is held, as any other key: from its actuation point (or Rapid
//! Trigger) to its release. Its velocity is how fast the key went down: the depth it travelled
//! since it started moving (the lowest point it was resting at, or the top of a Rapid Trigger
//! bounce) divided by the time it took.

use crate::keycodes::{self as kc, Kind};
use crate::matrix::{Matrix, N};
use usb_device::class_prelude::*;

/// Keys that can hold a note: physical, then virtual (advanced keys).
pub const KEYS: usize = crate::keyboard::KEYS;
/// Depth changes within this much (travel units) count as resting.
const STILL: u16 = 3;
/// Press speeds (travel units per ms) for velocity 1 and 127: about 0.007 and 0.56 m/s.
const SLOW: f32 = 0.5;
const FAST: f32 = 40.0;
/// Velocity of notes from virtual keys (no depth of their own).
const VIRTUAL_VELOCITY: u8 = 100;
/// Octaves the keyboard can be shifted, each way.
const MAX_OCTAVES: i8 = 4;
/// USB MIDI event packets waiting to be sent.
const QUEUE: usize = 64;
/// A key holds nothing / a control key (octave, sustain).
const NONE: u8 = 0xFF;
const CONTROL: u8 = 0xFE;

pub struct Midi {
    /// Note each key is sounding (`NONE`, `CONTROL`).
    sent: [u8; KEYS],
    /// Where each physical key started its current press: lowest depth, and when.
    low: [u16; N],
    low_at: [u32; N],
    octave: i8,
    sustain: bool,
    queue: [[u8; 4]; QUEUE],
    len: usize,
}

impl Midi {
    pub const fn new() -> Self {
        Self { sent: [NONE; KEYS], low: [0; N], low_at: [0; N], octave: 0, sustain: false, queue: [[0; 4]; QUEUE], len: 0 }
    }

    /// Follows where each key starts moving down (every scan).
    pub fn track(&mut self, m: &Matrix, us: u32) {
        for i in 0..N {
            let d = m.depth(i);
            if d <= self.low[i] + STILL {
                self.low[i] = self.low[i].min(d);
                self.low_at[i] = us;
            }
        }
    }

    /// Velocity (1..=127) of physical key `i`, pressed now.
    fn velocity(&self, i: usize, m: &Matrix, us: u32) -> u8 {
        let dist = m.depth(i).saturating_sub(self.low[i]).max(1) as f32;
        // At least one scan (~0.28 ms).
        let ms = (us.wrapping_sub(self.low_at[i]).max(280)) as f32 / 1000.0;
        let t = (log2(dist / ms) - log2(SLOW)) / (log2(FAST) - log2(SLOW));
        (1.0 + 126.0 * t.clamp(0.0, 1.0) + 0.5) as u8
    }

    /// Sends what changed: notes of the keys pressed and released since the last call. `code`
    /// gives the keycode each key holds; `physical` the physical key behind a virtual one.
    pub fn update(&mut self, code: impl Fn(usize) -> u16, physical: impl Fn(usize) -> usize, m: &Matrix, us: u32, muted: bool) {
        let mut sustain = false;
        for i in 0..KEYS {
            let held = if muted { kc::NO } else { code(i) };
            let kind = match kc::classify(held) {
                Kind::Midi(n) => Some(n),
                _ => None,
            };
            match (self.sent[i], kind) {
                // A note key pressed.
                (NONE, Some(n)) if n < 0x80 => {
                    let note = n as i16 + 12 * self.octave as i16;
                    if !(0..0x80).contains(&note) {
                        continue;
                    }
                    let p = physical(i);
                    let vel = if p < N { self.velocity(p, m, us) } else { VIRTUAL_VELOCITY };
                    self.push([0x09, 0x90, note as u8, vel]);
                    self.sent[i] = note as u8;
                    if p < N {
                        // A Rapid Trigger bounce starts from here.
                        self.low[p] = m.depth(p);
                    }
                }
                // A control key pressed.
                (NONE, Some(n)) => {
                    self.sent[i] = CONTROL;
                    let code = kc::MIDI + n as u16;
                    if code == kc::MIDI_OCTAVE_DOWN {
                        self.octave = (self.octave - 1).max(-MAX_OCTAVES);
                    } else if code == kc::MIDI_OCTAVE_UP {
                        self.octave = (self.octave + 1).min(MAX_OCTAVES);
                    }
                    sustain |= code == kc::MIDI_SUSTAIN;
                }
                (CONTROL, Some(n)) => sustain |= kc::MIDI + n as u16 == kc::MIDI_SUSTAIN,
                (CONTROL, None) => self.sent[i] = NONE,
                (NONE, None) => {}
                // A sounding note: until its key is released.
                (_, Some(n)) if n < 0x80 => {}
                (note, _) => {
                    self.push([0x08, 0x80, note, 0x40]);
                    self.sent[i] = NONE;
                }
            }
        }
        if sustain != self.sustain {
            self.sustain = sustain;
            self.push([0x0B, 0xB0, 64, if sustain { 127 } else { 0 }]);
        }
    }

    fn push(&mut self, p: [u8; 4]) {
        if self.len < QUEUE {
            self.queue[self.len] = p;
            self.len += 1;
        }
    }

    /// Sends the waiting events (as many as fit in one packet).
    pub fn flush<B: UsbBus>(&mut self, usb: &MidiClass<B>) {
        if self.len == 0 {
            return;
        }
        let n = self.len.min(16);
        let mut buf = [0u8; 64];
        for (k, p) in self.queue[..n].iter().enumerate() {
            buf[4 * k..4 * k + 4].copy_from_slice(p);
        }
        if usb.ep_in.write(&buf[..4 * n]).is_ok() {
            self.queue.copy_within(n..self.len, 0);
            self.len -= n;
        }
    }
}

/// log2, to about 0.01 (enough for a velocity).
fn log2(x: f32) -> f32 {
    let bits = x.max(1e-6).to_bits();
    let exp = ((bits >> 23) & 0xFF) as i32 - 127;
    let m = f32::from_bits((bits & 0x007F_FFFF) | 0x3F80_0000) - 1.0;
    exp as f32 + m * (1.4425 - 0.4425 * m)
}

/// USB MIDI 1.0 device: an audio control interface and a MIDI streaming one with a single
/// embedded OUT jack (keyboard → host) on a bulk IN endpoint.
pub struct MidiClass<'a, B: UsbBus> {
    control: InterfaceNumber,
    streaming: InterfaceNumber,
    ep_in: EndpointIn<'a, B>,
}

impl<'a, B: UsbBus> MidiClass<'a, B> {
    pub fn new(alloc: &'a UsbBusAllocator<B>) -> Self {
        // High speed: bulk endpoints are 512 bytes.
        Self { control: alloc.interface(), streaming: alloc.interface(), ep_in: alloc.bulk(512) }
    }
}

const AUDIO: u8 = 0x01;
const AUDIO_CONTROL: u8 = 0x01;
const MIDI_STREAMING: u8 = 0x03;
const CS_INTERFACE: u8 = 0x24;
const CS_ENDPOINT: u8 = 0x25;

impl<B: UsbBus> UsbClass<B> for MidiClass<'_, B> {
    fn get_configuration_descriptors(&self, w: &mut DescriptorWriter) -> usb_device::Result<()> {
        w.interface(self.control, AUDIO, AUDIO_CONTROL, 0)?;
        // AC header: ADC 1.00, 9 bytes in all, one streaming interface.
        w.write(CS_INTERFACE, &[0x01, 0x00, 0x01, 9, 0, 1, u8::from(self.streaming)])?;
        w.interface(self.streaming, AUDIO, MIDI_STREAMING, 0)?;
        // MS header: MSC 1.00; this, the jacks and the endpoint descriptors (7 + 6 + 9 + 9 + 5).
        w.write(CS_INTERFACE, &[0x01, 0x00, 0x01, 36, 0])?;
        // External IN jack 1 (the keys) → embedded OUT jack 2 (to the host).
        w.write(CS_INTERFACE, &[0x02, 0x02, 1, 0])?;
        w.write(CS_INTERFACE, &[0x03, 0x01, 2, 1, 1, 1, 0])?;
        // Audio-class endpoint: bRefresh, bSynchAddress.
        w.endpoint_ex(&self.ep_in, |b| {
            b[..2].copy_from_slice(&[0, 0]);
            Ok(2)
        })?;
        w.write(CS_ENDPOINT, &[0x01, 1, 2])
    }
}
