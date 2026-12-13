//! Firmware for the NuPhy Air75 HE (AT32F405).
//!
//! USB interfaces: 0 keyboard (NKRO), 1 vendor 64 B (QMK OpenRGB, config protocol 0x40..0x6E,
//! `55 06` = enter bootloader), 2 consumer keys, 3 mouse, 4 gamepad (HID or XInput) when
//! enabled, then MIDI (audio control and MIDI streaming). Boot is "armed" (IAP bit set) until USB has been configured and stable; a hang, fault
//! or 10 s without enumeration falls back to the bootloader.
//!
//! Safe mode: holding Esc while the keyboard powers up starts it without the gamepad interface
//! (and, later, without routines); the configurator shows it.

#![no_std]
#![no_main]

mod advkeys;
mod clock;
mod config;
mod confproto;
mod effects;
mod gamepad;
mod gamma;
mod keyboard;
mod keycodes;
mod keymap;
mod led_layout;
mod led_table;
mod leds;
mod light;
mod macros;
mod matrix;
mod midi;
mod mouse;
mod effect_tables;
mod openrgb;
mod routines;
mod safety;
mod security;
mod sensors;
mod slider;
mod stack;
mod store;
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
    /// Active mode: picked by the switch (when its position selects one), a `MODE` key, a routine
    /// or the host.
    mode: u8,
    /// The active mode changed: remember it for the next boot (saved a moment later).
    mode_changed: bool,
    /// Working copy of the active mode, plus all modes in RAM.
    cfg: config::Config,
    modes: [config::Config; config::MODES],
    matrix: matrix::Matrix,
    rgb: openrgb::OpenRgb,
    light: light::LightState,
    lights: leds::Leds,
    /// Macro being uploaded by the host.
    staging: macros::Staging,
    player: macros::Player,
    routines: routines::Routines,
    /// Routine being uploaded by the host.
    rstaging: routines::Staging,
    security: security::Security,
    gamepad: gamepad::Gamepad,
    status: confproto::Status,
    sliders: slider::Sliders,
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
        config::save_advanced(&self.modes);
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
        self.global.active_mode = p;
        self.mode_changed = true;
        true
    }
}

#[cfg(not(feature = "scanner"))]
static mut KBD: keyboard::Keyboard = keyboard::Keyboard::new();
#[cfg(not(feature = "scanner"))]
static mut FX: effects::Effects = effects::Effects::new();
#[cfg(not(feature = "scanner"))]
static mut MIDI: midi::Midi = midi::Midi::new();

/// The whole state lives in static memory: built in place at boot (no multi-KB temporaries on
/// the stack), and RAM use is visible at link time.
static mut STATE: core::mem::MaybeUninit<State> = core::mem::MaybeUninit::uninit();

/// Loads the configuration into `STATE`, field by field. Call once.
#[inline(never)]
/// The mode to start in: the one the switch's position selects, or else the last one used.
fn boot_mode(global: &config::Global, position: u8) -> u8 {
    match keycodes::classify(global.switch_keys[(position as usize).min(2)]) {
        keycodes::Kind::Mode(p) => p,
        _ => global.active_mode,
    }
    .min(config::MODES as u8 - 1)
}

fn init_state(position: u8) -> &'static mut State {
    use core::ptr::{addr_of, addr_of_mut};
    #[allow(static_mut_refs)]
    let p = unsafe { STATE.as_mut_ptr() };
    unsafe {
        // All zeros is a valid bit pattern for every field, so references into it are sound.
        core::ptr::write_bytes(p, 0, 1);
        addr_of_mut!((*p).global).write(config::Global::load());
        let mode = boot_mode(&*addr_of!((*p).global), position);
        for i in 0..config::MODES {
            (*addr_of_mut!((*p).modes[i])).load_into(i);
        }
        core::ptr::copy_nonoverlapping(addr_of!((*p).modes[mode as usize]), addr_of_mut!((*p).cfg), 1);
        addr_of_mut!((*p).mode).write(mode);
        addr_of_mut!((*p).matrix).write(matrix::Matrix::new());
        addr_of_mut!((*p).rgb).write(openrgb::OpenRgb::new());
        addr_of_mut!((*p).light).write(light::LightState::DEFAULT);
        addr_of_mut!((*p).lights).write(leds::Leds::new());
        addr_of_mut!((*p).staging).write(macros::Staging::new());
        addr_of_mut!((*p).routines).write(routines::Routines::new());
        addr_of_mut!((*p).security).write(security::Security::new());
        addr_of_mut!((*p).rstaging).write(routines::Staging::new());
        addr_of_mut!((*p).player).write(macros::Player::new());
        addr_of_mut!((*p).gamepad).write(gamepad::Gamepad::new((*p).global.gamepad));
        addr_of_mut!((*p).status).write(confproto::Status::default());
        addr_of_mut!((*p).sliders).write(slider::Sliders::new());
        &mut *p
    }
}

