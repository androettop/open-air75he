//! Firmware for the NuPhy Air75 HE (AT32F405).
//!
//! USB interfaces: 0 boot keyboard, 1 vendor 64 B (QMK OpenRGB, config protocol 0x40..0x4F,
//! `55 06` = enter bootloader), 2 consumer keys. Boot is "armed" (IAP bit set) until USB has been
//! configured and stable; a hang, fault or 10 s without enumeration falls back to the bootloader.

#![no_std]
#![no_main]

mod clock;
mod config;
mod confproto;
mod effects;
mod gamma;
mod keyboard;
mod keycodes;
mod keymap;
mod led_layout;
mod led_table;
mod leds;
mod light;
mod matrix;
mod effect_tables;
mod openrgb;
mod safety;
mod sensors;
mod switch;
mod usb_at32;

use cortex_m::peripheral::{DCB, DWT};
use cortex_m_rt::{entry, exception, ExceptionFrame};
use synopsys_usb_otg::UsbBus;
use usb_device::prelude::*;
use usbd_hid::descriptor::{MediaKeyboardReport, SerializedDescriptor};
use usbd_hid::hid_class::HIDClass;

const APP_BASE: u32 = 0x0800_5000;

/// Time without enumerating before falling back to the bootloader.
/// Bootloader request; the full packet keeps it apart from LED_FRAME (also 0x55).
/// Keyboard with N-key rollover: modifiers, LED output, and a bitmap of usages 0x00..0x7F.
const NKRO_REPORT_DESC: &[u8] = &[
    0x05, 0x01, 0x09, 0x06, 0xA1, 0x01, // Generic Desktop / Keyboard / Application
    0x05, 0x07, 0x19, 0xE0, 0x29, 0xE7, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02, // modifiers
    0x05, 0x08, 0x19, 0x01, 0x29, 0x05, 0x95, 0x05, 0x75, 0x01, 0x91, 0x02, // LEDs
    0x95, 0x01, 0x75, 0x03, 0x91, 0x01, // LED padding
    0x05, 0x07, 0x19, 0x00, 0x29, 0x7F, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x96, 0x80, 0x00, 0x81, 0x02, // keys
    0xC0,
];
const ENTER_BOOTLOADER: [u8; 9] = [0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01];
const RESCUE_MS: u32 = 10_000;

/// Vendor interface (QMK OpenRGB layout): usage page 0xFF60, usage 0x61, 64 B reports.
const OPENRGB_REPORT_DESC: &[u8] = &[
    0x06, 0x60, 0xFF, // Usage Page (0xFF60)
    0x09, 0x61, //       Usage (0x61)
    0xA1, 0x01, //       Collection (Application)
    0x09, 0x62, //         Usage (0x62)
    0x15, 0x00, //         Logical Minimum (0)
    0x26, 0xFF, 0x00, //   Logical Maximum (255)
    0x95, 0x40, //         Report Count (64)
    0x75, 0x08, //         Report Size (8)
    0x81, 0x02, //         Input (Data,Var,Abs)
    0x09, 0x63, //         Usage (0x63)
    0x15, 0x00, //         Logical Minimum (0)
    0x26, 0xFF, 0x00, //   Logical Maximum (255)
    0x95, 0x40, //         Report Count (64)
    0x75, 0x08, //         Report Size (8)
    0x91, 0x02, //         Output (Data,Var,Abs)
    0xC0, //             End Collection
];

static mut EP_MEMORY: [u32; 1024] = [0; 1024];

// Runs before RAM init: mask interrupts and point VTOR at our vector table, in case the
// bootloader left something enabled.
core::arch::global_asm!(
    ".section .text.__pre_init, \"ax\"",
    ".global __pre_init",
    ".type __pre_init, %function",
    ".thumb_func",
    "__pre_init:",
    "cpsid i",
    "ldr r0, =0xE000ED08",
    "ldr r1, ={app_base}",
    "str r1, [r0]",
    "bx lr",
    app_base = const APP_BASE,
);

