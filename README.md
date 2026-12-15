# open-air75he

Open-source firmware and web configurator for the **NuPhy Air75 HE** Hall-effect keyboard.

![Home](docs/images/home.png)

![Configurator](docs/images/lighting.png)

## Features

- Per-key actuation point, Rapid Trigger, Snap Tap (SOCD) and N-key rollover.
- Dynamic Keystroke (DKS): one key sends up to four different keys depending on how deep it is
  pressed (for example W on a light press, Shift + W when it bottoms out). 16 per mode, set per
  layer, with any kind of key: letters, media, mouse, macros, layers.
- Mod Tap (one key when tapped, another while held), toggle keys (a tap leaves a key held) and
  Rapid Shift (of two keys, the one pressed deeper wins), plus neutral and fixed-priority pairs.
- Updating the firmware from the configurator keeps everything you set up (modes, macros,
  routines, calibration, gamepad and switch settings): it reads it before flashing and writes it
  back afterwards.
- 8 layers and 3 modes (M1 Gaming, M2 Windows, M3 Mac). The switch on the back picks them, or
  does whatever you assign to each of its positions.
- 23 key lighting effects, independent side bars, per-key colours, and OpenRGB and SignalRGB support.
- Colour-calibrated LEDs (precise or bright mode).
- Macros: record them on the keyboard, edit every step, set a fixed delay, import and export JSON.
- Analog gamepad (standard HID or XInput): sticks and triggers follow how deep each key is pressed.
- MIDI keys: the keyboard is also a class-compliant USB MIDI device; keys play notes with the
  velocity of the press (how fast the key goes down), plus octave and sustain keys.
- Mouse keys, and a key for every setting (each lighting effect, Snap Tap, Rapid Trigger…).
- Routines: automations built in a visual node editor (triggers, actions, conditions, sensors) and
  run by the keyboard itself.
- Optional encryption of macros and routines with a passphrase typed on the keyboard itself.
- Safe mode: hold Esc while plugging the keyboard in to start without the gamepad, macros or
  routines.
- Live key tester, travel calibration and an automatic calibration that measures every key at
  rest again (as when plugging the keyboard in) without pressing any key.
- Experimental: touch sliders (a light swipe along a row of keys sends a key per step, e.g.
  volume), a live view of the magnetic field over the keyboard, measured by its Hall sensors, and
  a synthesizer played in the browser: a two-octave piano, drums and four loops on the keys, a
  magnet over the keys shaping the sound, and the LEDs as its indicators.
- Everything is configured from the browser and saved on the keyboard.
- Demo mode: try the whole configurator with a simulated keyboard, no hardware needed.

## Getting started

1. Open **[75he.androetto.dev](https://75he.androetto.dev)** in Chrome, Edge or Brave (WebHID), or in Firefox with the [WebHID for Firefox](https://addons.mozilla.org/firefox/addon/webhid-for-firefox/) add-on.
2. Connect the keyboard, go to **Firmware** and install.
3. You can go back to NuPhy's firmware at any time from the same page.

| Keymap | Performance |
|---|---|
| ![Keymap](docs/images/keymap.png) | ![Performance](docs/images/performance.png) |
| **Routines** | **Routine templates** |
| ![Routines](docs/images/routines.png) | ![Routine templates](docs/images/routine-templates.png) |
| **Macros** | **Gamepad** |
| ![Macros](docs/images/macros.png) | ![Gamepad](docs/images/gamepad.png) |
| **Security** | **Turning on encryption** |
| ![Security](docs/images/security.png) | ![Turning on encryption](docs/images/encryption.png) |

## Documentation

Hardware, protocols, building and recovery: **[docs/TECHNICAL.md](docs/TECHNICAL.md)**.

Controlling the lighting from OpenRGB: **[docs/OPENRGB.md](docs/OPENRGB.md)**.

Controlling the lighting from SignalRGB: **[docs/SIGNALRGB.md](docs/SIGNALRGB.md)**.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

## Support

If you find it useful, you can support the project on [Ko-fi](https://ko-fi.com/androettop).

## License

[GPL-3.0-or-later](LICENSE). Not affiliated with NuPhy. Flashing custom firmware is at your own risk.
