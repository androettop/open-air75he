//! open-air75he-flash: flashes a NuPhy Air75 HE through its IAP bootloader.
//!
//! Protocol (see docs/BOOTLOADER.md):
//!   normal mode 19f5:6120, interface 1:  55 06 00 02 01 00 00 00 01  -> enter IAP
//!   IAP mode    19f5:6f10, interface 0:
//!     81 07 00 00 00 00 <e2prom>            erase
//!     80 <n> <off u32 LE> <n bytes>         program (n <= 32)
//!     82 <n> <off u32 LE> <n bytes>         verify (same data)
//!     83 02 00 00                           end
//!     84 01 01                              success + reboot
//!   A response is OK when resp[0] == 0 && resp[1] == 0.
//!
//! Talks to /dev/hidraw* directly; no dependencies.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;
use std::process::ExitCode;
use std::thread::sleep;
use std::time::{Duration, Instant};

const VID: u16 = 0x19f5;
const PID_APP: u16 = 0x6120;
const PID_IAP: u16 = 0x6f10;
const IFACE_APP_CFG: u8 = 1;
const IFACE_IAP: u8 = 0;

const APP_BASE: u32 = 0x0800_5000;
const APP_MAX: usize = 0x0804_0000 - APP_BASE as usize; // 236 KB, assuming 256 KB of flash
/// Config block read by the bootloader: bit 0 of byte 0 = "stay in IAP".
const CFG_OFFSET: usize = 0x0802_0800 - APP_BASE as usize; // 0x1B800
/// App identity block expected by the bootloader: VID, PID, version, ...
const ID_OFFSET: usize = 0x0802_0000 - APP_BASE as usize; // 0x1B000
const ID_BLOCK: [u8; 8] = [0xf5, 0x19, 0x20, 0x61, 0x10, 0x01, 0xf5, 0x08];

const CMD_PROM: u8 = 0x80;
const CMD_ERASE: u8 = 0x81;
const CMD_VERIFY: u8 = 0x82;
const CMD_END: u8 = 0x83;
const CMD_SUCC: u8 = 0x84;
const CHUNK: usize = 32;
const O_NONBLOCK: i32 = 0o4000;

struct HidDev {
    path: PathBuf,
    file: File,
}

impl HidDev {
    fn open(path: PathBuf) -> Result<Self, String> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(O_NONBLOCK)
            .open(&path)
            .map_err(|e| format!("cannot open {}: {e}", path.display()))?;
        Ok(Self { path, file })
    }

    fn drain(&mut self) {
        let mut buf = [0u8; 64];
        while let Ok(n) = self.file.read(&mut buf) {
            if n == 0 {
                break;
            }
        }
    }

    fn send(&mut self, pkt: &[u8; 64]) -> Result<(), String> {
        // No report IDs: hidraw expects a leading 0 byte.
        let mut out = [0u8; 65];
        out[1..].copy_from_slice(pkt);
        self.file
            .write_all(&out)
            .map_err(|e| format!("error writing to {}: {e}", self.path.display()))
    }

    fn recv(&mut self, timeout: Duration) -> Result<[u8; 64], String> {
        let start = Instant::now();
        let mut buf = [0u8; 64];
        loop {
            match self.file.read(&mut buf) {
                Ok(n) if n > 0 => return Ok(buf),
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                Err(e) => return Err(format!("error reading: {e}")),
            }
            if start.elapsed() > timeout {
                return Err("timed out waiting for a response".into());
            }
            sleep(Duration::from_micros(200));
        }
    }

    fn transact(&mut self, pkt: &[u8; 64], timeout: Duration) -> Result<[u8; 64], String> {
        self.drain();
        self.send(pkt)?;
        self.recv(timeout)
    }
}

