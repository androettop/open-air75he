//! Routines: small automations that run on the keyboard. Each one is a graph of up to `MAX_NODES`
//! nodes stored in flash and interpreted in place: node 0 is the trigger, `next`/`alt` links make
//! the flow (conditions take `alt` when false), and arguments are constants or the value of a
//! sensor node (bit k of `refs` set: argument k is a node index).
//!
//! Storage: 8 slots of 512 B, kept by `store` (RAM image, flash `0x0803_8000..0x0803_9000`):
//! `[MAGIC, meta (nodes, enabled), name × 3 words, crc, node × MAX_NODES (3 words each)]`.
//! Node: `type, next, alt, refs, a i16, b i16, c i16, x, y` (x, y: editor position).
//!
//! Work per loop is bounded: triggers are checked from a RAM cache, and a running routine executes
//! at most `STEPS_PER_TICK` nodes, pausing on waits.

use crate::matrix::{Matrix, N};
use crate::store::{self, Region};

pub const ROUTINES: usize = 8;
pub const MAX_NODES: usize = 40;
pub const NAME_LEN: usize = 12;
pub const VARS: usize = 8;

const SLOT_WORDS: usize = store::SLOT_WORDS;
const HEADER_WORDS: usize = 6;
const NODE_WORDS: usize = 3;
const MAGIC: u32 = 0x5452_3741; // "A7RT"
const _: () = assert!(HEADER_WORDS + MAX_NODES * NODE_WORDS <= SLOT_WORDS);
const _: () = assert!(ROUTINES == store::ROUTINE_SLOTS);

const NONE: u8 = 0xFF;
const STEPS_PER_TICK: usize = 16;
/// Nesting of sensor nodes (math of math…).
const EVAL_DEPTH: u8 = 4;
/// LED highlights at once.
const FLASHES: usize = 8;

// Triggers (node 0).
pub const T_KEY_PRESS: u8 = 1;
pub const T_KEY_RELEASE: u8 = 2;
pub const T_KEY_HOLD: u8 = 3;
pub const T_KEY_DEPTH: u8 = 4;
pub const T_COMBO: u8 = 5;
pub const T_LAYER_ON: u8 = 6;
pub const T_LAYER_OFF: u8 = 7;
pub const T_MODE: u8 = 8;
pub const T_BOOT: u8 = 9;
pub const T_TIMER: u8 = 10;
pub const T_IDLE: u8 = 11;
pub const T_ACTIVE: u8 = 12;
pub const T_LOCK_LED: u8 = 13;
pub const T_DOUBLE_TAP: u8 = 14;

// Actions.
pub const A_TAP: u8 = 32;
pub const A_PRESS: u8 = 33;
pub const A_RELEASE: u8 = 34;
pub const A_WAIT: u8 = 35;
pub const A_MACRO: u8 = 36;
pub const A_BRIGHTNESS: u8 = 37;
pub const A_KEY_EFFECT: u8 = 38;
pub const A_KEY_COLOR: u8 = 39;
pub const A_SIDE_COLOR: u8 = 40;
pub const A_FLASH_KEY: u8 = 41;
pub const A_SET_VAR: u8 = 42;
pub const A_ADD_VAR: u8 = 43;
pub const A_LAYER: u8 = 44;
pub const A_MODE: u8 = 45;
pub const A_GAMEPAD: u8 = 46;
pub const A_STOP: u8 = 47;
pub const A_RUN: u8 = 48;
pub const A_SPEED: u8 = 49;
pub const A_FLASH_ALL: u8 = 50;
pub const A_LOCK: u8 = 51;

// Conditions.
pub const C_COMPARE: u8 = 64;
pub const C_CHANCE: u8 = 65;

// Sensors (values).
pub const S_KEY_DEPTH: u8 = 96;
pub const S_KEY_DOWN: u8 = 97;
pub const S_LAYER: u8 = 98;
pub const S_MODE: u8 = 99;
pub const S_UPTIME: u8 = 100;
pub const S_IDLE: u8 = 101;
pub const S_KPM: u8 = 102;
pub const S_LOCK: u8 = 103;
pub const S_BRIGHTNESS: u8 = 104;
pub const S_VAR: u8 = 105;
pub const S_RANDOM: u8 = 106;
pub const S_GAMEPAD: u8 = 107;
pub const S_MATH: u8 = 108;
pub const S_EFFECT: u8 = 109;

