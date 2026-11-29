# Recovery

The firmware falls back to NuPhy's bootloader on any failure ([Armed boot](BOOTLOADER.md#armed-boot)),
so recovery rarely needs hardware. Once the keyboard is in the bootloader (`19f5:6f10`), flash
**without unplugging**: the flag is one-shot.

## Method A: without SWD

### 1. Enter the bootloader

Try in order:

1. Configurator Firmware page, or `open-air75he-flash enter-iap`.
2. A key mapped to `0x2200` (bootloader).
3. Unplug and replug. A firmware that hung before USB was stable comes up in the bootloader.
4. If the firmware enumerates but does not respond:

   ```sh
   sudo sh tools/recovery/enter-bootloader.sh
   ```

   Replug the keyboard when prompted. The script (Linux) blocks new USB devices, so the firmware is
   never configured and falls back after 10 s. It then authorizes only `19f5:6f10`. Other new USB
   devices are ignored while it runs (up to 60 s).

Check: `open-air75he-flash list` shows `19f5:6f10 if0 (IAP/bootloader)`.

### 2. Flash

```sh
./target/release/open-air75he-flash flash open-air75he-<version>.bin --yes
```

Or use the configurator's Firmware page. To return to NuPhy's firmware, use NuPhy's updater (linked
there) while in the bootloader.

## Method B: SWD

Last resort, when the keyboard appears neither as `6120` nor as `6f10`. Uses a Raspberry Pi 5 with
OpenOCD bit-banging GPIOs. SWD only responds while an application runs, not in the bootloader.

### Never erase flash by writing the flash controller registers over SWD

A sector erase is several register writes in order: unlock keys, erase bit, sector address, start.
The Pi's bit-banged link is noisy and can drop any write. If the address write is lost, the erase
hits the previously latched address: **sector 0, the NuPhy bootloader**. After that the keyboard can
no longer be updated over USB.

So never use `mww` on the flash controller (`0x40023C00`–`0x40023C14`). Use `tools/swd/runarm.tcl`
instead: it halts the core and calls the firmware's own `safety::arm()`, which erases only the flag
sector. Over SWD it writes only core registers.

### Wiring

| Pi 5 header | Keyboard pad (next to the MCU) |
|---|---|
| Pin 18 (GPIO24) | `CLK` |
| Pin 22 (GPIO25) | `SWIO` |
| Pin 20 (GND) | C16, end **without** "+" (towards the foam) |

Do not connect `VDD` (~4.3 V), `USB+5V` or `DEBUG TX`. There is no GND or NRST pad. Both sides are
3.3 V logic.

Pad row (board upside down):

```
USB+5V  C15  DA2  C16  VDD  DEBUG TX  SWIO  CLK   [ MCU ]
  o     ▯▯▯   ▪   ▯▯▯   o      o        o     o
                   ▲                     ▲     ▲
     end towards the foam = GND        SWIO   CLK
```

Pi 5 header (board from above, header on the right, pin 1 square):

```
        ┌────┬────┐
  3V3   │  1 │  2 │ 5V
        │ .. │ .. │
  3V3 ! │ 17 │ 18 │ GPIO24 ◄ CLK
        │ 19 │ 20 │ GND    ◄ GND
        │ 21 │ 22 │ GPIO25 ◄ SWIO
        └────┴────┘
```

Pin 17 (3.3 V) is next to pin 18: keep them apart.

Checklist:

- Keyboard unplugged while wiring.
- No shorts between `CLK`, `SWIO` and GND (continuity test).
- Short wires (< 15 cm), GND twisted with the signals; 100–220 Ω series resistors recommended.
- Power the keyboard from a Pi USB port. From another computer the link is too noisy.

With the keyboard plugged in, measured against pin 20: pin 22 ≈ 1.5–2.9 V, pin 18 ≈ 0 V.

### Software

```sh
sudo apt install openocd
gpioinfo | grep -i -m1 GPIO24   # gpiochip 0 (recent kernels) or 4
```

Config: `tools/swd/air75he-pi5.cfg` (200 kHz). Change `-chip 0` to `-chip 4` if needed.

### 1. Identify

```sh
tools/swd/swd.sh id
```

Read-only. Prints IDCODE (expect `0x70053242`), flash size (256 KB), `FLASH_USD`, PC/SP and the flag
byte. If `FLASH_USD` bit 1 (FAP) is set, read protection is on. **Do not remove it**: that erases the
whole chip, bootloader included.

### 2. Erase the flag sector

`runarm.tcl` sets `SP`, `LR` (an idle loop) and `PC` (`safety::arm`), verifies them, aborts on
mismatch, then resumes. Every step is retried. The addresses are build-specific; find them in the ELF
running on the keyboard and edit the script:

```sh
arm-none-eabi-nm -C firmware/target/thumbv7em-none-eabihf/release/open-air75he | grep -i arm
openocd -f tools/swd/air75he-pi5.cfg -f tools/swd/runarm.tcl
```

The script prints the flag sector before and after. It must end as `ff`.

### 3. Flash

Replug. The keyboard comes up as `19f5:6f10`. Flash with Method A, step 2, without unplugging.

### If SWD does not connect

- Lower `adapter speed` to 50.
- Recheck wiring and ground.
- If a firmware reconfigured PA13/PA14, SWD is dead. NRST must then be taken from the MCU pin, with
  `reset_config srst_only`.
- After ~20 s of failed enumeration the Pi may cut USB power; replug.