/// Finds the /dev/hidrawN for VID:PID on the given USB interface.
fn find_hidraw(pid: u16, iface: u8) -> Option<PathBuf> {
    let want = format!("HID_ID=0003:{:08X}:{:08X}", VID, pid);
    for entry in fs::read_dir("/sys/class/hidraw").ok()?.flatten() {
        let dev = entry.path().join("device");
        let uevent = fs::read_to_string(dev.join("uevent")).unwrap_or_default();
        if !uevent.lines().any(|l| l == want) {
            continue;
        }
        // .../3-1.3.3:1.<iface>/0003:19F5:6120.0006
        let real = fs::canonicalize(&dev).ok()?;
        let parent = real.parent()?.file_name()?.to_string_lossy().to_string();
        let if_num = parent.rsplit('.').next()?.parse::<u8>().ok()?;
        if if_num == iface {
            return Some(PathBuf::from("/dev").join(entry.file_name()));
        }
    }
    None
}

fn wait_for(pid: u16, iface: u8, timeout: Duration) -> Option<PathBuf> {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if let Some(p) = find_hidraw(pid, iface) {
            sleep(Duration::from_millis(300)); // give udev time to apply permissions
            return Some(p);
        }
        sleep(Duration::from_millis(100));
    }
    None
}

fn pkt(bytes: &[u8]) -> [u8; 64] {
    let mut p = [0u8; 64];
    p[..bytes.len()].copy_from_slice(bytes);
    p
}

fn ok(resp: &[u8; 64]) -> bool {
    resp[0] == 0 && resp[1] == 0
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect::<Vec<_>>().join(" ")
}

// ---------------------------------------------------------------- commands

fn cmd_list() -> Result<(), String> {
    let mut any = false;
    for (pid, name) in [(PID_APP, "normal"), (PID_IAP, "IAP/bootloader")] {
        for iface in 0..4 {
            if let Some(p) = find_hidraw(pid, iface) {
                println!("{VID:04x}:{pid:04x} if{iface} ({name}) -> {}", p.display());
                any = true;
            }
        }
    }
    if !any {
        println!("No NuPhy Air75 HE found.");
    }
    Ok(())
}

fn enter_iap() -> Result<PathBuf, String> {
    if let Some(p) = find_hidraw(PID_IAP, IFACE_IAP) {
        println!("Already in IAP mode ({}).", p.display());
        return Ok(p);
    }
    let path = find_hidraw(PID_APP, IFACE_APP_CFG)
        .ok_or("Keyboard not found in normal mode (19f5:6120 if1).")?;
    println!("Requesting IAP mode via {} ...", path.display());
    let mut dev = HidDev::open(path)?;
    dev.send(&pkt(&[0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01]))?;
    drop(dev);
    let p = wait_for(PID_IAP, IFACE_IAP, Duration::from_secs(10))
        .ok_or("The keyboard did not show up as 19f5:6f10 within 10 s.")?;
    println!("IAP mode: {}", p.display());
    Ok(p)
}

fn check_image(img: &[u8]) -> Result<(), String> {
    if img.len() < 8 {
        return Err("image too small".into());
    }
    if img.len() > APP_MAX {
        return Err(format!("image of {} B exceeds the maximum of {} B", img.len(), APP_MAX));
    }
    let sp = u32::from_le_bytes(img[0..4].try_into().unwrap());
    let rv = u32::from_le_bytes(img[4..8].try_into().unwrap());
    if !(0x2000_0000..=0x2010_0000).contains(&sp) {
        return Err(format!("initial SP {sp:#010x} does not point to RAM"));
    }
    if rv & 1 == 0 || rv < APP_BASE || rv >= APP_BASE + img.len() as u32 {
        return Err(format!(
            "reset vector {rv:#010x} outside the image ({APP_BASE:#010x}..{:#010x}) or missing the Thumb bit",
            APP_BASE + img.len() as u32
        ));
    }
    if img.len() <= CFG_OFFSET {
        return Err(format!(
            "the image does not reach the config block (offset {CFG_OFFSET:#x}); \
             the bootloader could stay in IAP forever"
        ));
    }
    if img[CFG_OFFSET] & 1 != 0 {
        println!("WARNING: the IAP bit (byte {CFG_OFFSET:#x}) is set: the bootloader will likely stay in IAP.");
    }
    println!(
        "Image OK: {} B, SP={sp:#010x}, Reset={rv:#010x}, cfg[0]={:#04x}",
        img.len(),
        img[CFG_OFFSET]
    );
    Ok(())
}