struct State {
    global: config::Global,
    /// Active mode: set by the switch, overridable by the host or a `MODE` key until the
    /// switch moves again.
    mode: u8,
    /// Working copy of the active mode, plus all modes in RAM.
    cfg: config::Config,
    modes: [config::Config; config::MODES],
    matrix: matrix::Matrix,
    rgb: openrgb::OpenRgb,
    light: light::LightState,
    lights: leds::Leds,
}

impl State {
    /// Applies `cfg` to the matrix and the lights.
    fn apply_mode(&mut self) {
        self.matrix.settings = self.cfg.keys;
        self.light = self.cfg.light;
        self.lights.set_brightness(self.cfg.brightness);
    }

    fn apply_travel(&mut self) {
        for (i, &t) in self.global.travel.iter().enumerate() {
            if t > 0 {
                self.matrix.travel[i] = t;
            }
        }
    }

    fn capture_lighting(&mut self) {
        self.cfg.light = self.light;
        self.cfg.brightness = self.lights.brightness();
    }

    /// Writes all modes to flash.
    fn save_mode(&mut self) {
        self.capture_lighting();
        self.modes[self.mode as usize] = self.cfg;
        for (i, p) in self.modes.iter().enumerate() {
            p.save(i);
        }
    }

    /// Switches mode; unsaved changes to the previous one are kept in RAM.
    fn switch_mode(&mut self, p: u8) -> bool {
        if p == self.mode || p as usize >= config::MODES {
            return false;
        }
        self.capture_lighting();
        self.modes[self.mode as usize] = self.cfg;
        self.mode = p;
        self.cfg = self.modes[p as usize];
        self.apply_mode();
        true
    }
}

