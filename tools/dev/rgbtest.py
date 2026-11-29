#!/usr/bin/env python3
"""Minimal hidraw client for the QMK OpenRGB protocol (plus a few config commands) to test the firmware.

Usage: python3 tools/dev/rgbtest.py <command>
  info                 protocol version, name and modes
  cfg                  config protocol: version, keymap layers and actuation points
  depth [SECONDS]      print the most pressed keys (default 20 s)
  fill R G B           every LED in one colour (direct mode)
  rainbow              horizontal rainbow using the LED positions
  set I:R,G,B ...      the given LEDs in the given colours, the rest off
  leds A B R G B       LEDs A..B (inclusive) in one colour, the rest off
"""
import glob, os, select, sys, time

def find():
    for d in glob.glob('/sys/class/hidraw/hidraw*'):
        try:
            ue = open(d + '/device/uevent').read()
            rd = open(d + '/device/report_descriptor', 'rb').read()
        except OSError:
            continue
        if 'HID_ID=0003:000019F5:00006120' in ue and rd[:3] == b'\x06\x60\xff':
            return '/dev/' + os.path.basename(d)
    sys.exit('OpenRGB interface (usage page 0xFF60) not found.')

fd = os.open(find(), os.O_RDWR)

def tx(payload, read=True):
    pkt = bytes([0]) + bytes(payload) + bytes(64 - len(payload))
    while select.select([fd], [], [], 0)[0]:
        os.read(fd, 64)
    os.write(fd, pkt)
    if not read:
        return None
    r, _, _ = select.select([fd], [], [], 0.5)
    return os.read(fd, 64) if r else None

def cstr(b, i):
    j = b.index(0, i)
    return b[i:j].decode(errors='replace'), j + 1

def set_leds(colors):  # dict idx -> (r,g,b)
    items = sorted(colors.items())
    for k in range(0, len(items), 15):
        chunk = items[k:k + 15]
        p = [9, len(chunk)]
        for idx, (r, g, b) in chunk:
            p += [idx, r, g, b]
        tx(p, read=False)
        time.sleep(0.003)

cmd = sys.argv[1] if len(sys.argv) > 1 else 'info'
if cmd == 'cfg':
    r = tx([0x40]); print('config: proto', r[1], 'fw %d.%d.%d' % (r[2], r[3], r[4]), 'keys', r[5], 'layers', r[6], 'leds', r[7])
    for layer in (0, 1):
        codes = []
        for start in range(0, 84, 29):
            r = tx([0x41, layer, start, 29])
            codes += [r[4 + 2 * k] | (r[5 + 2 * k] << 8) for k in range(r[3])]
        print(f'layer {layer}:', ' '.join(f'{c:04x}' for c in codes))
    r = tx([0x45]); print('actuation: press', r[1], '% release', r[2], '%')
    sys.exit(0)
if cmd == 'depth':
    t0 = time.time()
    last = None
    while time.time() - t0 < float(sys.argv[2] if len(sys.argv) > 2 else 20):
        d = []
        for start in range(0, 84, 30):
            r = tx([0x44, start, 30])
            d += [r[3 + 2 * k] | (r[4 + 2 * k] << 8) for k in range(r[2])]
        top = sorted(((v, i) for i, v in enumerate(d)), reverse=True)[:3]
        msg = '  '.join(f'key{i}:{v/10:.0f}%' for v, i in top if v > 20) or '-'
        if msg != last:
            print(time.strftime('%T'), msg, flush=True); last = msg
        time.sleep(0.05)
    sys.exit(0)
if cmd == 'info':
    print('protocol:', hex(tx([1])[1]))
    r = tx([3]); name, i = cstr(r, 3); vendor, _ = cstr(r, i)
    print('leds:', r[1], 'name:', name, 'vendor:', vendor)
    r = tx([6]); print('modes:', list(r[1:r.index(0, 1)]))
    r = tx([4]); print('current mode:', list(r[1:6]))
    r = tx([5, 0, 3]); print('led0..2:', [list(r[1 + 7 * k:8 + 7 * k]) for k in range(3)])
elif cmd == 'fill':
    tx([7, 0, 0, 0, 1, 127, 0])  # direct mode
    c = tuple(map(int, sys.argv[2:5]))
    set_leds({i: c for i in range(96)})
elif cmd == 'rainbow':
    import colorsys
    pts = []
    for first in range(0, 96, 8):
        r = tx([5, first, 8])
        for k in range(8):
            pts.append((r[1 + 7 * k], r[2 + 7 * k]))
    tx([7, 0, 0, 0, 1, 127, 0])
    cols = {}
    for i, (x, y) in enumerate(pts[:96]):
        h = x / 224 * 0.85
        rr, gg, bb = colorsys.hsv_to_rgb(h, 1, 1)
        cols[i] = (int(rr * 255), int(gg * 255), int(bb * 255))
    set_leds(cols)
elif cmd == 'set':
    tx([7, 0, 0, 0, 1, 127, 0])
    colors = {i: (0, 0, 0) for i in range(96)}
    for spec in sys.argv[2:]:
        i, rgb = spec.split(':')
        colors[int(i)] = tuple(map(int, rgb.split(',')))
    set_leds(colors)
elif cmd == 'leds':
    a, b = int(sys.argv[2]), int(sys.argv[3])
    c = tuple(map(int, sys.argv[4:7]))
    tx([7, 0, 0, 0, 1, 127, 0])
    set_leds({i: (c if a <= i <= b else (0, 0, 0)) for i in range(96)})