#[derive(Clone, Copy, Default)]
pub struct Node {
    pub kind: u8,
    pub next: u8,
    pub alt: u8,
    pub refs: u8,
    pub args: [i16; 3],
}

fn words(slot: usize) -> &'static [u32; SLOT_WORDS] {
    store::slot(Region::Routines, slot)
}

fn decode(w: [u32; 3]) -> Node {
    let [kind, next, alt, refs] = w[0].to_le_bytes();
    let (a, b) = (w[1] as u16 as i16, (w[1] >> 16) as u16 as i16);
    let c = w[2] as u16 as i16;
    Node { kind, next, alt, refs, args: [a, b, c] }
}

/// Node `i` of a stored routine.
fn node(slot: usize, i: usize) -> Node {
    if i >= MAX_NODES {
        return Node { kind: 0, next: NONE, alt: NONE, refs: 0, args: [0; 3] };
    }
    let o = HEADER_WORDS + i * NODE_WORDS;
    let w = words(slot);
    decode([w[o], w[o + 1], w[o + 2]])
}

/// CRC-32 of a word stream (no buffer on the stack).
fn crc(words: impl Iterator<Item = u32>) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for w in words {
        for b in w.to_le_bytes() {
            c ^= b as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
    }
    !c
}

#[derive(Clone, Copy, Default)]
pub struct Header {
    pub nodes: u8,
    pub enabled: bool,
    pub name: [u8; NAME_LEN],
}

/// Header of a stored routine, if the slot holds a valid one.
pub fn header(slot: usize) -> Option<Header> {
    if slot >= ROUTINES {
        return None;
    }
    let w = words(slot);
    if w[0] != MAGIC {
        return None;
    }
    let meta = w[1];
    let nodes = (meta as u8).min(MAX_NODES as u8) as usize;
    let body = w[1..5].iter().chain(&w[HEADER_WORDS..HEADER_WORDS + nodes * NODE_WORDS]).copied();
    if crc(body) != w[5] {
        return None;
    }
    let mut name = [0u8; NAME_LEN];
    for i in 0..3 {
        name[4 * i..4 * i + 4].copy_from_slice(&w[2 + i].to_le_bytes());
    }
    Some(Header { nodes: nodes as u8, enabled: meta & 0x100 != 0, name })
}

/// Raw words of stored node `i` (for reading back to the host).
pub fn node_words(slot: usize, i: usize) -> [u32; 3] {
    if slot >= ROUTINES || i >= MAX_NODES {
        return [0; 3];
    }
    let o = HEADER_WORDS + i * NODE_WORDS;
    let w = words(slot);
    [w[o], w[o + 1], w[o + 2]]
}

/// A routine being uploaded by the host.
pub struct Staging {
    pub header: Header,
    pub nodes: [[u32; 3]; MAX_NODES],
}

impl Staging {
    pub const fn new() -> Self {
        Self { header: Header { nodes: 0, enabled: false, name: [0; NAME_LEN] }, nodes: [[0; 3]; MAX_NODES] }
    }

    /// Writes the staged routine to `slot` (or empties it). False if routines are unavailable.
    #[inline(never)]
    pub fn commit(&self, slot: usize, erase: bool) -> bool {
        if slot >= ROUTINES {
            return false;
        }
        let mut dst = [0xFFFF_FFFFu32; SLOT_WORDS];
        if !erase {
            let h = &self.header;
            let n = (h.nodes as usize).min(MAX_NODES);
            dst[0] = MAGIC;
            dst[1] = n as u32 | (h.enabled as u32) << 8;
            for i in 0..3 {
                dst[2 + i] = u32::from_le_bytes([h.name[4 * i], h.name[4 * i + 1], h.name[4 * i + 2], h.name[4 * i + 3]]);
            }
            for (i, nw) in self.nodes[..n].iter().enumerate() {
                dst[HEADER_WORDS + i * NODE_WORDS..HEADER_WORDS + (i + 1) * NODE_WORDS].copy_from_slice(nw);
            }
            dst[5] = crc(dst[1..5].iter().chain(&dst[HEADER_WORDS..HEADER_WORDS + n * NODE_WORDS]).copied());
        }
        store::write(Region::Routines, slot, &dst)
    }
}

