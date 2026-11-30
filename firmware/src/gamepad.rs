//! Gamepad: keys bound to gamepad inputs drive a standard HID gamepad or an XInput (Xbox 360)
//! interface. Sticks and triggers follow each key's analog depth; buttons follow its actuation.
//!
//! The USB interface exists only while the gamepad is enabled, and its kind (HID or XInput) is
//! fixed at boot: changing either restarts the keyboard. XInput uses vendor class `FF/5D/01` and a
//! Microsoft OS 1.0 descriptor (compatible ID `XUSB10`), so Windows loads its own driver.

use usb_device::class::{ControlIn, ControlOut, UsbClass};
use usb_device::class_prelude::*;
use usb_device::control::{Recipient, RequestType};
use usb_device::descriptor::lang_id::LangID;
use usbd_hid::hid_class::HIDClass;

use crate::config::Config;
use crate::keyboard::Keyboard;
use crate::keycodes::{self as kc, Kind};
use crate::matrix::{Matrix, N};

pub const ENABLED: u8 = 1 << 0;
pub const XINPUT: u8 = 1 << 1;
/// Keys not bound to the gamepad keep typing while it is on.
pub const WITH_KEYBOARD: u8 = 1 << 2;
/// Keys bound to the gamepad send only gamepad input (otherwise also the key below them).
pub const EXCLUSIVE: u8 = 1 << 3;
/// Each stick's travel is limited to a circle (diagonals don't reach past full scale), like a
/// real stick, instead of the square that two keys make.
pub const CIRCULAR: u8 = 1 << 4;
pub const DEFAULT_FLAGS: u8 = WITH_KEYBOARD | EXCLUSIVE;

/// USB layout: no gamepad, HID gamepad or XInput.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Layout {
    None = 0,
    Hid = 1,
    XInput = 2,
}

impl Layout {
    pub fn from_flags(flags: u8) -> Self {
        match (flags & ENABLED != 0, flags & XINPUT != 0) {
            (false, _) => Layout::None,
            (true, false) => Layout::Hid,
            (true, true) => Layout::XInput,
        }
    }
}

/// No binding.
const NONE: u8 = 0xFF;
/// Depth (‰) below which sticks and triggers stay at rest, and where they reach full scale.
const DEAD: u32 = 40;
const FULL: u32 = 800;
/// How often bindings are re-resolved (layers can change them).
const REBIND_MS: u32 = 8;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub struct State {
    /// XInput bit order.
    pub buttons: u16,
    pub lt: u8,
    pub rt: u8,
    pub lx: i16,
    pub ly: i16,
    pub rx: i16,
    pub ry: i16,
}

pub struct Gamepad {
    pub flags: u8,
    /// On / off from the keyboard (`GAMEPAD_TOGGLE`); not saved.
    pub active: bool,
    /// Gamepad input of each key on the active layers (`NONE` = none).
    binds: [u8; N],
    bound: bool,
    rebind_at: u32,
    sent: Option<State>,
}

/// A stick position outside the unit circle, pulled back onto it (same direction).
fn circle((x, y): (i32, i32)) -> (i32, i32) {
    let r2 = (x as i64 * x as i64 + y as i64 * y as i64) as u64;
    const MAX: u64 = 32767;
    if r2 <= MAX * MAX {
        return (x, y);
    }
    let r = r2.isqrt() as i64;
    ((x as i64 * MAX as i64 / r) as i32, (y as i64 * MAX as i64 / r) as i32)
}

fn scale(depth: u16, max: u32) -> u32 {
    let d = (depth as u32).clamp(DEAD, FULL);
    (d - DEAD) * max / (FULL - DEAD)
}

impl Gamepad {
    pub const fn new(flags: u8) -> Self {
        Self { flags, active: true, binds: [NONE; N], bound: false, rebind_at: 0, sent: None }
    }

    /// The gamepad takes input now (enabled in the settings and on).
    pub fn on(&self) -> bool {
        self.flags & ENABLED != 0 && self.active
    }

    /// The keyboard is silenced: gamepad on and "keyboard along with gamepad" off.
    pub fn mutes_keyboard(&self) -> bool {
        self.on() && self.flags & WITH_KEYBOARD == 0
    }

    pub fn exclusive(&self) -> bool {
        self.flags & EXCLUSIVE != 0
    }

    /// Re-resolves bindings every few ms (only while on).
    pub fn update_bindings(&mut self, kbd: &Keyboard, cfg: &Config, ms: u32) {
        if !self.on() || ms.wrapping_sub(self.rebind_at) < REBIND_MS {
            return;
        }
        self.rebind_at = ms;
        let mut any = false;
        for (i, b) in self.binds.iter_mut().enumerate() {
            *b = match kc::classify(kbd.resolve(i, cfg)) {
                Kind::Gamepad(n) => {
                    any = true;
                    n
                }
                _ => NONE,
            };
        }
        self.bound = any;
    }