fn cmd_flash(file: PathBuf, dry_run: bool, yes: bool) -> Result<(), String> {
    let mut img = fs::read(&file).map_err(|e| format!("{}: {e}", file.display()))?;
    while img.len() % 4 != 0 {
        img.push(0);
    }
    check_image(&img)?;

    // Last byte (e2prom): 0 = app only; 2 would also erase the config area.
    let erase = pkt(&[CMD_ERASE, 0x07, 0, 0, 0, 0, 0]);
    let chunks: Vec<(u32, &[u8])> = img
        .chunks(CHUNK)
        .enumerate()
        .map(|(i, c)| ((i * CHUNK) as u32, c))
        .collect();
    let mk = |cmd: u8, off: u32, data: &[u8]| {
        let mut p = [0u8; 64];
        p[0] = cmd;
        p[1] = data.len() as u8;
        p[2..6].copy_from_slice(&off.to_le_bytes());
        p[6..6 + data.len()].copy_from_slice(data);
        p
    };

    println!("Plan: ERASE -> {} x PROM -> {} x VERIFY -> END -> SUCC", chunks.len(), chunks.len());
    if dry_run {
        println!("  {}", hex(&erase[..8]));
        for (off, c) in chunks.iter().take(2) {
            println!("  {}", hex(&mk(CMD_PROM, *off, c)[..6 + c.len()]));
        }
        println!("  ...");
        println!("  {}", hex(&[CMD_END, 2, 0, 0]));
        println!("  {}", hex(&[CMD_SUCC, 1, 1]));
        println!("(dry run: nothing was sent)");
        return Ok(());
    }
    if !yes {
        return Err("pass --yes to actually flash (or --dry-run to show the packets)".into());
    }

    let path = enter_iap()?;
    let mut dev = HidDev::open(path)?;
    let t = Duration::from_secs(2);

    let r = dev.transact(&erase, Duration::from_secs(10))?;
    if !ok(&r) {
        return Err(format!("ERASE failed: {}", hex(&r[..8])));
    }
    println!("Erase OK");

    for (name, cmd) in [("Writing", CMD_PROM), ("Verifying", CMD_VERIFY)] {
        for (i, (off, c)) in chunks.iter().enumerate() {
            let r = dev.transact(&mk(cmd, *off, c), t)?;
            if !ok(&r) {
                return Err(format!("{name}: failed at offset {off:#x}: {}", hex(&r[..8])));
            }
            if i % 256 == 0 || i + 1 == chunks.len() {
                print!("\r{name}: {:3}%", (i + 1) * 100 / chunks.len());
                std::io::stdout().flush().ok();
            }
        }
        println!();
    }

    let r = dev.transact(&pkt(&[CMD_END, 2, 0, 0]), t)?;
    println!("END -> {}", hex(&r[..4]));
    dev.send(&pkt(&[CMD_SUCC, 1, 1]))?;
    let _ = dev.recv(Duration::from_millis(500)); // it usually disconnects before answering
    drop(dev);
    println!("SUCC sent, waiting for the keyboard to reboot...");
    sleep(Duration::from_secs(1));
    let deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < deadline {
        if find_hidraw(PID_APP, IFACE_APP_CFG).is_some() {
            println!("Back in normal mode (19f5:6120).");
            return Ok(());
        }
        if find_hidraw(PID_IAP, IFACE_IAP).is_some() && Instant::now() + Duration::from_secs(5) > deadline {
            println!("Back in IAP mode (19f5:6f10): the bootloader did not start the app.");
            return Ok(());
        }
        sleep(Duration::from_millis(200));
    }
    if find_hidraw(PID_IAP, IFACE_IAP).is_some() {
        println!("Back in IAP mode (19f5:6f10): the bootloader did not start the app.");
    } else {
        println!("The keyboard did not reappear within 8 s. Check `open-air75he-flash list`.");
    }
    Ok(())
}

