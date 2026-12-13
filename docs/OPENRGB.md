# OpenRGB

The open-air75he firmware speaks the QMK OpenRGB protocol, so [OpenRGB](https://openrgb.org) can
control the keyboard lighting. Screenshots are from OpenRGB 1.1.

## Add the keyboard

1. Go to **Settings → Manually Added Devices**.

   ![Manually Added Devices](images/openrgb-manual-devices.png)

2. Click **Add Device… → QMK (OpenRGB Protocol)** and fill in:
   - **Name:** `NuPhy Air75 HE` (any name works)
   - **USB VID:** `19F5`
   - **USB PID:** `6120`

   ![QMK OpenRGB device](images/openrgb-qmk-device.png)

3. Click **Save and Rescan**. The keyboard shows up in the **Devices** tab.

## Notes

- **Linux:** OpenRGB needs read/write access to `/dev/hidraw*`. Install its
  [udev rules](https://openrgb.org/udev), then unplug and replug the keyboard.
- Close the web configurator while using OpenRGB: both use the same HID interface.
- Pick **Direct** to set each key's colour from OpenRGB. The other modes are the keyboard's own
  effects, listed under the closest QMK mode name.
- Direct mode does not change the keyboard's modes: switching modes keeps OpenRGB in control, and
  **Save to device** is ignored for Direct (it still saves the keyboard's own effects). Picking any
  other mode, or unplugging the keyboard, gives the lights back to the keyboard's effects.
- In Direct mode OpenRGB sets the brightness: the keyboard's own (per mode) is not applied, and
  applies again in any other mode.
- Firmware 1.10 and earlier stored Direct as the effect of the mode in use.
