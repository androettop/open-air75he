//! AT32F405 OTG_HS (Synopsys DWC2 core with embedded HS PHY) for `synopsys-usb-otg`.

use synopsys_usb_otg::{PhyType, UsbPeripheral};

pub struct At32OtgHs;

const OTGHS_BASE: u32 = 0x4004_0000;
const GCCFG: *mut u32 = (OTGHS_BASE + 0x38) as *mut u32;

unsafe impl Sync for At32OtgHs {}
unsafe impl Send for At32OtgHs {}

unsafe impl UsbPeripheral for At32OtgHs {
    const REGISTERS: *const () = OTGHS_BASE as *const ();
    const HIGH_SPEED: bool = true;
    /// GHWCFG3 reports 0x3F0 = 1008 FIFO words.
    const FIFO_DEPTH_WORDS: usize = 1008;
    const ENDPOINT_COUNT: usize = 8;

    fn enable() {
        crate::clock::enable_otghs();
    }

    fn ahb_frequency_hz(&self) -> u32 {
        crate::clock::SYSCLK_HZ
    }

    fn phy_type(&self) -> PhyType {
        PhyType::InternalHighSpeed
    }

    /// The crate configures GCCFG for STM32F7; the AT32 needs the PHY powered (bit16) and VBUS
    /// sensing ignored (bit21).
    fn setup_internal_hs_phy(&self) {
        unsafe { core::ptr::write_volatile(GCCFG, 0x0021_0000) };
        // The PHY needs >= 1 ms after power-up.
        cortex_m::asm::delay(crate::clock::SYSCLK_HZ / 500);
    }
}
