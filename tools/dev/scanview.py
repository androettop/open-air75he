#!/usr/bin/env python3
"""Reads the raw sensor values streamed by a firmware built with the `scanner` feature (vendor interface, if1).

Usage: python3 tools/dev/scanview.py <command>
  dump            one table with every value (ADC, position, channel)
  watch           show which channels move away from the baseline (press keys)
  map out.json    guided mapping: asks for each key of the ANSI layout and saves the table
"""
import json
import glob, os, select, sys, time

N = 2 * 8 * 16


def find_hidraw():
    for d in glob.glob('/sys/class/hidraw/hidraw*'):
        try:
            ue = open(d + '/device/uevent').read()
        except OSError:
            continue
        if 'HID_ID=0003:000019F5:00006120' not in ue:
            continue
        parent = os.path.basename(os.path.dirname(os.path.realpath(d + '/device')))
        if parent.endswith('.1'):
            return '/dev/' + os.path.basename(d)
    sys.exit('Keyboard running the scanner firmware not found (19f5:6120 if1).')


def frames(path):
    fd = os.open(path, os.O_RDONLY)
    vals = [0] * N
    seen = set()
    while True:
        r, _, _ = select.select([fd], [], [], 1.0)
        if not r:
            continue
        rep = os.read(fd, 64)
        if len(rep) < 64 or rep[0] != 0xA5:
            continue
        i = rep[1]
        for k in range(31):
            idx = i * 31 + k
            if idx < N:
                vals[idx] = rep[2 + 2 * k] | (rep[3 + 2 * k] << 8)
        seen.add(i)
        if i == 8 and len(seen) == 9:
            yield list(vals)
            seen.clear()


def name(idx):
    return f"adc{idx // 128} pos{(idx // 16) % 8} ch{idx % 16:2d}"


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else 'dump'
    path = find_hidraw()
    gen = frames(path)
    if mode == 'dump':
        f = next(gen)
        for adc in range(2):
            print(f"ADC {adc}        " + " ".join(f"ch{c:<3d}" for c in range(16)))
            for pos in range(8):
                row = f[adc * 128 + pos * 16: adc * 128 + pos * 16 + 16]
                print(f"  pos {pos}      " + " ".join(f"{v:5d}" for v in row))
        return
    if mode == 'map':
        do_map(gen, sys.argv[2] if len(sys.argv) > 2 else 'keymap.json')
        return
    # watch: baseline from 50 frames, then report large deviations
    print("Measuring the baseline, do not touch the keyboard...")
    acc = [0] * N
    for _ in range(50):
        f = next(gen)
        acc = [a + b for a, b in zip(acc, f)]
    base = [a / 50 for a in acc]
    print("Ready. Press keys (Ctrl+C to quit).")
    last = None
    for f in gen:
        d = [(abs(f[i] - base[i]), i) for i in range(N)]
        d.sort(reverse=True)
        top = [(dv, i) for dv, i in d[:3] if dv > 80]
        msg = "  ".join(f"{name(i)} Δ{f[i] - base[i]:+.0f}" for dv, i in top) or "-"
        if msg != last:
            print(time.strftime('%T'), msg, flush=True)
            last = msg


