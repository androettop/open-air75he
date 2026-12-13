# Technical overview

Rust (`no_std`) firmware and a WebHID configurator for the NuPhy Air75 HE.

## Hardware

| Part | Details |
|---|---|
| MCU | Artery AT32F405 (Cortex-M4F), 256 KB flash, 96 KB RAM, run at 216 MHz (12 MHz crystal → PLL). |
| USB | OTG_HS with internal high-speed PHY. Driven by a patched `synopsys-usb-otg` in `firmware/vendor/`. |
| Keys | 84 Hall-effect keys, 3.5 mm travel. |
| Key sensing | Two 12-bit, 16-channel SPI ADCs (TI ADS795x-compatible): SPI1 (PA5–PA7) and SPI3 (PB3–PB5), shared chip-select PC4, behind analog multiplexers (select PA0, PA1, PA3). |
| LEDs | Two IS31FL3733 drivers on I2C2 (PF6 SCL, PF7 SDA), addresses `0x50` and `0x53`. 96 RGB LEDs: 84 keys + 12 side bars. |
| Switch on the back | 3 positions (PC8/PC9); each works like an assignable key (by default M1, M2, M3). |
| Debug | SWD pads next to the MCU ([RECOVERY.md](RECOVERY.md#wiring)). |

The keyboard ships with NuPhy's bootloader. This firmware is installed through it and never touches
it. Hardware facts were found by trial and error and with an SWD debug probe.

## Memory map

| Address | Size | Contents |
|---|---|---|
| `0x08000000` | 20 KB | NuPhy bootloader. |
| `0x08005000` | up to `0x08020000` | Application. |
| `0x08020000` | 8 B | Identity block ([BOOTLOADER.md](BOOTLOADER.md#identity-block)). |
| `0x08020800` | 2 KB | Bootloader flag sector ([BOOTLOADER.md](BOOTLOADER.md#flag-sector)). |
| `0x08037000` | 2 KB | Advanced keys of the 3 modes: dynamic keystrokes, mod taps, toggle keys, Snap Tap pair modes ([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md#dynamic-keystrokes)). |
| `0x08037800` | 2 KB | Encryption settings: salt, iterations, check value ([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md#encryption)). |
| `0x08038000` | 2 × 2 KB | Routines: 8 slots of 512 B ([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md#routines)). |
| `0x08039000` | 2 KB | Global: per-key calibrated travel, colour calibration, gamepad settings. |
| `0x08039800` | 8 × 2 KB | Macros: 32 slots of 512 B ([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md#macros)). |
| `0x0803D800 + n·0x800` | 3 × 2 KB | Mode M(n+1): keymap, key settings, Snap Tap, lighting, game mode, name. |
| `0x0803F800` | 2 KB | Bootloader's "application valid" marker ([BOOTLOADER.md](BOOTLOADER.md#marker-sector)). The firmware never writes it; up to 1.3 it held the global block, which is still read from there once. |
| `0x20000000` | 96 KB | RAM. |

Each stored block has a magic, version, length and CRC32. A bad block loads factory defaults.

## USB

| Mode | VID:PID |
|---|---|
| Firmware | `19f5:6120` |
| Bootloader | `19f5:6f10` ([BOOTLOADER.md](BOOTLOADER.md)) |

Firmware interfaces:

| # | Function |
|---|---|
| 0 | Keyboard, N-key rollover (modifier byte + bitmap of usages 0x00–0x7F). |
| 1 | Vendor, usage page `0xFF60` / usage `0x61`, 64 B reports: configuration, OpenRGB and the bootloader request ([CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md)). |
| 2 | Media keys. |
| 3 | Mouse (mouse keys and macros): 5 buttons, X/Y, wheel, horizontal wheel. |
| 4 | Gamepad, only while enabled: a HID gamepad, or XInput (vendor class `FF/5D/01` with a Microsoft OS 1.0 compatible ID `XUSB10`, so Windows loads its Xbox 360 controller driver). |

The device release (`bcdDevice`) is `0x0003` plus `0x0100` × the gamepad layout (0 none, 1 HID,
2 XInput): Windows caches descriptors per release, so each interface set gets its own. Changing the
gamepad layout restarts the keyboard.

### Safe mode

Holding **Esc** while the keyboard powers up starts it in safe mode: no gamepad interface, no
macros and no routines, whatever the settings (and no passphrase prompt). `GET_INFO` reports it and the configurator shows a
notice. Unplug and plug it back without Esc to leave it.

## Repository layout

| Path | Contents |
|---|---|
| `firmware/` | Firmware. `keymap.json` maps sensors to keys. |
| `apps/web` | Configurator (React, Vite, Chakra UI v3, WebHID). |
| `packages/protocol` | TypeScript protocols (configuration, OpenRGB, IAP) and key layout. |
| `tools/flasher` | `open-air75he-flash` (Rust, Linux `hidraw`). |
| `tools/codegen` | Generate `keymap.rs`, `led_layout.rs` and the web `layout.ts` from `keymap.json`, and the SignalRGB plugin from `led_layout.rs`. |
| `tools/signalrgb` | SignalRGB device plugin, its template and `check.mjs` ([SIGNALRGB.md](SIGNALRGB.md)). |
| `tools/dev` | `scanview.py` (raw sensors, key mapping; needs the `scanner` build), `rgbtest.py` (OpenRGB client). |
| `tools/release` | `publish_firmware.py` (build, pack, manifest), `set_version.py`. |
| `tools/recovery` | `enter-bootloader.sh` ([RECOVERY.md](RECOVERY.md)). |
| `tools/swd` | OpenOCD config and scripts for a Raspberry Pi 5 probe ([RECOVERY.md](RECOVERY.md#method-b-swd)). |

## Build

Firmware:

```sh
rustup target add thumbv7em-none-eabihf
cd firmware && cargo build --release
```

Output: `firmware/target/thumbv7em-none-eabihf/release/open-air75he`. Feature `scanner` streams raw
sensor values on interface 1 instead of acting as a keyboard.

Flasher (from the repo root; output `target/release/open-air75he-flash`):

```sh
cargo build --release -p open-air75he-flash
```

It needs read/write access to `/dev/hidraw*` (udev rule or `sudo`).

Web (Node ≥ 22; a Chromium-based browser, or Firefox with the [WebHID for Firefox](https://addons.mozilla.org/firefox/addon/webhid-for-firefox/) add-on):

```sh
npm ci
npm run build -w @open-air75he/protocol
npm run dev
```

| Script | Does |
|---|---|
| `npm run build` | Build protocol and web. |
| `npm run lint` / `npm run typecheck` | oxlint / TypeScript. |
| `npm run doctor` | react-doctor. Every diagnostic must be fixed. |

## Flash

```sh
python3 tools/release/publish_firmware.py [dest]   # default: apps/web/public/firmware
./target/release/open-air75he-flash flash apps/web/public/firmware/open-air75he-<version>.bin --yes
```

`publish_firmware.py` builds the firmware, packs `open-air75he-<version>.bin` and writes
`manifest.json` (`version`, `file`, `size`, `sha256`, `date`) for the configurator.

| `open-air75he-flash` command | Does |
|---|---|
| `list` | List keyboards in firmware or bootloader mode. |
| `enter-iap` | Reboot the firmware into the bootloader. |
| `pack <firmware.elf> <app.bin>` | Build a flashable image ([layout](BOOTLOADER.md#image-layout)). |
| `flash <app.bin> [--dry-run] [--yes]` | Enter the bootloader, erase, write, verify, restart. `--dry-run` only prints packets; `--yes` is required to write. |

The configurator's Firmware page does the same over WebHID. It also links to NuPhy's updater to go
back to NuPhy's firmware. If something fails, see [RECOVERY.md](RECOVERY.md).

## Releases

- Commits follow Conventional Commits. semantic-release (`.releaserc.json`) sets the version, writes
  `CHANGELOG.md`, tags, and attaches the packed `.bin` to the GitHub release.
- CI (`.github/workflows/ci.yml`) builds firmware and web on every push. On `main` it releases and
  deploys the configurator to Cloudflare Workers (`apps/web/wrangler.jsonc`).

## Docs

| Document | Contents |
|---|---|
| [BOOTLOADER.md](BOOTLOADER.md) | Bootloader protocol, flag sector, armed boot. |
| [CONFIG_PROTOCOL.md](CONFIG_PROTOCOL.md) | Configuration commands and keycodes. |
| [LIGHTING.md](LIGHTING.md) | Effects, timing, colour modes. |
| [RECOVERY.md](RECOVERY.md) | Recovery without and with SWD, SWD wiring. |
