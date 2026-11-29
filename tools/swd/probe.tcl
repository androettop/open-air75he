# Prints the core and flash controller state, retrying each read (the bit-banged link is noisy).
# Usage: openocd -f air75he-pi5.cfg -f probe.tcl
proc retry {cmd} { for {set i 0} {$i < 30} {incr i} { if {[catch {uplevel 1 $cmd} r] == 0} { return $r }; catch {at32f405.cpu arp_examine}; sleep 50 } ; return "ERR" }
init
echo "DHCSR [retry {mdw 0xE000EDF0}]"
retry {halt 300}
echo "PC [retry {reg pc}]"
echo "LR [retry {reg lr}]"
echo "CFG [retry {mdw 0x08020800 1}]"
echo "FLASH [retry {mdw 0x40023C0C 2}]"
echo "OTGHS_GCCFG [retry {mdw 0x40040038 1}] DCTL [retry {mdw 0x40040804 1}]"
retry {resume}
shutdown
