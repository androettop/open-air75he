"""Sets the same version in the firmware and the npm packages (called by semantic-release).

Usage: python3 tools/release/set_version.py 1.2.3
"""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]


def main(version: str) -> None:
    if not re.fullmatch(r"\d+\.\d+\.\d+(-[\w.]+)?", version):
        sys.exit(f"invalid version: {version}")
    cargo = ROOT / "firmware/Cargo.toml"
    text = cargo.read_text()
    cargo.write_text(re.sub(r'(?m)^version\s*=\s*"[^"]+"', f'version = "{version}"', text, count=1))
    lock = ROOT / "firmware/Cargo.lock"
    lock.write_text(re.sub(r'(name = "open-air75he"\nversion = )"[^"]+"', rf'\g<1>"{version}"', lock.read_text()))
    for rel in ("apps/web/package.json", "packages/protocol/package.json"):
        path = ROOT / rel
        data = json.loads(path.read_text())
        data["version"] = version
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    subprocess.run(["npm", "install", "--package-lock-only", "--ignore-scripts"], cwd=ROOT, check=True)
    print("version", version)


if __name__ == "__main__":
    main(sys.argv[1])
