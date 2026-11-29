"""Builds the firmware, packs it for the IAP bootloader and publishes it for the web configurator.

Usage: python3 tools/release/publish_firmware.py [dest]   (default: apps/web/public/firmware)

Writes `open-air75he-<version>.bin` and `manifest.json` ({version, file, size, sha256, date}), which
the configurator's Firmware page reads. CI runs it before building the web app.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import sys
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[2]
FW = ROOT / "firmware"
ELF = FW / "target/thumbv7em-none-eabihf/release/open-air75he"
FLASHER = ROOT / "target/release/open-air75he-flash"


def main(dest: pathlib.Path) -> None:
    version = re.search(r'^version\s*=\s*"([^"]+)"', (FW / "Cargo.toml").read_text(), re.M).group(1)
    subprocess.run(["cargo", "build", "--release"], cwd=FW, check=True)
    if not FLASHER.exists():
        subprocess.run(["cargo", "build", "--release", "-p", "open-air75he-flash"], cwd=ROOT, check=True)
    dest.mkdir(parents=True, exist_ok=True)
    for old in dest.glob("open-air75he-*.bin"):
        old.unlink()
    name = f"open-air75he-{version}.bin"
    subprocess.run([str(FLASHER), "pack", str(ELF), str(dest / name)], check=True)
    data = (dest / name).read_bytes()
    manifest = {
        "version": version,
        "file": name,
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "apps/web/public/firmware")