#[entry]
fn main() -> ! {
    // Arm before anything else can hang.
    safety::arm();
    stack::paint();

    if !clock::init_216mhz() {
        safety::enter_bootloader();
    }

    let mut cp = cortex_m::Peripherals::take().unwrap();
    stack::guard(&mut cp.MPU);
    cp.DCB.enable_trace();
    DWT::unlock();
    cp.DWT.enable_cycle_counter();
    let _ = DCB::is_debugger_attached();

    sensors::init();
    let mut sw = switch::Switch::init();
    let mut frame: sensors::Frame = [[[0; sensors::CHANNELS]; sensors::POSITIONS]; sensors::ADCS];

    let st = init_state(sw.position());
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

    // Measure the rest baseline before USB starts, to know whether Esc is held (safe mode), which
    // decides the USB interfaces.
    #[cfg(not(feature = "scanner"))]
    {
        while !st.matrix.baseline_ready() {
            st.matrix.begin_scan();
            sensors::scan_with(&mut frame, 4, |_, _| {});
            st.matrix.finish_scan(&frame);
        }
        let esc = keymap::KEYS.iter().position(|k| k.hid == 0x29).unwrap_or(0);
        st.status.safe_mode = st.matrix.held_at_boot(esc);
        // Safe mode: routines don't run.
        st.routines.disabled = st.status.safe_mode;
    }
    // Macros and routines: loaded now, or once the passphrase is typed. Safe mode: neither.
    #[cfg(not(feature = "scanner"))]
    {
        let encrypted = st.security.init();
        if st.status.safe_mode {
            st.security.skip();
            store::disable();
        } else if !encrypted {
            store::load(None, 0);
        }
        st.routines.reload();
    }
    let layout = if st.status.safe_mode { gamepad::Layout::None } else { gamepad::Layout::from_flags(st.global.gamepad) };
    st.status.usb_layout = layout as u8;

    #[cfg(not(feature = "scanner"))]
    #[allow(static_mut_refs)]
    let fx = unsafe { &mut FX };
    #[cfg(not(feature = "scanner"))]
    #[allow(static_mut_refs)]
    let kbd = unsafe { &mut KBD };
    #[cfg(not(feature = "scanner"))]
    #[allow(static_mut_refs)]
    let midi_keys = unsafe { &mut MIDI };
    #[cfg(not(feature = "scanner"))]
    let mut pending_report = false;
    #[cfg(not(feature = "scanner"))]
    let mut pending_consumer = false;
    #[cfg(not(feature = "scanner"))]
    let mut mouse_keys = mouse::Mouse::new();
    #[cfg(not(feature = "scanner"))]
    let mut was_capturing = false;
    #[cfg(not(feature = "scanner"))]
    let mut pending_mouse: Option<[u8; mouse::REPORT_LEN]> = None;
    // Restart requested by the host (new USB interfaces).
    #[cfg(not(feature = "scanner"))]
    let mut restart_at: Option<u32> = None;
    // Changes made from the keyboard itself (lighting, game mode) are saved after a few seconds.
    #[cfg(not(feature = "scanner"))]
    let mut dirty_at: Option<u32> = None;
    let mut mode_saved_at: Option<u32> = None;
    // Magnetic field view open on the host: until when, and the LEDs' full-colour counts.
    #[cfg(not(feature = "scanner"))]
    let mut field_view: Option<(u32, Option<u16>)> = None;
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
    let mut mouse_hid = HIDClass::new_ep_in(&bus, mouse::REPORT_DESC, 1);
    let mut pad = match layout {
        gamepad::Layout::None => gamepad::GamepadUsb::None,
        gamepad::Layout::Hid => gamepad::GamepadUsb::Hid(HIDClass::new_ep_in(&bus, gamepad::HID_REPORT_DESC, 1)),
        gamepad::Layout::XInput => gamepad::GamepadUsb::XInput(gamepad::XInputClass::new(&bus)),
    };
    let mut midi_usb = midi::MidiClass::new(&bus);

    let mut dev = UsbDeviceBuilder::new(&bus, UsbVidPid(0x19f5, 0x6120))
        .strings(&[StringDescriptors::default()
            .manufacturer("open-air75he")
            .product("Air75 HE (open-air75he)")
            .serial_number("open-air75he-1")])
        .unwrap()
        .max_packet_size_0(64)
        .unwrap()
        // One release number per interface set: Windows caches descriptors per VID/PID/release.
        .device_release(0x0004 | (layout as u16) << 8)
        .build();

    // Millisecond clock; the cycle counter wraps every ~20 s at 216 MHz.
    let mut last = DWT::cycle_count();
    let mut acc: u32 = 0;
    let mut ms: u32 = 0;
    let mut configured_at: Option<u32> = None;
    let mut disarmed = false;
    let mut buf = [0u8; 64];
    let mut host_leds = 0u8;
    // Diagnostics (command 0x54): loop iterations and LED frames per second.
    let mut diag = confproto::Diag::default();
    let mut diag_acc = confproto::Diag::default();
    let mut diag_since = 0u32;

    loop {
        let t_usb = DWT::cycle_count();
        dev.poll(&mut [&mut keyboard, &mut vendor, &mut media, &mut mouse_hid, &mut pad, &mut midi_usb]);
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
        // Keyboard OUT report: 1 byte of host LEDs (Num, Caps, Scroll Lock).
        if let Ok(n) = keyboard.pull_raw_output(&mut buf) {
            if n >= 1 {
                host_leds = buf[0];
            }
        }
        let _ = media.pull_raw_output(&mut buf);

        if let Ok(n) = vendor.pull_raw_output(&mut buf) {
            // Handlers see a full 64-byte report: a short packet reads as zeros, never out of
            // bounds.
            let n = n.min(buf.len());
            buf[n..].fill(0);
            if n >= 9 && buf[..9] == ENTER_BOOTLOADER {
                safety::enter_bootloader();
            }
            #[cfg(not(feature = "scanner"))]
            if n > 0 {
                if confproto::is_config_cmd(buf[0]) {
                    let brightness = st.lights.brightness();
                    st.status.gamepad_flags = st.gamepad.flags;
                    st.status.gamepad_on = st.gamepad.on();
                    st.status.playing = st.player.playing();
                    let mode_names: [[u8; config::NAME_LEN]; config::MODES] = core::array::from_fn(|i| if i == st.mode as usize { st.cfg.name } else { st.modes[i].name });
                    let (resp, after) = confproto::handle(
                        &buf,
                        confproto::Ctx {
                            cfg: &mut st.cfg,
                            matrix: &mut st.matrix,
                            kbd,
                            staging: &mut st.staging,
                            routines: &mut st.routines,
                            rstaging: &mut st.rstaging,
                            security: &mut st.security,
                            status: st.status,
                            mode: st.mode,
                            switch_position: sw.position(),
                            brightness,
                            light: &mut st.light,
                            diag: confproto::Diag { ms, ..diag },
                            leds: &st.lights,
                            color: st.global.color,
                            mode_names,
                            switch_keys: st.global.switch_keys,
                            sliders: st.global.sliders,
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
                            st.cfg.set_factory(st.mode as usize);
                            st.apply_mode();
                            st.save_mode();
                        }
                        confproto::After::Mode(p) => {
                            if st.switch_mode(p) {
                                kbd.reset_layers();
                                pending_report = true;
                            }
                        }
                        confproto::After::Host(host) => st.lights.set_host(host),
                        confproto::After::Options { brightness } => {
                            st.lights.set_brightness(brightness);
                        }
                        confproto::After::CalibrationStart => st.matrix.start_calibration(),
                        confproto::After::MeasureRest => st.matrix.measure_rest(),
                        confproto::After::CalibrationFinish => {
                            st.matrix.finish_calibration();
                            st.global.travel = st.matrix.travel;
                            st.global.save();
                        }
                        confproto::After::TravelSave => {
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
                        confproto::After::MacroCommit { slot, erase } => {
                            if st.player.playing() == Some(slot) && st.player.stop() {
                                pending_report = true;
                                pending_consumer = true;
                            }
                            let _ = st.staging.commit(slot as usize, erase);
                        }
                        confproto::After::Record(on) => {
                            if on {
                                kbd.rec.start();
                            } else {
                                kbd.rec.stop();
                            }
                        }
                        confproto::After::RoutineCommit { slot, erase } => {
                            let _ = st.rstaging.commit(slot as usize, erase);
                            // Keys it was holding are released (they aren't tracked per routine).
                            if st.routines.reload_slot(slot as usize) && st.routines.release_all() {
                                pending_report = true;
                                pending_consumer = true;
                            }
                        }
                        confproto::After::RoutineRun(slot) => match slot {
                            Some(s) => st.routines.start(s as usize),
                            None => {
                                st.routines.stop_all();
                                if st.routines.release_all() {
                                    pending_report = true;
                                    pending_consumer = true;
                                }
                            }
                        },
                        confproto::After::Lock => lock(st),
                        confproto::After::MacroPlay(slot) => {
                            if st.player.stop() {
                                pending_report = true;
                                pending_consumer = true;
                            }
                            if let Some(s) = slot {
                                st.player.press(s);
                                st.player.release(s);
                            }
                        }
                        confproto::After::Gamepad(flags) => {
                            st.gamepad.flags = flags;
                            st.global.gamepad = flags;
                            st.global.save();
                            global_dirty = false;
                        }
                        confproto::After::Restart => restart_at = Some(ms.wrapping_add(100)),
                        confproto::After::SwitchKeys(keys) => {
                            st.global.switch_keys = keys;
                            st.global.save();
                            global_dirty = false;
                        }
                        confproto::After::Field { lights } => {
                            field_view = Some((ms.wrapping_add(1500), lights));
                        }
                        confproto::After::Sliders(sliders) => {
                            st.global.sliders = sliders;
                            st.global.save();
                            global_dirty = false;
                        }
                    }
                } else if let Some(resp) = st.rgb.handle(&buf, &mut st.light, &mut st.lights) {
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
            // Moving the switch presses what its new position is set to (by default, a mode).
            if let Some(pos) = sw.poll(ms) {
                let code = st.global.switch_keys[(pos as usize).min(2)];
                if macros::playable(code) {
                    st.routines.tap(code);
                } else {
                    let mut out = routines::Outputs::default();
                    out.key(code);
                    if apply_routine(&out, st, kbd, &mut global_dirty) {
                        dirty_at = Some(ms);
                    }
                    st.status.config_rev = st.status.config_rev.wrapping_add(1);
                }
                pending_report = true;
                pending_consumer = true;
            }
            // Remember the mode for the next boot, a few seconds after it last changed.
            if st.mode_changed {
                st.mode_changed = false;
                mode_saved_at = Some(ms);
            }
            if mode_saved_at.is_some_and(|t| ms.wrapping_sub(t) > 3_000) {
                mode_saved_at = None;
                st.global.save();
                global_dirty = false;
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
            st.routines.overlay(&mut st.lights, ms);
            st.security.overlay(&mut st.lights, ms);
            if field_view.is_some_and(|(t, _)| (t.wrapping_sub(ms) as i32) <= 0) {
                field_view = None;
            }
            st.matrix.hold_base = field_view.is_some();
            if let Some((_, Some(full))) = field_view {
                field_lights(&st.matrix, &mut st.lights, full);
            }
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
            // Passphrase or confirmation being typed: the keys are the keyboard's, none reach the host.
            let capturing = st.security.captures_keys();
            if capturing {
                if !was_capturing {
                    pending_report = true;
                    pending_consumer = true;
                }
                let event = st.security.step(&st.matrix, ms);
                if security_event(event, st) {
                    pending_report = true;
                    pending_consumer = true;
                }
            } else if was_capturing {
                // Keys still down from the passphrase must not type when released.
                kbd.swallow_held(&st.matrix);
            }
            was_capturing = capturing;
            let muted = mute_until.is_some() || capturing;
            let gp_keys = keyboard::GamepadKeys { on: st.gamepad.on(), exclusive: st.gamepad.exclusive() };
            let mut ev = if capturing { keyboard::Events::default() } else { kbd.update(&st.matrix, &st.cfg, gp_keys, ms) };
            if muted {
                ev = keyboard::Events { report_changed: ev.report_changed, mouse_changed: ev.mouse_changed, ..Default::default() };
            }
            if ev.report_changed {
                pending_report = true;
                pending_consumer = true;
            }
            // MIDI keys: notes with the velocity of the press.
            let us = ms.wrapping_mul(1000).wrapping_add(acc / (clock::SYSCLK_HZ / 1_000_000));
            midi_keys.track(&st.matrix, us);
            midi_keys.update(|i| kbd.held(i), |i| kbd.physical(i), &st.matrix, us, muted);
            if ev.bootloader {
                safety::enter_bootloader();
            }
            for &action in &ev.actions[..ev.action_count] {
                let saved = key_action(action, st, &mut global_dirty);
                if action == keycodes::NEXT_MODE {
                    if st.switch_mode((st.mode + 1) % config::MODES as u8) {
                        kbd.reset_layers();
                        pending_consumer = true;
                    }
                } else if saved {
                    dirty_at = Some(ms);
                }
                st.status.config_rev = st.status.config_rev.wrapping_add(1);
                pending_report = true;
            }
            if let Some(p) = ev.mode {
                if st.switch_mode(p) {
                    kbd.reset_layers();
                    pending_report = true;
                    pending_consumer = true;
                }
            }
            if let Some(n) = ev.macro_press {
                if st.player.press(n) {
                    pending_report = true;
                    pending_consumer = true;
                }
            }
            if let Some(n) = ev.macro_release {
                st.player.release(n);
            }
            // Macros advance one key at a time, once the previous change has been reported.
            if !pending_report && !pending_consumer && pending_mouse.is_none() && st.player.step(ms) {
                pending_report = true;
                pending_consumer = true;
            }
            // Routines: triggers, then at most one key change per loop (like macros).
            if !muted {
                let io = routines::Inputs {
                    matrix: &st.matrix,
                    ms,
                    layer_mask: kbd.layer_mask(),
                    mode: st.mode,
                    host_leds,
                    brightness: st.lights.brightness(),
                    gamepad_on: st.gamepad.on(),
                    key_effect: st.light.key.mode,
                };
                let free = !pending_report && !pending_consumer && pending_mouse.is_none();
                let mut out = routines::Outputs::default();
                st.routines.step(&io, free, &mut out);
                let changed = apply_routine(&out, st, kbd, &mut global_dirty);
                if out.held_changed || changed {
                    pending_report = true;
                    pending_consumer = true;
                }
                if changed {
                    dirty_at = Some(ms);
                    st.status.config_rev = st.status.config_rev.wrapping_add(1);
                }
            }
            // Touch sliders: follow the finger; send one step per loop, once the last one went out.
            st.sliders.update(&st.global.sliders, &st.matrix, ms);
            if !muted && !pending_report && !pending_consumer && !st.routines.tapping() {
                if let Some(code) = st.sliders.next(&st.global.sliders) {
                    if macros::playable(code) {
                        st.routines.tap(code);
                    } else {
                        let mut out = routines::Outputs::default();
                        out.key(code);
                        if apply_routine(&out, st, kbd, &mut global_dirty) {
                            dirty_at = Some(ms);
                        }
                        st.status.config_rev = st.status.config_rev.wrapping_add(1);
                    }
                    pending_report = true;
                    pending_consumer = true;
                }
            }
            // Keys held by macros and routines, for the reports.
            let mut extra = [0u16; 16];
            let mut n_extra = 0;
            for &c in st.player.held().iter().chain(st.routines.held()) {
                if n_extra < extra.len() {
                    extra[n_extra] = c;
                    n_extra += 1;
                }
            }
            let extra = &extra[..n_extra];
            let silenced = muted || st.gamepad.mutes_keyboard();
            let macro_buttons = extra.iter().fold(0u8, |b, &c| match keycodes::classify(c) {
                keycodes::Kind::Mouse(n) if n < 5 => b | 1 << n,
                _ => b,
            });
            if pending_mouse.is_none() && !silenced && (kbd.has_mouse_keys() || macro_buttons != 0 || !mouse_keys.idle()) {
                pending_mouse = mouse_keys.report(kbd, &st.matrix, macro_buttons, ms);
            }
            if layout != gamepad::Layout::None {
                st.gamepad.update_bindings(kbd, &st.cfg, ms);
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
                    let rep = if silenced { [0; keyboard::NKRO_LEN] } else { kbd.keyboard_report(&st.cfg, extra) };
                    if keyboard.push_raw_input(&rep).is_ok() {
                        // A report carrying an LT tap needs a follow-up release.
                        pending_report = kbd.tap_sent();
                    }
                }
                if pending_consumer {
                    let rep = MediaKeyboardReport { usage_id: if silenced { 0 } else { kbd.consumer_usage(extra) } };
                    if media.push_input(&rep).is_ok() {
                        pending_consumer = false;
                    }
                }
                if let Some(rep) = pending_mouse {
                    if mouse_hid.push_raw_input(&rep).is_ok() {
                        pending_mouse = None;
                    }
                }
                midi_keys.flush(&midi_usb);
                // Taps of the advanced keys end once every report carrying them has gone out.
                if !pending_report && !pending_consumer && pending_mouse.is_none() && kbd.taps_reported() {
                    pending_report = true;
                    pending_consumer = true;
                }
                if layout != gamepad::Layout::None {
                    let s = if muted { gamepad::State::default() } else { st.gamepad.state(&st.matrix) };
                    if st.gamepad.changed(s) && pad.push(&s) {
                        st.gamepad.mark_sent(s);
                    }
                }
            }
            // Restart once the reply went out, and only after the boot has been disarmed (or the
            // next boot would stay in the bootloader).
            if restart_at.is_some_and(|t| (ms.wrapping_sub(t) as i32) >= 0) && disarmed {
                cortex_m::peripheral::SCB::sys_reset();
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

/// Locks the encrypted data: macros and routines stop until the passphrase is typed again.
#[cfg(not(feature = "scanner"))]
fn lock(st: &mut State) {
    if st.security.encrypted() {
        st.routines.stop_all();
        st.routines.release_all();
        st.player.stop();
        st.security.lock();
        st.routines.reload();
    }
}

/// Applies a passphrase / confirmation result. Returns true if held keys were released.
#[cfg(not(feature = "scanner"))]
fn security_event(event: security::Event, st: &mut State) -> bool {
    use security::{Event, Purpose};
    match event {
        Event::None | Event::GaveUp => false,
        Event::Unlocked(key, session) => {
            store::load(Some(key), session);
            st.routines.reload();
            false
        }
        Event::Enabled(key, session) => {
            store::reseal_all(Some(key), session);
            false
        }
        Event::Confirmed(Purpose::Read) => false,
        Event::Confirmed(Purpose::Disable) => {
            store::reseal_all(None, 0);
            st.security.disabled();
            false
        }
        Event::Confirmed(Purpose::Wipe) => {
            st.routines.stop_all();
            let held = st.routines.release_all() | st.player.stop();
            store::wipe();
            st.security.wiped();
            st.routines.reload();
            held
        }
    }
}

/// Applies what routines asked for this loop. Returns true if a saved setting changed.
#[cfg(not(feature = "scanner"))]
fn apply_routine(out: &routines::Outputs, st: &mut State, kbd: &mut keyboard::Keyboard, global_dirty: &mut bool) -> bool {
    use keycodes::{self as kc, Kind};
    let mut changed = false;
    for &code in &out.keys[..out.key_count] {
        match kc::classify(code) {
            Kind::Rgb(_) | Kind::Action(_) => {
                if code == kc::NEXT_MODE {
                    if st.switch_mode((st.mode + 1) % config::MODES as u8) {
                        kbd.reset_layers();
                    }
                } else {
                    changed |= key_action(code, st, global_dirty);
                }
            }
            Kind::Mode(p) => {
                if st.switch_mode(p) {
                    kbd.reset_layers();
                }
            }
            Kind::Macro(n) => {
                st.player.press(n);
                st.player.release(n);
            }
            Kind::Momentary(l) | Kind::Toggle(l) => kbd.set_layer(l, 2),
            Kind::To(l) => kbd.set_layer(l, 3),
            Kind::Default(l) => kbd.default_layer = l.min(config::LAYERS as u8 - 1),
            // Never from a routine: a typo would lock the keyboard in update mode.
            _ => {}
        }
    }
    let l = &mut st.light;
    if let Some(b) = out.brightness {
        st.lights.set_brightness(b);
        changed = true;
    }
    if let Some(m) = out.key_effect {
        if light::KEY_MODES.contains(&m) {
            l.key.mode = m;
            changed = true;
        }
    }
    if let Some((h, s)) = out.key_color {
        l.key.hue = h;
        l.key.sat = s;
        l.key.dir &= !2;
        changed = true;
    }
    if let Some((h, s)) = out.side_color {
        l.side.hue = h;
        l.side.sat = s;
        l.side.rainbow = false;
        changed = true;
    }
    if let Some(v) = out.speed {
        l.key.speed = v;
        changed = true;
    }
    if let Some((layer, how)) = out.layer {
        kbd.set_layer(layer, how);
    }
    if let Some(m) = out.mode {
        if st.switch_mode(m) {
            kbd.reset_layers();
        }
    }
    if let Some(g) = out.gamepad {
        st.gamepad.active = match g {
            0 => false,
            1 => true,
            _ => !st.gamepad.active,
        };
    }
    if out.lock {
        lock(st);
    }
    if let Some(n) = out.macro_play {
        st.player.press(n);
        st.player.release(n);
    }
    changed
}

/// Lighting and settings keys. Returns true if the change is saved with the mode.
#[cfg(not(feature = "scanner"))]
fn key_action(code: u16, st: &mut State, global_dirty: &mut bool) -> bool {
    use keycodes as kc;
    match code {
        kc::RGB_COLOR_MODE => {
            st.global.color.precise = !st.global.color.precise;
            st.lights.set_cal(st.global.color);
            *global_dirty = true;
        }
        0x2100..=0x21FF => rgb_action(code, &mut st.light, &mut st.lights),
        kc::GAME_MODE => st.cfg.game_mode = !st.cfg.game_mode,
        kc::SNAP_TAP => st.cfg.snap_tap = !st.cfg.snap_tap,
        kc::LOCK => {
            lock(st);
            return false;
        }
        kc::GAMEPAD_TOGGLE => {
            st.gamepad.active = !st.gamepad.active;
            return false;
        }
        kc::PERF_RT..=kc::PERF_RT_COARSER => {
            perf_action(code, &mut st.cfg.keys);
            st.matrix.settings = st.cfg.keys;
        }
        _ => return false,
    }
    true
}

/// Performance keys: applied to every key of the mode, keeping per-key differences.
#[cfg(not(feature = "scanner"))]
fn perf_action(code: u16, keys: &mut [matrix::KeySettings; matrix::N]) {
    use keycodes as kc;
    use matrix::{RT, RT_CONTINUOUS};
    let flag = if code == kc::PERF_RT { RT } else { RT_CONTINUOUS };
    let enable = !keys.iter().all(|k| k.flags & flag != 0);
    for k in keys.iter_mut() {
        match code {
            kc::PERF_RT | kc::PERF_RT_CONTINUOUS => {
                if enable {
                    // Continuous RT needs Rapid Trigger.
                    k.flags |= flag | RT;
                } else {
                    k.flags &= !flag;
                    if flag == RT {
                        k.flags &= !RT_CONTINUOUS;
                    }
                }
            }
            // ±0.1 mm (7 units) actuation; ±3 units Rapid Trigger sensitivity.
            kc::PERF_ACTUATION_UP => k.actuation = k.actuation.saturating_sub(7),
            kc::PERF_ACTUATION_DOWN => k.actuation = k.actuation.saturating_add(7),
            kc::PERF_RT_FINER => {
                k.rt_press = k.rt_press.saturating_sub(3);
                k.rt_release = k.rt_release.saturating_sub(3);
            }
            _ => {
                k.rt_press = k.rt_press.saturating_add(3);
                k.rt_release = k.rt_release.saturating_add(3);
            }
        }
        *k = k.sanitized();
    }
}

/// Lighting key actions.
#[cfg(not(feature = "scanner"))]
fn rgb_action(code: u16, light: &mut light::LightState, lights: &mut leds::Leds) {
    use keycodes as kc;
    let k = &mut light.key;
    let side = &mut light.side;
    let step = |v: u8, up: bool, n: u8| if up { v.saturating_add(n) } else { v.saturating_sub(n) };
    match code {
        kc::RGB_BRIGHTER => lights.set_brightness(lights.brightness().saturating_add(32)),
        kc::RGB_DIMMER => lights.set_brightness(lights.brightness().saturating_sub(32)),
        kc::RGB_TOGGLE => lights.set_brightness(if lights.brightness() > 0 { 0 } else { 128 }),
        kc::RGB_HUE_UP | kc::RGB_HUE_DOWN => {
            k.hue = if code == kc::RGB_HUE_UP { k.hue.wrapping_add(16) } else { k.hue.wrapping_sub(16) };
            k.sat = 255;
            k.dir &= !2; // no longer multicolour
        }
        kc::RGB_SAT_UP | kc::RGB_SAT_DOWN => k.sat = step(k.sat, code == kc::RGB_SAT_UP, 32),
        kc::RGB_NEXT_EFFECT => k.mode = light::next_key_mode(k.mode),
        kc::RGB_PREV_EFFECT => k.mode = light::prev_key_mode(k.mode),
        kc::RGB_DIRECTION => k.dir ^= 1,
        kc::RGB_MULTICOLOR => k.dir ^= 2,
        kc::RGB_NEXT_SIDE => side.mode = light::next_side_mode(side.mode),
        kc::RGB_PREV_SIDE => side.mode = light::prev_side_mode(side.mode),
        kc::RGB_SPEED_UP => k.speed = k.speed.saturating_add(32),
        kc::RGB_SPEED_DOWN => k.speed = k.speed.saturating_sub(32),
        kc::RGB_SIDE_BRIGHTER | kc::RGB_SIDE_DIMMER => side.val = step(side.val, code == kc::RGB_SIDE_BRIGHTER, 32),
        kc::RGB_SIDE_HUE_UP | kc::RGB_SIDE_HUE_DOWN => {
            side.hue = if code == kc::RGB_SIDE_HUE_UP { side.hue.wrapping_add(16) } else { side.hue.wrapping_sub(16) };
            side.sat = 255;
            side.rainbow = false;
        }
        kc::RGB_SIDE_SPEED_UP | kc::RGB_SIDE_SPEED_DOWN => side.speed = step(side.speed, code == kc::RGB_SIDE_SPEED_UP, 32),
        kc::RGB_SIDE_MULTICOLOR => side.rainbow = !side.rainbow,
        c if (kc::RGB_KEY_EFFECT..kc::RGB_KEY_EFFECT + 0x20).contains(&c) => {
            let m = (c - kc::RGB_KEY_EFFECT) as u8;
            if light::KEY_MODES.contains(&m) {
                k.mode = m;
            }
        }
        c if (kc::RGB_SIDE_EFFECT..kc::RGB_SIDE_EFFECT + 0x20).contains(&c) => {
            let m = (c - kc::RGB_SIDE_EFFECT) as u8;
            if light::SIDE_MODES.contains(&m) {
                side.mode = m;
            }
        }
        c if (kc::RGB_PRESET..kc::RGB_PRESET + 10).contains(&c) => {
            // Solid colour on keys and side bars (preset 0 turns them off).
            let (r, g, b) = leds::PRESETS[(c - kc::RGB_PRESET) as usize];
            let (h, s, v) = openrgb::rgb_to_hsv(r, g, b);
            *k = light::KeyLight { mode: light::KEY_STATIC, hue: h, sat: s, val: v.max(1), speed: k.speed, dir: k.dir & 1 };
            *side = light::SideLight { mode: if v == 0 { light::SIDE_OFF } else { light::SIDE_STATIC }, hue: h, sat: s, val: v.max(1), speed: side.speed, rainbow: false };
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

/// The magnetic field on the LEDs: red where it pulls the reading up, blue where down (as a
/// pressed key), dark where there is none. Full colour at `full` counts.
#[cfg(not(feature = "scanner"))]
fn field_lights(m: &matrix::Matrix, lights: &mut leds::Leds, full: u16) {
    for i in 0..leds::NUM_LEDS {
        let f = if i < matrix::N { m.field(i) } else { 0 };
        let level = ((f.unsigned_abs() as u32 * 255) / full as u32).min(255);
        // Rough gamma: faint fields stay visible.
        let v = (level * level / 255).max(level / 4) as u8;
        if f >= 0 {
            lights.set(i, v, v / 8, 0);
        } else {
            lights.set(i, 0, v / 4, v);
        }
    }
}
