#!/bin/sh
# Recovery helper for when the firmware cannot be reached over USB. Run with sudo.
# The firmware jumps to the IAP bootloader if the host does not configure it within 10 s of
# power-up, so this blocks new USB devices and authorizes only the bootloader (19f5:6f10).
set -u

restore() {
  for f in /sys/bus/usb/devices/usb*/authorized_default; do echo 1 > "$f"; done
}
trap restore EXIT INT TERM

for f in /sys/bus/usb/devices/usb*/authorized_default; do echo 0 > "$f"; done
echo ">>> Unplug the keyboard now and plug it back in (waiting 60 s)..."

end=$(( $(date +%s) + 60 ))
while [ "$(date +%s)" -lt "$end" ]; do
  for d in /sys/bus/usb/devices/*; do
    [ -f "$d/idVendor" ] || continue
    [ "$(cat "$d/idVendor")" = 19f5 ] || continue
    if [ "$(cat "$d/idProduct")" = 6f10 ] && [ "$(cat "$d/authorized")" = 0 ]; then
      echo 1 > "$d/authorized"
      echo ">>> Bootloader authorized ($d)"
      exit 0
    fi
  done
  sleep 0.2
done
echo ">>> Timed out"
exit 1
