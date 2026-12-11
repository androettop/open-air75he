# firmware

Rust firmware (`no_std`, `thumbv7em-none-eabihf`) for the NuPhy Air75 HE (AT32F405). It runs from
`0x08005000`, after the IAP bootloader, so the keyboard can always be reflashed over USB.

Features: Hall-effect key sensing with per-key actuation and Rapid Trigger, 8-layer keymaps in
3 modes M1–M3 (selected by the side switch), Snap Tap, dynamic keystrokes, on-board lighting effects,
QMK OpenRGB support and a USB configuration protocol used by the web configurator.

## Build

```sh
cd firmware
cargo build --release
```

`cargo build --release --features scanner` builds a diagnostic image that streams raw sensor
readings instead of acting as a keyboard (used by `tools/dev/scanview.py`).

## Package and flash

```sh
python3 tools/release/publish_firmware.py        # build + pack into apps/web/public/firmware
cargo build --release -p open-air75he-flash           # host flasher (tools/flasher)
target/release/open-air75he-flash flash <image.bin> --dry-run
target/release/open-air75he-flash flash <image.bin> --yes
```

`open-air75he-flash pack <elf> <bin>` turns the ELF into a bootloader image; the web configurator can
also flash the published image.

## Docs

See [`../docs/`](../docs/) for the configuration protocol, bootloader protocol and lighting.
Recovery: see [`../docs/RECOVERY.md`](../docs/RECOVERY.md).
