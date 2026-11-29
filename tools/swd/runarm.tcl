# Runs the firmware's safety::arm() on the chip instead of writing flash registers over SWD.
# PC/LR are the addresses of arm() and of a `nop; b .-2` loop in one particular build: update
# them for yours. Usage: openocd -f air75he-pi5.cfg -f runarm.tcl
proc retry {cmd} { for {set i 0} {$i < 30} {incr i} { if {[catch {uplevel 1 $cmd} r] == 0} { return $r }; catch {at32f405.cpu arp_examine}; sleep 50 } ; error "failed: $cmd" }
init
retry {halt 500}
retry {mww 0xE0042004 0x100}
retry {reg sp 0x20007f00}
retry {reg lr 0x0800552d}
retry {reg pc 0x08005496}
retry {reg xpsr 0x01000000}
set pc [retry {reg pc}]; set sp [retry {reg sp}]; set lr [retry {reg lr}]; set psr [retry {reg xpsr}]
echo "check: $pc | $sp | $lr | $psr"
if {![string match "*0x08005496*" $pc] || ![string match "*0x20007f00*" $sp] || ![string match "*0x0800552d*" $lr]} { echo "ABORT: registers did not verify"; shutdown }
echo "before: [retry {mdw 0x08020800 2}]"
retry {resume}
sleep 1500
retry {halt 500}
echo "final pc: [retry {reg pc}]"
echo "after: [retry {mdw 0x08020800 2}]"
echo "flash sts/ctrl: [retry {mdw 0x40023C0C 2}]"
shutdown