/// What the routines see of the keyboard this loop.
pub struct Inputs<'a> {
    pub matrix: &'a Matrix,
    pub ms: u32,
    pub layer_mask: u8,
    pub mode: u8,
    /// Host LEDs: bit 0 Num Lock, 1 Caps Lock, 2 Scroll Lock.
    pub host_leds: u8,
    pub brightness: u8,
    pub gamepad_on: bool,
    pub key_effect: u8,
}

/// What the routines ask the main loop to do (applied after `step`).
#[derive(Default)]
pub struct Outputs {
    /// Keycodes to "press and release" through the normal key handling (lighting, settings, mode,
    /// macros, layers…), up to 4 per loop.
    pub keys: [u16; 4],
    pub key_count: usize,
    pub brightness: Option<u8>,
    pub key_effect: Option<u8>,
    pub key_color: Option<(u8, u8)>,
    pub side_color: Option<(u8, u8)>,
    pub speed: Option<u8>,
    pub layer: Option<(u8, u8)>,
    pub mode: Option<u8>,
    pub gamepad: Option<u8>,
    pub macro_play: Option<u8>,
    /// Lock the encrypted data.
    pub lock: bool,
    /// The keys held by routines changed (send a report).
    pub held_changed: bool,
}

impl Outputs {
    pub fn key(&mut self, code: u16) {
        if self.key_count < self.keys.len() {
            self.keys[self.key_count] = code;
            self.key_count += 1;
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Cached {
    valid: bool,
    enabled: bool,
    trigger: Node,
}

#[derive(Clone, Copy, Default)]
struct Run {
    running: bool,
    pc: u8,
    wait_until: Option<u32>,
    /// Trigger state: pending hold, armed depth, last tap, timer.
    since: Option<u32>,
    armed: bool,
    last_tap: Option<u32>,
    next_fire: u32,
    fired: bool,
}

#[derive(Clone, Copy, Default)]
struct Flash {
    led: u8,
    rgb: [u8; 3],
    until: u32,
}

pub struct Routines {
    cache: [Cached; ROUTINES],
    run: [Run; ROUTINES],
    pub vars: [i32; VARS],
    /// Keys held by routines (included in the reports, like a macro's).
    held: [u16; 8],
    n_held: usize,
    /// A tapped key to release next loop.
    tap_up: Option<u16>,
    prev_pressed: [bool; N],
    last_press: u32,
    /// Presses in the last 6 × 10 s (typing speed).
    press_buckets: [u16; 6],
    bucket_at: u32,
    prev_mask: u8,
    prev_mode: u8,
    prev_leds: u8,
    booted: bool,
    seed: u32,
    flashes: [Flash; FLASHES],
    flash_all: Option<([u8; 3], u32)>,
    /// Safe mode: nothing runs.
    pub disabled: bool,
    /// Live values of one routine's sensor nodes, for the editor: the slot asked for (and until
    /// when, refreshed by each request) and the values of its last evaluation.
    peek_slot: u8,
    peek_asked: bool,
    peek_until: u32,
    peek_at: u32,
    pub peeked: [i32; MAX_NODES],
}

impl Routines {
    pub const fn new() -> Self {
        Self {
            cache: [Cached { valid: false, enabled: false, trigger: Node { kind: 0, next: NONE, alt: NONE, refs: 0, args: [0; 3] } }; ROUTINES],
            run: [Run { running: false, pc: 0, wait_until: None, since: None, armed: false, last_tap: None, next_fire: 0, fired: false }; ROUTINES],
            vars: [0; VARS],
            held: [0; 8],
            n_held: 0,
            tap_up: None,
            prev_pressed: [false; N],
            last_press: 0,
            press_buckets: [0; 6],
            bucket_at: 0,
            prev_mask: 1,
            prev_mode: 0xFF,
            prev_leds: 0,
            booted: false,
            seed: 0x1234_5678,
            flashes: [Flash { led: 0, rgb: [0; 3], until: 0 }; FLASHES],
            flash_all: None,
            disabled: false,
            peek_slot: 0xFF,
            peek_asked: false,
            peek_until: 0,
            peek_at: 0,
            peeked: [0; MAX_NODES],
        }
    }

    /// Re-reads the routine headers (after boot or an upload).
    pub fn reload(&mut self) {
        for slot in 0..ROUTINES {
            let h = header(slot);
            self.cache[slot] = Cached { valid: h.is_some(), enabled: h.is_some_and(|h| h.enabled && h.nodes > 0), trigger: node(slot, 0) };
            self.run[slot] = Run::default();
        }
    }

    /// Re-reads one slot after it was saved: only that routine restarts, the others keep running
    /// (stopping them could leave a half-done change, e.g. lights dimmed waiting to come back).
    /// Returns whether it was running.
    pub fn reload_slot(&mut self, slot: usize) -> bool {
        if slot >= ROUTINES {
            return false;
        }
        let was = self.run[slot].running;
        let h = header(slot);
        self.cache[slot] = Cached { valid: h.is_some(), enabled: h.is_some_and(|h| h.enabled && h.nodes > 0), trigger: node(slot, 0) };
        self.run[slot] = Run::default();
        was
    }

    /// The editor shows routine `slot`: evaluate its sensor nodes for a while (see `peeked`).
    pub fn peek(&mut self, slot: u8) {
        if slot != self.peek_slot {
            self.peeked = [0; MAX_NODES];
        }
        self.peek_slot = slot;
        self.peek_asked = true;
    }

    /// Evaluates the peeked routine's sensors ~10 times a second while the editor keeps asking
    /// (never random ones: that would change what the routines draw).
    fn update_peek(&mut self, io: &Inputs) {
        if self.peek_asked {
            self.peek_asked = false;
            self.peek_until = io.ms.wrapping_add(2000);
        }
        let slot = self.peek_slot as usize;
        if slot >= ROUTINES || (io.ms.wrapping_sub(self.peek_until) as i32) >= 0 || io.ms.wrapping_sub(self.peek_at) < 100 {
            return;
        }
        self.peek_at = io.ms;
        let count = header(slot).map_or(0, |h| (h.nodes as usize).min(MAX_NODES));
        for i in 0..count {
            let n = node(slot, i);
            self.peeked[i] = if (S_KEY_DEPTH..=S_MATH).contains(&n.kind) && n.kind != S_RANDOM { self.sensor(slot, &n, io, 4) } else { 0 };
        }
    }

    /// Presses and releases a key that goes in the reports (`macros::playable`), like a tap node.
    pub fn tap(&mut self, code: u16) {
        self.hold(code, true);
        self.tap_up = Some(code);
    }

    /// A key tapped with `tap` is still down (released next loop).
    pub fn tapping(&self) -> bool {
        self.tap_up.is_some()
    }

    pub fn running_mask(&self) -> u8 {
        self.run.iter().enumerate().fold(0, |m, (i, r)| if r.running { m | 1 << i } else { m })
    }

    pub fn held(&self) -> &[u16] {
        &self.held[..self.n_held]
    }

    fn hold(&mut self, code: u16, down: bool) {
        if down {
            if self.n_held < self.held.len() && !self.held().contains(&code) {
                self.held[self.n_held] = code;
                self.n_held += 1;
            }
        } else if let Some(i) = self.held().iter().position(|&c| c == code) {
            self.held.copy_within(i + 1..self.n_held, i);
            self.n_held -= 1;
        }
    }

    fn random(&mut self) -> u32 {
        // xorshift32
        let mut x = self.seed;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.seed = x;
        x
    }

    /// Starts routine `slot` from its first node (manual run from the host or `A_RUN`).
    pub fn start(&mut self, slot: usize) {
        if slot < ROUTINES && self.cache[slot].valid && !self.disabled {
            let next = self.cache[slot].trigger.next;
            if next != NONE {
                self.run[slot] = Run { running: true, pc: next, wait_until: None, ..self.run[slot] };
            }
        }
    }

    pub fn stop_all(&mut self) {
        for r in self.run.iter_mut() {
            r.running = false;
        }
    }

    /// Value of argument `k` of node `n` (constant or sensor).
    fn arg(&mut self, slot: usize, n: &Node, k: usize, io: &Inputs, depth: u8) -> i32 {
        if n.refs & (1 << k) == 0 {
            return n.args[k] as i32;
        }
        if depth == 0 {
            return 0;
        }
        let src = node(slot, n.args[k] as u16 as usize);
        self.sensor(slot, &src, io, depth - 1)
    }

    fn sensor(&mut self, slot: usize, s: &Node, io: &Inputs, depth: u8) -> i32 {
        let key = |v: i32| (v.max(0) as usize).min(N - 1);
        match s.kind {
            S_KEY_DEPTH => io.matrix.depth_permille(key(self.arg(slot, s, 0, io, depth))) as i32 / 10,
            S_KEY_DOWN => io.matrix.is_pressed(key(self.arg(slot, s, 0, io, depth))) as i32,
            S_LAYER => (io.layer_mask >> (self.arg(slot, s, 0, io, depth) & 7) & 1) as i32,
            S_MODE => io.mode as i32 + 1,
            S_UPTIME => (io.ms / 1000) as i32,
            S_IDLE => (io.ms.wrapping_sub(self.last_press) / 1000) as i32,
            S_KPM => self.press_buckets.iter().map(|&b| b as i32).sum(),
            S_LOCK => (io.host_leds >> (self.arg(slot, s, 0, io, depth) & 3) & 1) as i32,
            S_BRIGHTNESS => io.brightness as i32,
            S_VAR => self.vars[(self.arg(slot, s, 0, io, depth).max(0) as usize).min(VARS - 1)],
            S_RANDOM => {
                let max = self.arg(slot, s, 0, io, depth).max(1) as u32;
                (self.random() % max) as i32
            }
            S_GAMEPAD => io.gamepad_on as i32,
            S_EFFECT => io.key_effect as i32,
            S_MATH => {
                let (a, op, b) = (self.arg(slot, s, 0, io, depth), s.args[1], self.arg(slot, s, 2, io, depth));
                match op {
                    0 => a.saturating_add(b),
                    1 => a.saturating_sub(b),
                    2 => a.saturating_mul(b),
                    3 => a.checked_div(b).unwrap_or(0),
                    4 => a.checked_rem(b).unwrap_or(0),
                    5 => a.min(b),
                    _ => a.max(b),
                }
            }
            _ => 0,
        }
    }

    /// Whether the trigger of `slot` fires this loop.
    fn triggered(&mut self, slot: usize, io: &Inputs, pressed_now: &[bool; N]) -> bool {
        let t = self.cache[slot].trigger;
        let key = (t.args[0].max(0) as usize).min(N - 1);
        let (was, is) = (self.prev_pressed[key], pressed_now[key]);
        let r = &mut self.run[slot];
        match t.kind {
            T_KEY_PRESS => is && !was,
            T_KEY_RELEASE => was && !is,
            T_KEY_HOLD => {
                if is && !was {
                    r.since = Some(io.ms);
                }
                if !is {
                    r.since = None;
                }
                match r.since {
                    Some(s) if io.ms.wrapping_sub(s) >= t.args[1].max(0) as u32 => {
                        r.since = None;
                        true
                    }
                    _ => false,
                }
            }
            T_KEY_DEPTH => {
                let deep = io.matrix.depth_permille(key) as i32 >= t.args[1] as i32 * 10;
                let fire = deep && !r.armed;
                r.armed = deep;
                fire
            }
            T_COMBO => {
                let other = (t.args[1].max(0) as usize).min(N - 1);
                let both = is && pressed_now[other];
                let fire = both && !r.armed;
                r.armed = both;
                fire
            }
            T_DOUBLE_TAP => {
                if is && !was {
                    let window = t.args[1].max(1) as u32;
                    if r.last_tap.is_some_and(|l| io.ms.wrapping_sub(l) <= window) {
                        r.last_tap = None;
                        return true;
                    }
                    r.last_tap = Some(io.ms);
                }
                false
            }
            T_LAYER_ON | T_LAYER_OFF => {
                let bit = 1u8 << (t.args[0] & 7);
                let (before, now) = (self.prev_mask & bit != 0, io.layer_mask & bit != 0);
                if t.kind == T_LAYER_ON { now && !before } else { before && !now }
            }
            T_MODE => io.mode != self.prev_mode && self.prev_mode != 0xFF && (t.args[0] < 0 || t.args[0] as u8 == io.mode),
            T_BOOT => !self.booted,
            T_TIMER => {
                let period = (t.args[0].max(1) as u32) * 1000;
                if r.next_fire == 0 {
                    r.next_fire = io.ms.wrapping_add(period);
                }
                if (io.ms.wrapping_sub(r.next_fire) as i32) >= 0 {
                    r.next_fire = io.ms.wrapping_add(period);
                    return true;
                }
                false
            }
            T_IDLE => {
                let idle = io.ms.wrapping_sub(self.last_press) >= (t.args[0].max(1) as u32) * 1000;
                let fire = idle && !r.fired;
                r.fired = idle;
                fire
            }
            T_ACTIVE => {
                // A press after at least `a` seconds without any.
                let any = pressed_now.iter().zip(self.prev_pressed.iter()).any(|(&n, &p)| n && !p);
                any && io.ms.wrapping_sub(self.last_press) >= (t.args[0].max(1) as u32) * 1000
            }
            T_LOCK_LED => {
                let bit = 1u8 << (t.args[0] & 3);
                let (before, now) = (self.prev_leds & bit != 0, io.host_leds & bit != 0);
                before != now && now == (t.args[1] != 0)
            }
            _ => false,
        }
    }

    /// One loop: fires triggers, advances running routines, keeps typing statistics.
    /// `report_free`: the previous report was sent (a key change may happen now).
    pub fn step(&mut self, io: &Inputs, report_free: bool, out: &mut Outputs) {
        self.update_peek(io);
        let mut pressed_now = [false; N];
        let mut new_presses = 0u16;
        for (i, p) in pressed_now.iter_mut().enumerate() {
            *p = io.matrix.is_pressed(i);
            if *p && !self.prev_pressed[i] {
                new_presses += 1;
            }
        }
        // Typing speed: 10 s buckets.
        if io.ms.wrapping_sub(self.bucket_at) >= 10_000 {
            self.bucket_at = io.ms;
            self.press_buckets.copy_within(0..5, 1);
            self.press_buckets[0] = 0;
        }
        self.press_buckets[0] = self.press_buckets[0].saturating_add(new_presses);
        self.seed ^= io.ms.wrapping_mul(2_654_435_761);

        if !self.disabled {
            for slot in 0..ROUTINES {
                if self.cache[slot].enabled && self.triggered(slot, io, &pressed_now) && !self.run[slot].running {
                    self.start(slot);
                }
            }
            if report_free {
                if let Some(code) = self.tap_up.take() {
                    self.hold(code, false);
                    out.held_changed = true;
                } else {
                    for slot in 0..ROUTINES {
                        if self.run[slot].running && self.exec(slot, io, out) {
                            // One key change per loop, so each reaches the host.
                            break;
                        }
                    }
                }
            }
        }
        if new_presses > 0 {
            self.last_press = io.ms;
        }
        self.prev_pressed = pressed_now;
        self.prev_mask = io.layer_mask;
        self.prev_mode = io.mode;
        self.prev_leds = io.host_leds;
        self.booted = true;
    }

    /// Runs nodes of `slot` until a wait, the end, or a key change (returns true).
    fn exec(&mut self, slot: usize, io: &Inputs, out: &mut Outputs) -> bool {
        if let Some(t) = self.run[slot].wait_until {
            if (io.ms.wrapping_sub(t) as i32) < 0 {
                return false;
            }
            self.run[slot].wait_until = None;
        }
        for _ in 0..STEPS_PER_TICK {
            let pc = self.run[slot].pc;
            if pc == NONE || pc as usize >= MAX_NODES {
                self.run[slot].running = false;
                return false;
            }
            let n = node(slot, pc as usize);
            let a = self.arg(slot, &n, 0, io, EVAL_DEPTH);
            let mut next = n.next;
            let mut key_changed = false;
            match n.kind {
                A_TAP | A_PRESS | A_RELEASE => {
                    let code = a as u16;
                    if crate::macros::playable(code) {
                        self.hold(code, n.kind != A_RELEASE);
                        if n.kind == A_TAP {
                            self.tap_up = Some(code);
                        }
                        out.held_changed = true;
                        key_changed = true;
                    } else if n.kind != A_RELEASE {
                        // Lighting, settings, layers, macros…: handled like a key press.
                        out.key(code);
                    }
                }
                A_WAIT => {
                    self.run[slot].wait_until = Some(io.ms.wrapping_add(a.max(0) as u32));
                    self.run[slot].pc = next;
                    return false;
                }
                A_MACRO => out.macro_play = Some(a.clamp(0, 255) as u8),
                A_BRIGHTNESS => out.brightness = Some(a.clamp(0, 255) as u8),
                A_KEY_EFFECT => out.key_effect = Some(a.clamp(0, 255) as u8),
                A_KEY_COLOR | A_SIDE_COLOR => {
                    let s = self.arg(slot, &n, 1, io, EVAL_DEPTH).clamp(0, 255) as u8;
                    let hs = (a.rem_euclid(256) as u8, s);
                    if n.kind == A_KEY_COLOR {
                        out.key_color = Some(hs);
                    } else {
                        out.side_color = Some(hs);
                    }
                }
                A_SPEED => out.speed = Some(a.clamp(0, 255) as u8),
                A_FLASH_KEY | A_FLASH_ALL => {
                    let (hue, ms) = if n.kind == A_FLASH_KEY { (self.arg(slot, &n, 1, io, EVAL_DEPTH), self.arg(slot, &n, 2, io, EVAL_DEPTH)) } else { (a, self.arg(slot, &n, 1, io, EVAL_DEPTH)) };
                    // Hue < 0: white.
                    let rgb = if hue < 0 {
                        [255, 255, 255]
                    } else {
                        let (r, g, b) = crate::openrgb::hsv_to_rgb(hue.rem_euclid(256) as u8, 255, 255);
                        [r, g, b]
                    };
                    let until = io.ms.wrapping_add(ms.clamp(1, 60_000) as u32);
                    if n.kind == A_FLASH_ALL {
                        self.flash_all = Some((rgb, until));
                    } else {
                        let led = (a.max(0) as usize).min(N - 1) as u8;
                        let free = self.flashes.iter().position(|f| f.led == led || (f.until.wrapping_sub(io.ms) as i32) <= 0).unwrap_or(0);
                        self.flashes[free] = Flash { led, rgb, until };
                    }
                }
                A_SET_VAR | A_ADD_VAR => {
                    let v = self.arg(slot, &n, 1, io, EVAL_DEPTH);
                    let i = (a.max(0) as usize).min(VARS - 1);
                    self.vars[i] = if n.kind == A_SET_VAR { v } else { self.vars[i].saturating_add(v) };
                }
                A_LAYER => out.layer = Some(((a & 7) as u8, self.arg(slot, &n, 1, io, EVAL_DEPTH).clamp(0, 2) as u8)),
                A_MODE => out.mode = Some(a.clamp(0, 2) as u8),
                A_GAMEPAD => out.gamepad = Some(a.clamp(0, 2) as u8),
                A_STOP => next = NONE,
                A_LOCK => {
                    out.lock = true;
                    next = NONE;
                }
                A_RUN => {
                    let other = (a.max(0) as usize).min(ROUTINES - 1);
                    if other != slot {
                        self.start(other);
                    }
                }
                C_COMPARE => {
                    let b = self.arg(slot, &n, 2, io, EVAL_DEPTH);
                    let ok = match n.args[1] {
                        0 => a == b,
                        1 => a != b,
                        2 => a < b,
                        3 => a > b,
                        4 => a <= b,
                        _ => a >= b,
                    };
                    if !ok {
                        next = n.alt;
                    }
                }
                C_CHANCE => {
                    if (self.random() % 100) as i32 >= a {
                        next = n.alt;
                    }
                }
                _ => next = NONE,
            }
            self.run[slot].pc = next;
            if next == NONE {
                self.run[slot].running = false;
            }
            if key_changed {
                return true;
            }
        }
        false
    }

    /// Paints LED highlights over the effect's frame.
    pub fn overlay(&mut self, lights: &mut crate::leds::Leds, ms: u32) {
        if let Some((rgb, until)) = self.flash_all {
            if (until.wrapping_sub(ms) as i32) > 0 {
                for i in 0..crate::leds::NUM_LEDS {
                    lights.set(i, rgb[0], rgb[1], rgb[2]);
                }
            } else {
                self.flash_all = None;
            }
        }
        for f in &self.flashes {
            if (f.until.wrapping_sub(ms) as i32) > 0 {
                lights.set(f.led as usize, f.rgb[0], f.rgb[1], f.rgb[2]);
            }
        }
    }

    /// Releases everything routines hold (safe mode, upload).
    pub fn release_all(&mut self) -> bool {
        let had = self.n_held > 0;
        self.n_held = 0;
        self.tap_up = None;
        had
    }
}