#[entry]
fn main() -> ! {
    // Arm before anything else can hang.
    safety::arm();

    if !clock::init_216mhz() {
        safety::enter_bootloader();
    }

    let mut cp = cortex_m::Peripherals::take().unwrap();
    cp.DCB.enable_trace();
    DWT::unlock();
    cp.DWT.enable_cycle_counter();
    let _ = DCB::is_debugger_attached();

    sensors::init();
    let mut sw = switch::Switch::init();
    let mut frame: sensors::Frame = [[[0; sensors::CHANNELS]; sensors::POSITIONS]; sensors::ADCS];

    let global = config::Global::load();
    let mode = sw.position();
    let modes = [config::Config::load(0), config::Config::load(1), config::Config::load(2)];
    let mut st = State {
        cfg: modes[mode as usize],
        modes,
        global,
        mode,
        matrix: matrix::Matrix::new(),
        rgb: openrgb::OpenRgb::new(),
        light: light::LightState::DEFAULT,
        lights: leds::Leds::new(),
    };
    st.apply_travel();
    st.lights.set_cal(st.global.color);
    // Colour calibration changed by the host; written on the next SAVE.
    #[cfg(not(feature = "scanner"))]
    let mut global_dirty = false;
    #[cfg(not(feature = "scanner"))]
    if leds::init() {
        st.apply_mode();
        st.lights.flush_blocking();
    }
    #[cfg(feature = "scanner")]
    st.apply_mode();
    let mut last_flush_ms: u32 = 0;

    #[cfg(not(feature = "scanner"))]
    let mut fx = effects::Effects::new();
    #[cfg(not(feature = "scanner"))]
    let mut kbd = keyboard::Keyboard::new();
    #[cfg(not(feature = "scanner"))]
    let mut pending_report = false;
    #[cfg(not(feature = "scanner"))]
    let mut pending_consumer = false;
    // Changes made from the keyboard itself (lighting, game mode) are saved after a few seconds.
    #[cfg(not(feature = "scanner"))]
    let mut dirty_at: Option<u32> = None;
    // Host-requested mute (key test, calibration): no key reports until this time.
    #[cfg(not(feature = "scanner"))]
    let mut mute_until: Option<u32> = None;
    #[cfg(feature = "scanner")]
    let mut chunk: usize = 0;
    #[cfg(feature = "scanner")]
    let mut last_scan_ms: u32 = 0;

    #[allow(static_mut_refs)]
    let ep_memory: &'static mut [u32] = unsafe { &mut EP_MEMORY };
    let bus = UsbBus::new(usb_at32::At32OtgHs, ep_memory);

    let mut keyboard = HIDClass::new(&bus, NKRO_REPORT_DESC, 1);
    // OpenRGB requires this to be interface 1.
    let mut vendor = HIDClass::new(&bus, OPENRGB_REPORT_DESC, 1);
    let mut media = HIDClass::new(&bus, MediaKeyboardReport::desc(), 1);

    let mut dev = UsbDeviceBuilder::new(&bus, UsbVidPid(0x19f5, 0x6120))
        .strings(&[StringDescriptors::default()
            .manufacturer("open-air75he")
            .product("Air75 HE (Rust)")
            .serial_number("rust-0001")])
        .unwrap()
        .max_packet_size_0(64)
        .unwrap()
        .device_release(0x0002)
        .build();

    // Millisecond clock; the cycle counter wraps every ~20 s at 216 MHz.
    let mut last = DWT::cycle_count();
    let mut acc: u32 = 0;
    let mut ms: u32 = 0;
    let mut configured_at: Option<u32> = None;
    let mut disarmed = false;
    let mut buf = [0u8; 64];
    // Diagnostics (command 0x54): loop iterations and LED frames per second.
    let mut diag = confproto::Diag::default();
    let mut diag_acc = confproto::Diag::default();
    let mut diag_since = 0u32;

    loop {
        let t_usb = DWT::cycle_count();
        dev.poll(&mut [&mut keyboard, &mut vendor, &mut media]);
        diag_acc.cyc[0] += DWT::cycle_count().wrapping_sub(t_usb);

        let now = DWT::cycle_count();
        acc += now.wrapping_sub(last);
        last = now;
        while acc >= clock::SYSCLK_HZ / 1000 {
            acc -= clock::SYSCLK_HZ / 1000;
            ms += 1;
        }

        // The host writes LED state (Caps/Num Lock) to the keyboard and media OUT endpoints. All OUT
        // endpoints share one RX FIFO, so an unread packet there would block the vendor endpoint.
        let _ = keyboard.pull_raw_output(&mut buf);
        let _ = media.pull_raw_output(&mut buf);

        if let Ok(n) = vendor.pull_raw_output(&mut buf) {
            if n >= 9 && buf[..9] == ENTER_BOOTLOADER {
                safety::enter_bootloader();
            }
            #[cfg(not(feature = "scanner"))]
            if n > 0 {
                if confproto::is_config_cmd(buf[0]) {
                    let brightness = st.lights.brightness();
                    let (resp, after) = confproto::handle(
                        &buf[..n],
                        confproto::Ctx {
                            cfg: &mut st.cfg,
                            matrix: &mut st.matrix,
                            kbd: &kbd,
                            mode: st.mode,
                            switch_position: sw.position(),
                            brightness,
                            light: &mut st.light,
                            diag: confproto::Diag { ms, ..diag },
                            leds: &st.lights,
                            color: st.global.color,
                        },
                    );
                    let _ = vendor.push_raw_input(&resp);
                    match after {
                        confproto::After::Nothing => {}
                        confproto::After::Save => {
                            st.save_mode();
                            if global_dirty {
                                global_dirty = false;
                                st.global.save();
                            }
                        }
                        confproto::After::Reset => {
                            st.cfg = config::Config::factory(st.mode as usize);
                            st.apply_mode();
                            st.save_mode();
                        }
                        confproto::After::Mode(p) => {
                            if st.switch_mode(p) {
                                kbd.reset_layers();
                                pending_report = true;
                            }
                        }
                        confproto::After::Options { brightness } => {
                            st.lights.set_brightness(brightness);
                        }
                        confproto::After::CalibrationStart => st.matrix.start_calibration(),
                        confproto::After::CalibrationFinish => {
                            st.matrix.finish_calibration();
                            st.global.travel = st.matrix.travel;
                            st.global.save();
                        }
                        confproto::After::ColorCal(cal) => {
                            st.lights.set_cal(cal);
                            st.global.color = cal;
                            global_dirty = true;
                        }
                        confproto::After::Mute(on) => {
                            mute_until = if on { Some(ms.wrapping_add(1_500)) } else { None };
                            pending_report = true;
                            pending_consumer = true;
                        }
                        confproto::After::CalibrationClear => {
                            st.global.travel = [0; matrix::N];
                            st.global.save();
                            st.matrix.travel = matrix::Matrix::new().travel;
                        }
                    }
                } else if let Some(resp) = st.rgb.handle(&buf[..n], &mut st.light, &mut st.lights) {
                    let _ = vendor.push_raw_input(&resp);
                }
                if st.rgb.save_requested {
                    st.rgb.save_requested = false;
                    st.save_mode();
                }
            }
        }

        // Scanner mode: every 10 ms send all raw sensor values as 9 reports [0xA5, n, 31 x u16 LE].
        // Flat index = adc * 128 + position * 16 + channel.
        #[cfg(feature = "scanner")]
        if dev.state() == UsbDeviceState::Configured {
            if chunk == 0 && ms.wrapping_sub(last_scan_ms) >= 10 {
                sensors::scan(&mut frame, sensors::POSITIONS);
                last_scan_ms = ms;
                chunk = 1;
            }
            if chunk > 0 {
                let i = chunk - 1;
                let mut rep = [0u8; 64];
                rep[0] = 0xA5;
                rep[1] = i as u8;
                for k in 0..31 {
                    let idx = i * 31 + k;
                    if idx < sensors::ADCS * sensors::POSITIONS * sensors::CHANNELS {
                        let v = frame[idx / 128][(idx / 16) % 8][idx % 16];
                        rep[2 + 2 * k] = v as u8;
                        rep[3 + 2 * k] = (v >> 8) as u8;
                    }
                }
                if vendor.push_raw_input(&rep).is_ok() {
                    chunk = if chunk >= 9 { 0 } else { chunk + 1 };
                }
            }
        }

        #[cfg(not(feature = "scanner"))]
        {
            if let Some(pos) = sw.poll(ms) {
                if st.switch_mode(pos) {
                    kbd.reset_layers();
                    pending_report = true;
                    pending_consumer = true;
                }
            }
            let t0 = DWT::cycle_count();
            // Keys of each mux position are processed, and the LEDs fed, while SPI reads the next one.
            st.matrix.begin_scan();
            {
                let (matrix, lights) = (&mut st.matrix, &mut st.lights);
                sensors::scan_with(&mut frame, 4, |f, ready| {
                    // Two keys per slot (~0.5 µs each; a frame takes ~1.2 µs).
                    matrix.process_ready(f, ready);
                    matrix.process_ready(f, ready);
                    lights.poll_step();
                });
            }
            let t1 = DWT::cycle_count();
            st.matrix.finish_scan(&frame);
            let t2 = DWT::cycle_count();
            fx.observe(&st.matrix, &st.light);
            fx.render(&st.light, &mut st.lights, ms);
            let t3 = DWT::cycle_count();
            diag_acc.cyc[1] += t1.wrapping_sub(t0);
            diag_acc.cyc[2] += t2.wrapping_sub(t1);
            diag_acc.cyc[3] += t3.wrapping_sub(t2);
            if mute_until.is_some_and(|t| ms.wrapping_sub(t) < 0x8000_0000) {
                // Mute expired (host page closed): resend the real state.
                mute_until = None;
                pending_report = true;
                pending_consumer = true;
            }
            let muted = mute_until.is_some();
            let mut ev = kbd.update(&st.matrix, &st.cfg, ms);
            if muted {
                ev = keyboard::Events { report_changed: ev.report_changed, ..Default::default() };
            }
            if ev.report_changed {
                pending_report = true;
                pending_consumer = true;
            }
            if ev.bootloader {
                safety::enter_bootloader();
            }
            for &action in &ev.rgb[..ev.rgb_count] {
                if action == keycodes::RGB_COLOR_MODE {
                    st.global.color.precise = !st.global.color.precise;
                    st.lights.set_cal(st.global.color);
                    global_dirty = true;
                } else {
                    rgb_action(action, &mut st.light, &mut st.lights);
                }
                dirty_at = Some(ms);
            }
            if ev.toggle_game_mode {
                st.cfg.game_mode = !st.cfg.game_mode;
                pending_report = true;
                dirty_at = Some(ms);
            }
            if let Some(p) = ev.mode {
                if st.switch_mode(p) {
                    kbd.reset_layers();
                    pending_report = true;
                    pending_consumer = true;
                }
            }
            if dirty_at.is_some_and(|t| ms.wrapping_sub(t) > 3_000) {
                dirty_at = None;
                st.save_mode();
                if global_dirty {
                    global_dirty = false;
                    st.global.save();
                }
            }
            if dev.state() == UsbDeviceState::Configured {
                if pending_report {
                    let rep = if muted { [0; keyboard::NKRO_LEN] } else { kbd.keyboard_report(&st.cfg) };
                    if keyboard.push_raw_input(&rep).is_ok() {
                        // A report carrying an LT tap needs a follow-up release.
                        pending_report = kbd.tap_sent();
                    }
                }
                if pending_consumer {
                    let rep = MediaKeyboardReport { usage_id: if muted { 0 } else { kbd.consumer_usage() } };
                    if media.push_input(&rep).is_ok() {
                        pending_consumer = false;
                    }
                }
            }
        }

        let t_led = DWT::cycle_count();
        st.lights.poll_step();
        diag_acc.cyc[4] += DWT::cycle_count().wrapping_sub(t_led);
        diag_acc.loops += 1;
        if ms.wrapping_sub(diag_since) >= 1000 {
            diag = diag_acc;
            diag_acc = confproto::Diag::default();
            diag_since = ms;
        }
        // 50 LED frames per second.
        if ms.wrapping_sub(last_flush_ms) >= 20 && st.lights.flush() {
            last_flush_ms = ms;
            diag_acc.frames += 1;
        }

        match dev.state() {
            UsbDeviceState::Configured => {
                let t0 = *configured_at.get_or_insert(ms);
                if !disarmed && ms - t0 > 3_000 {
                    safety::disarm();
                    disarmed = true;
                }
            }
            _ => {
                configured_at = None;
                if !disarmed && ms > RESCUE_MS {
                    safety::enter_bootloader();
                }
            }
        }
    }
}