    pub fn state(&self, m: &Matrix) -> State {
        let mut s = State::default();
        if !self.on() || !self.bound {
            return s;
        }
        let (mut lx, mut ly, mut rx, mut ry) = (0i32, 0i32, 0i32, 0i32);
        for (i, &b) in self.binds.iter().enumerate() {
            if b == NONE {
                continue;
            }
            if b < 16 {
                if m.is_pressed(i) {
                    s.buttons |= 1 << b;
                }
                continue;
            }
            let depth = m.depth_permille(i);
            let axis = scale(depth, 32767) as i32;
            match b {
                0x10 => lx -= axis,
                0x11 => lx += axis,
                0x12 => ly += axis,
                0x13 => ly -= axis,
                0x14 => rx -= axis,
                0x15 => rx += axis,
                0x16 => ry += axis,
                0x17 => ry -= axis,
                0x18 => s.lt = s.lt.max(scale(depth, 255) as u8),
                0x19 => s.rt = s.rt.max(scale(depth, 255) as u8),
                _ => {}
            }
        }
        let c = |v: i32| v.clamp(-32767, 32767);
        let (mut l, mut r) = ((c(lx), c(ly)), (c(rx), c(ry)));
        if self.flags & CIRCULAR != 0 {
            l = circle(l);
            r = circle(r);
        }
        (s.lx, s.ly, s.rx, s.ry) = (l.0 as i16, l.1 as i16, r.0 as i16, r.1 as i16);
        s
    }

    /// The new state if it differs from the last one sent.
    pub fn changed(&self, s: State) -> bool {
        self.sent != Some(s)
    }

    pub fn mark_sent(&mut self, s: State) {
        self.sent = Some(s);
    }
}

/// HID gamepad: 16 buttons, X/Y/Z/Rz sticks (i16), Rx/Ry triggers (u8).
pub const HID_REPORT_DESC: &[u8] = &[
    0x05, 0x01, 0x09, 0x05, 0xA1, 0x01, // Generic Desktop / Game Pad / Application
    0x05, 0x09, 0x19, 0x01, 0x29, 0x10, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x10, 0x81, 0x02, // buttons
    0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x09, 0x32, 0x09, 0x35, // X, Y, Z, Rz
    0x16, 0x01, 0x80, 0x26, 0xFF, 0x7F, 0x75, 0x10, 0x95, 0x04, 0x81, 0x02, // sticks
    0x09, 0x33, 0x09, 0x34, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x02, 0x81, 0x02, // triggers
    0xC0,
];

/// HID button n ← XInput bit: A, B, X, Y, LB, RB, Back, Start, LS, RS, Guide, D-pad ↑↓←→.
const HID_BUTTONS: [u8; 15] = [12, 13, 14, 15, 8, 9, 5, 4, 6, 7, 10, 0, 1, 2, 3];

pub fn hid_report(s: &State) -> [u8; 12] {
    let mut buttons = 0u16;
    for (n, &bit) in HID_BUTTONS.iter().enumerate() {
        if s.buttons & (1 << bit) != 0 {
            buttons |= 1 << n;
        }
    }
    let mut r = [0u8; 12];
    r[0..2].copy_from_slice(&buttons.to_le_bytes());
    // HID Y axes grow downwards.
    for (k, v) in [s.lx, s.ly.saturating_neg(), s.rx, s.ry.saturating_neg()].iter().enumerate() {
        r[2 + 2 * k..4 + 2 * k].copy_from_slice(&v.to_le_bytes());
    }
    r[10] = s.lt;
    r[11] = s.rt;
    r
}

pub fn xinput_report(s: &State) -> [u8; 20] {
    let mut r = [0u8; 20];
    r[1] = 20;
    r[2..4].copy_from_slice(&s.buttons.to_le_bytes());
    r[4] = s.lt;
    r[5] = s.rt;
    for (k, v) in [s.lx, s.ly, s.rx, s.ry].iter().enumerate() {
        r[6 + 2 * k..8 + 2 * k].copy_from_slice(&v.to_le_bytes());
    }
    r
}

/// Vendor request code announced in the Microsoft OS string descriptor.
const MS_VENDOR_CODE: u8 = 0x90;
/// "MSFT100" + vendor code, as the string descriptor at index 0xEE.
const MS_OS_STRING: &str = "MSFT100\u{90}";
const MS_COMPAT_ID: u16 = 0x0004;

/// XInput (Xbox 360 controller) interface: 20-byte input reports, rumble/LED output discarded.
pub struct XInputClass<'a, B: UsbBus> {
    iface: InterfaceNumber,
    ep_in: EndpointIn<'a, B>,
    ep_out: EndpointOut<'a, B>,
}

