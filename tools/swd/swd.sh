#!/bin/sh
# Usage: ./swd.sh id
#   id      print chip ID, flash protection and reset state
# Recovery: see docs/RECOVERY.md.
cd "$(dirname "$0")"
CFG=air75he-pi5.cfg
PRE="init; halt; mww 0xE0042004 0x100"
case "$1" in
  id)     openocd -f $CFG -c "$PRE; mdw 0xE0042000; mdw 0x1FFFF7E0; mdw 0x40023C1C; reg pc; reg sp; mdw 0x08020800 1; mdw 0x08000000 2; shutdown" ;;
  *) echo "usage: $0 id"; exit 2 ;;
esac