/// Turns a thumbv7em ELF into the app image for 0x08005000, adding the identity block and the
/// config block at 0x08020800 (byte 0 = 0x50, IAP bit clear) so the bootloader starts it.
fn cmd_pack(elf_path: &str, out: &str) -> Result<(), String> {
    let elf = fs::read(elf_path).map_err(|e| format!("{elf_path}: {e}"))?;
    if elf.len() < 52 || &elf[0..4] != b"\x7fELF" || elf[4] != 1 || elf[5] != 1 {
        return Err("not a little-endian ELF32 file".into());
    }
    let u16_at = |o: usize| u16::from_le_bytes([elf[o], elf[o + 1]]) as usize;
    let u32_at = |o: usize| u32::from_le_bytes(elf[o..o + 4].try_into().unwrap());
    let (phoff, phentsize, phnum) = (u32_at(28) as usize, u16_at(42), u16_at(44));
    let mut img = vec![0xFFu8; CFG_OFFSET + 64];
    let mut end = 0usize;
    for i in 0..phnum {
        let ph = phoff + i * phentsize;
        let (ptype, off, paddr, filesz) = (u32_at(ph), u32_at(ph + 4) as usize, u32_at(ph + 12), u32_at(ph + 16) as usize);
        if ptype != 1 || filesz == 0 {
            continue;
        }
        if paddr < APP_BASE || (paddr - APP_BASE) as usize + filesz > ID_OFFSET {
            return Err(format!("segment at {paddr:#010x} (+{filesz}) outside 0x08005000..0x08020000"));
        }
        let o = (paddr - APP_BASE) as usize;
        img[o..o + filesz].copy_from_slice(&elf[off..off + filesz]);
        end = end.max(o + filesz);
        println!("  segment {paddr:#010x} {filesz} B");
    }
    if end == 0 {
        return Err("the ELF has no loadable segments".into());
    }
    img[ID_OFFSET..ID_OFFSET + ID_BLOCK.len()].copy_from_slice(&ID_BLOCK);
    img[CFG_OFFSET] = 0x50; // bit 0 clear -> the bootloader starts the app
    check_image(&img)?;
    fs::write(out, &img).map_err(|e| format!("{out}: {e}"))?;
    println!("Image written to {out} ({} B, {} B of code)", img.len(), end);
    Ok(())
}

fn usage() -> ExitCode {
    eprintln!(
        "usage:
  open-air75he-flash list
  open-air75he-flash enter-iap
  open-air75he-flash pack <firmware.elf> <app.bin>
  open-air75he-flash flash <app.bin> [--dry-run] [--yes]

  <app.bin> is the application image loaded at 0x08005000 (as produced by `pack`).
  --dry-run  validate the image and print the packets without sending anything.
  --yes      actually flash the keyboard."
    );
    ExitCode::from(2)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let res = match args.first().map(String::as_str) {
        Some("list") => cmd_list(),
        Some("enter-iap") => enter_iap().map(|_| ()),
        Some("pack") if args.len() == 3 => cmd_pack(&args[1], &args[2]),
        Some("flash") => {
            let Some(file) = args.get(1).filter(|a| !a.starts_with("--")) else {
                return usage();
            };
            for a in &args[2..] {
                if !["--dry-run", "--yes"].contains(&a.as_str()) {
                    eprintln!("unknown option: {a}");
                    return usage();
                }
            }
            let has = |f: &str| args.iter().any(|a| a == f);
            cmd_flash(file.into(), has("--dry-run"), has("--yes"))
        }
        _ => return usage(),
    };
    match res {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