impl<'a, B: UsbBus> XInputClass<'a, B> {
    pub fn new(alloc: &'a UsbBusAllocator<B>) -> Self {
        Self { iface: alloc.interface(), ep_in: alloc.interrupt(32, 1), ep_out: alloc.interrupt(32, 1) }
    }

    pub fn push(&self, report: &[u8]) -> bool {
        self.ep_in.write(report).is_ok()
    }

    fn compat_id(&self) -> [u8; 40] {
        let mut d = [0u8; 40];
        d[0] = 40; // dwLength
        d[4..6].copy_from_slice(&0x0100u16.to_le_bytes()); // bcdVersion
        d[6..8].copy_from_slice(&MS_COMPAT_ID.to_le_bytes());
        d[8] = 1; // bCount
        d[16] = u8::from(self.iface);
        d[17] = 0x01;
        d[18..24].copy_from_slice(b"XUSB10");
        d
    }
}

impl<B: UsbBus> UsbClass<B> for XInputClass<'_, B> {
    fn get_configuration_descriptors(&self, w: &mut DescriptorWriter) -> usb_device::Result<()> {
        w.interface(self.iface, 0xFF, 0x5D, 0x01)?;
        // Undocumented descriptor of the Xbox 360 controller (type 0x21), with our endpoints.
        let (i, o) = (u8::from(self.ep_in.address()), u8::from(self.ep_out.address()));
        w.write(0x21, &[0x00, 0x01, 0x01, 0x25, i, 0x14, 0x00, 0x00, 0x00, 0x00, 0x13, o, 0x08, 0x00, 0x00])?;
        w.endpoint(&self.ep_in)?;
        w.endpoint(&self.ep_out)
    }

    fn get_string(&self, index: StringIndex, _lang_id: LangID) -> Option<&str> {
        (u8::from(index) == 0xEE).then_some(MS_OS_STRING)
    }

    fn control_in(&mut self, xfer: ControlIn<B>) {
        let req = *xfer.request();
        if req.request_type == RequestType::Vendor && req.request == MS_VENDOR_CODE && req.recipient == Recipient::Device && req.index == MS_COMPAT_ID {
            let d = self.compat_id();
            let _ = xfer.accept_with(&d);
        }
    }

    fn endpoint_out(&mut self, addr: EndpointAddress) {
        if addr == self.ep_out.address() {
            let mut buf = [0u8; 32];
            let _ = self.ep_out.read(&mut buf);
        }
    }
}

/// The gamepad interface chosen at boot (or none).
pub enum GamepadUsb<'a, B: UsbBus> {
    None,
    Hid(HIDClass<'a, B>),
    XInput(XInputClass<'a, B>),
}

impl<B: UsbBus> GamepadUsb<'_, B> {
    /// Sends the state; false if the endpoint is busy.
    pub fn push(&self, s: &State) -> bool {
        match self {
            GamepadUsb::None => true,
            GamepadUsb::Hid(h) => h.push_raw_input(&hid_report(s)).is_ok(),
            GamepadUsb::XInput(x) => x.push(&xinput_report(s)),
        }
    }
}

macro_rules! delegate {
    ($self:ident, $c:ident => $e:expr, $none:expr) => {
        match $self {
            GamepadUsb::None => $none,
            GamepadUsb::Hid($c) => $e,
            GamepadUsb::XInput($c) => $e,
        }
    };
}

impl<B: UsbBus> UsbClass<B> for GamepadUsb<'_, B> {
    fn get_configuration_descriptors(&self, w: &mut DescriptorWriter) -> usb_device::Result<()> {
        delegate!(self, c => c.get_configuration_descriptors(w), Ok(()))
    }
    fn get_string(&self, index: StringIndex, lang_id: LangID) -> Option<&str> {
        delegate!(self, c => c.get_string(index, lang_id), None)
    }
    fn reset(&mut self) {
        delegate!(self, c => c.reset(), ())
    }
    fn poll(&mut self) {
        delegate!(self, c => c.poll(), ())
    }
    fn control_out(&mut self, xfer: ControlOut<B>) {
        delegate!(self, c => c.control_out(xfer), ())
    }
    fn control_in(&mut self, xfer: ControlIn<B>) {
        delegate!(self, c => c.control_in(xfer), ())
    }
    fn endpoint_setup(&mut self, addr: EndpointAddress) {
        delegate!(self, c => c.endpoint_setup(addr), ())
    }
    fn endpoint_out(&mut self, addr: EndpointAddress) {
        delegate!(self, c => c.endpoint_out(addr), ())
    }
    fn endpoint_in_complete(&mut self, addr: EndpointAddress) {
        delegate!(self, c => c.endpoint_in_complete(addr), ())
    }
}