# ANSI Air75 HE layout (84 keys): (name, HID usage)
LAYOUT = [
    ("Esc", 0x29), ("F1", 0x3A), ("F2", 0x3B), ("F3", 0x3C), ("F4", 0x3D), ("F5", 0x3E), ("F6", 0x3F),
    ("F7", 0x40), ("F8", 0x41), ("F9", 0x42), ("F10", 0x43), ("F11", 0x44), ("F12", 0x45),
    ("PrintScreen (or the key right of F12)", 0x46), ("Insert (next one)", 0x49), ("Delete (last in the row)", 0x4C),
    ("` (grave accent)", 0x35), ("1", 0x1E), ("2", 0x1F), ("3", 0x20), ("4", 0x21), ("5", 0x22), ("6", 0x23),
    ("7", 0x24), ("8", 0x25), ("9", 0x26), ("0", 0x27), ("- (minus)", 0x2D), ("= (equals)", 0x2E),
    ("Backspace", 0x2A), ("PageUp (right of Backspace)", 0x4B),
    ("Tab", 0x2B), ("Q", 0x14), ("W", 0x1A), ("E", 0x08), ("R", 0x15), ("T", 0x17), ("Y", 0x1C), ("U", 0x18),
    ("I", 0x0C), ("O", 0x12), ("P", 0x13), ("[", 0x2F), ("]", 0x30), ("\\ (backslash)", 0x31),
    ("PageDown (right of \\)", 0x4E),
    ("CapsLock", 0x39), ("A", 0x04), ("S", 0x16), ("D", 0x07), ("F", 0x09), ("G", 0x0A), ("H", 0x0B),
    ("J", 0x0D), ("K", 0x0E), ("L", 0x0F), ("; (semicolon)", 0x33), ("' (quote)", 0x34), ("Enter", 0x28),
    ("Home (right of Enter)", 0x4A),
    ("Left Shift", 0xE1), ("Z", 0x1D), ("X", 0x1B), ("C", 0x06), ("V", 0x19), ("B", 0x05), ("N", 0x11),
    ("M", 0x10), (", (comma)", 0x36), (". (period)", 0x37), ("/ (slash)", 0x38), ("Right Shift", 0xE5),
    ("Up arrow", 0x52), ("End (right of the up arrow)", 0x4D),
    ("Left Ctrl", 0xE0), ("Left Win (2nd in the bottom row)", 0xE3), ("Left Alt (3rd in the bottom row)", 0xE2),
    ("Space", 0x2C), ("Right Alt", 0xE6), ("Fn", 0x00), ("Right Ctrl", 0xE4),
    ("Left arrow", 0x50), ("Down arrow", 0x51), ("Right arrow", 0x4F),
]


def key_channels():
    # Channels wired to keys: ADC0 ch5..15 and ADC1 ch0..10, positions 0..3.
    out = []
    for pos in range(4):
        out += [0 * 128 + pos * 16 + c for c in range(5, 16)]
        out += [1 * 128 + pos * 16 + c for c in range(0, 11)]
    return out


def do_map(gen, out_path):
    chans = key_channels()
    print("Measuring the baseline: do NOT touch the keyboard for 2 seconds...", flush=True)
    acc = {i: 0 for i in chans}
    for _ in range(100):
        f = next(gen)
        for i in chans:
            acc[i] += f[i]
    base = {i: acc[i] / 100 for i in chans}
    mapping, used = [], set()
    TH = 150
    print(f"Ready. Press each of the {len(LAYOUT)} keys, one at a time, all the way down, then release.", flush=True)
    print("If a key does not exist or does not react, wait 12 s and it is skipped.\n", flush=True)
    for n, (label, hid) in enumerate(LAYOUT, 1):
        print(f"[{n:2d}/{len(LAYOUT)}] Press:  {label}", end="  ", flush=True)
        best, t0, peak = None, time.time(), {}
        while time.time() - t0 < 12:
            f = next(gen)
            for i in chans:
                if i in used:
                    continue
                dv = f[i] - base[i]
                if abs(dv) > abs(peak.get(i, 0)):
                    peak[i] = dv
            cand = [(abs(v), i) for i, v in peak.items() if abs(v) > TH]
            if cand:
                best = max(cand)[1]
                f2 = f
                if abs(f2[best] - base[best]) < TH / 2:   # released
                    break
        if best is None:
            print("-> (skipped)", flush=True)
            continue
        # wait for a full release
        while True:
            f = next(gen)
            if abs(f[best] - base[best]) < TH / 2:
                break
        used.add(best)
        mapping.append({"key": label, "hid": hid, "adc": best // 128, "pos": (best // 16) % 8,
                        "ch": best % 16, "rest": round(base[best]), "pressed_delta": round(peak[best])})
        print(f"-> {name(best)}  Δ{peak[best]:+.0f}", flush=True)
    json.dump(mapping, open(out_path, "w"), indent=1, ensure_ascii=False)
    missing = [name(i) for i in chans if i not in used]
    print(f"\nSaved {out_path}: {len(mapping)} keys. Unassigned channels: {missing}", flush=True)


if __name__ == '__main__':
    main()
