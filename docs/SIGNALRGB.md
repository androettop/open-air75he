# SignalRGB

[SignalRGB](https://signalrgb.com) can control the keyboard lighting with the device plugin in
[`tools/signalrgb/NuPhy_Air75_HE_open-air75he.js`](../tools/signalrgb/NuPhy_Air75_HE_open-air75he.js).
The plugin uses the same HID interface and commands as [OpenRGB](OPENRGB.md), so the firmware has
nothing to switch: whichever program is open drives the LEDs.

## Install the plugin

1. Install open-air75he on the keyboard (configurator → **Firmware**).
2. Download
   [`NuPhy_Air75_HE_open-air75he.js`](https://raw.githubusercontent.com/androettop/open-air75he/main/tools/signalrgb/NuPhy_Air75_HE_open-air75he.js)
   and save it to `Documents\WhirlwindFX\Plugins` (create the folder if it does not exist).
3. Restart SignalRGB. The keyboard shows up under **Devices** as *NuPhy Air75 HE (open-air75he)*.
4. Place it on the canvas. Each key and each of the six LEDs of both side bars is its own LED.

## Settings

On the device page in SignalRGB:

| Setting | What it does |
|---|---|
| **Shutdown Mode** | When SignalRGB closes: *Keyboard effect* gives the lights back to the keyboard's own effects; *Shutdown colour* leaves every LED in **Shutdown Color** (until you pick an effect or unplug the keyboard). |
| **Lighting Mode** | *Canvas* follows the SignalRGB canvas; *Forced* shows **Forced Color** on every LED. |

When the computer goes to sleep the LEDs are turned off.

## Notes

- Close the web configurator and OpenRGB while SignalRGB runs: all three use the same HID interface.
- SignalRGB does not change the keyboard's modes: it takes the lights in memory only. Switching
  modes (M1/M2/M3) keeps SignalRGB in control, lighting keys change the mode's own effect for later,
  and when SignalRGB closes (or the keyboard is unplugged) each mode shows its own effect again.
- SignalRGB sets the brightness: the keyboard's own (per mode, from the Fn keys or the configurator)
  is not applied while it drives the LEDs, so modes with the lights off light up too.
- Changing the lighting in the configurator gives the lights back to the keyboard; the plugin takes
  them again within a moment.
- With firmware 1.10 and earlier, Direct mode is stored as the effect of the mode in use: the plugin
  puts it back on exit, but switching modes while SignalRGB runs can leave a mode in Direct, and the
  keyboard's brightness still dims SignalRGB's colours.
- The plugin does nothing on keyboards running NuPhy's firmware: it checks for open-air75he first.
- SignalRGB is a closed-source program by WhirlwindFX; this project is not affiliated with it. The
  plugin is part of open-air75he (GPL-3.0-or-later).

## Development

The plugin is generated from [`plugin.template.js`](../tools/signalrgb/plugin.template.js) and the
LED layout (`firmware/src/led_layout.rs`), so LED order and positions match what the firmware
reports to OpenRGB:

```sh
python3 tools/codegen/gen_signalrgb.py   # regenerate the plugin
node tools/signalrgb/check.mjs           # check it against a simulated keyboard
```
