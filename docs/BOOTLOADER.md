# NuPhy bootloader

The bootloader (`0x08000000`, enumerates as `19f5:6f10`) starts and updates the firmware. Its
behaviour was found by trial and error and with an SWD debug probe. Clients: `tools/flasher` and
`packages/protocol/src/iap.ts`.

## Entering it

Send this exact 9-byte packet on firmware interface 1:

```
55 06 00 02 01 00 00 00 01
```

The firmware accepts only this packet. It erases the flag sector and resets. Other ways in: keycode
`0x2200`, `open-air75he-flash enter-iap`, the configurator, and the fallbacks in [Armed boot](#armed-boot).

## IAP protocol

Interface 0, usage page `0xFF00`, 64 B reports, no report ID. Offsets are relative to `0x08005000`,
little-endian.

| Cmd | Name | Packet | Notes |
|---|---|---|---|
| `0x81` | ERASE | `81 07 00 00 00 00 <flag>` | Erase the application. `flag` 0; 2 also erases configuration. |
| `0x80` | PROGRAM | `80 <len> <offset u32> <data>` | `len` ≤ 32. |
| `0x82` | VERIFY | `82 <len> <offset u32> <data>` | Same data as PROGRAM. |
| `0x83` | END | `83 02 00 00` | |
| `0x84` | SUCCESS | `84 01 01` | Reset into the application, ignoring the flag. Usually disconnects before replying. |

- Order: ERASE → all PROGRAM → all VERIFY → END → SUCCESS.
- Success: `resp[0] == 0 && resp[1] == 0`.
- Image padded to a multiple of 4 bytes. No signature or encryption.
- SWD does not respond while the bootloader runs.

## Flag sector

At power-up the bootloader reads bit 0 of the byte at `0x08020800`:

| Bit 0 | Result |
|---|---|
| 1 | Stay in the bootloader. An erased sector (`0xFF`) sets it. |
| 0 | Start the application. The firmware writes `0x50`. |

The flag is **one-shot**: when the bootloader stays because of it, it clears the bit (writes `0xFE`).
If power is lost before flashing, the next boot starts the application. Flash without unplugging.

## Marker sector

The last sector (`0x0803F800`) holds an "application valid" marker written during IAP: `BC FA` at
`0x0803F802`. At reset the bootloader checks it and stays in update mode without it. Overwriting
that sector (as firmware up to 1.3 did when saving calibration) makes the next reset land in the
bootloader, and flashing restores the marker. `safety.rs` refuses to erase or program this
sector, the identity block and the flag sector.

## Identity block

The bootloader starts the application only if `0x08020000` holds `f5 19 20 61 10 01 f5 08`.
Otherwise it stays in the bootloader.

## Image layout

`open-air75he-flash pack` writes a flat image based at `0x08005000`:

| Offset | Address | Contents |
|---|---|---|
| `0x00000` | `0x08005000` | ELF code and data (must end before `0x08020000`); gaps are `0xFF`. |
| `0x1B000` | `0x08020000` | Identity block. |
| `0x1B800` | `0x08020800` | Flag byte `0x50`, then 63 × `0xFF`. |

The flasher rejects images whose SP is not in RAM, whose reset vector is outside the image or not
Thumb, or that stop before the flag byte.

When the application starts, the clock is the ~8 MHz internal oscillator and the watchdog is off.

## Armed boot

The firmware (`firmware/src/safety.rs`) uses the flag as a dead man's switch:

1. First thing at boot it erases the flag sector. A hang from then on lands in the bootloader at the
   next power-up.
2. After USB has been configured for 3 s, it writes `0x50`. If that write fails, the flag stays set.
3. Hard fault, unhandled interrupt, panic, clock failure, or no USB configuration within 10 s: erase
   the flag sector and reset into the bootloader.

`safety.rs` refuses to erase or write below `0x08005000`, the identity and flag sectors, and the
marker sector.