/// Lighting key actions.
#[cfg(not(feature = "scanner"))]
fn rgb_action(code: u16, light: &mut light::LightState, lights: &mut leds::Leds) {
    let k = &mut light.key;
    match code {
        keycodes::RGB_BRIGHTER => lights.set_brightness(lights.brightness().saturating_add(32)),
        keycodes::RGB_DIMMER => lights.set_brightness(lights.brightness().saturating_sub(32)),
        keycodes::RGB_TOGGLE => lights.set_brightness(if lights.brightness() > 0 { 0 } else { 128 }),
        keycodes::RGB_HUE_UP | keycodes::RGB_HUE_DOWN => {
            k.hue = if code == keycodes::RGB_HUE_UP { k.hue.wrapping_add(16) } else { k.hue.wrapping_sub(16) };
            k.sat = 255;
            k.dir &= !2; // no longer multicolour
        }
        keycodes::RGB_NEXT_EFFECT => k.mode = light::next_key_mode(k.mode),
        keycodes::RGB_NEXT_SIDE => light.side.mode = light::next_side_mode(light.side.mode),
        keycodes::RGB_SPEED_UP => k.speed = k.speed.saturating_add(32),
        keycodes::RGB_SPEED_DOWN => k.speed = k.speed.saturating_sub(32),
        c if (keycodes::RGB_PRESET..keycodes::RGB_PRESET + 10).contains(&c) => {
            // Solid colour on keys and side bars (preset 0 turns them off).
            let (r, g, b) = leds::PRESETS[(c - keycodes::RGB_PRESET) as usize];
            let (h, s, v) = openrgb::rgb_to_hsv(r, g, b);
            *k = light::KeyLight { mode: light::KEY_STATIC, hue: h, sat: s, val: v.max(1), speed: k.speed, dir: k.dir & 1 };
            light.side = light::SideLight { mode: if v == 0 { light::SIDE_OFF } else { light::SIDE_STATIC }, hue: h, sat: s, val: v.max(1), speed: light.side.speed, rainbow: false };
            if v == 0 {
                k.val = 0;
            }
        }
        _ => {}
    }
}

#[exception]
unsafe fn HardFault(_ef: &ExceptionFrame) -> ! {
    safety::enter_bootloader()
}

#[exception]
unsafe fn DefaultHandler(_irqn: i16) {
    safety::enter_bootloader()
}

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    safety::enter_bootloader()
}
