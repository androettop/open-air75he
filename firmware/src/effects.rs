//! Lighting effects. Each effect advances one step when its threshold `base + k · speed` elapses
//! (half-milliseconds for keys, milliseconds for side bars); speed 255..0 maps to 0..4. Keys sit on
//! a 23 × 6 grid (`GRID`); reactive effects use four per-column masks (bit = row) that spread
//! diagonally. Pseudo-random patterns come from fixed tables (see docs/LIGHTING.md).

use crate::leds::Leds;
use crate::light::*;
use crate::matrix::{Matrix, N};
use crate::effect_tables::*;
use crate::openrgb::hsv_to_rgb;

const COLS: usize = 23;
const ROWS: usize = 6;
const SIDE_FIRST: usize = N; // 84..89 left bar, 90..95 right bar
const SIDE_LEDS: usize = 6;

type Rgb = (u8, u8, u8);

/// `(c · f + c) >> 8`.
fn sc((r, g, b): Rgb, f: u8) -> Rgb {
    let s = |c: u8| ((c as u16 * f as u16 + c as u16) >> 8) as u8;
    (s(r), s(g), s(b))
}

/// Hue `h` of the 224-step rainbow.
fn rb(h: u16) -> Rgb {
    let i = (h % 224) as usize * 3;
    (RAINBOW[i], RAINBOW[i + 1], RAINBOW[i + 2])
}

fn pal8(i: u8) -> Rgb {
    let i = (i & 7) as usize * 3;
    (PALETTE[i], PALETTE[i + 1], PALETTE[i + 2])
}

/// Folds a hue 224..255 into 0..223.
fn wrap224(x: u8) -> u8 {
    if x > 0xDF {
        x.wrapping_add(0x20)
    } else {
        x
    }
}

fn grid(c: usize, r: usize) -> Option<usize> {
    let v = GRID[c * ROWS + r];
    (v < N as u8).then_some(v as usize)
}

/// Grid column and row of each key.
const CELL_OF: [(u8, u8); N] = {
    let mut t = [(0u8, 0u8); N];
    let mut i = 0;
    while i < COLS * ROWS {
        let v = GRID[i];
        if (v as usize) < N {
            t[v as usize] = ((i / ROWS) as u8, (i % ROWS) as u8);
        }
        i += 1;
    }
    t
};

/// Threshold `base + k · s` scaled by 255, with s = 0..4 from the speed (255 = s 0).
fn threshold(base: u32, k: u32, speed: u8) -> u32 {
    base * 255 + k * (255 - speed as u32) * 4
}

struct Masks {
    up_left: [u8; COLS],
    up_right: [u8; COLS],
    down_right: [u8; COLS],
    down_left: [u8; COLS],
}

impl Masks {
    const EMPTY: Self = Self { up_left: [0; COLS], up_right: [0; COLS], down_right: [0; COLS], down_left: [0; COLS] };

    fn any(&self, c: usize) -> u8 {
        self.up_left[c] | self.up_right[c] | self.down_right[c] | self.down_left[c]
    }

    fn set_all(&mut self, c: usize, bits: u8) {
        self.up_left[c] |= bits;
        self.up_right[c] |= bits;
        self.down_right[c] |= bits;
        self.down_left[c] |= bits;
    }

    /// One step of diagonal propagation.
    fn propagate(&mut self) {
        let (a, b, c, d) = (self.up_left, self.up_right, self.down_right, self.down_left);
        for i in 0..COLS {
            let next = |m: &[u8; COLS]| if i + 1 < COLS { m[i + 1] } else { 0 };
            let prev = |m: &[u8; COLS]| if i > 0 { m[i - 1] } else { 0 };
            self.up_left[i] = a[i] >> 1 | next(&a);
            self.up_right[i] = b[i] >> 1 | prev(&b);
            self.down_right[i] = c[i] << 1 | prev(&c);
            self.down_left[i] = d[i] << 1 | next(&d);
        }
    }
}

pub struct Effects {
    /// Effect the state was initialised for; a change resets it.
    mode: u8,
    last_step: u32,
    steps: u32,
    /// Main phase.
    p: u16,
    /// Hue accumulator for key hits.
    h_acc: u8,
    /// Palette index of multicolour breathing.
    ci: u8,
    /// Per-effect auxiliary hue / counter.
    aux: u8,
    idx: u16,
    hue: [u8; N],
    life: [u8; N],
    masks: Masks,
    col_hue: [u8; COLS],
    swing_pos: i8,
    swing_dir: i8,
    held: [bool; N],
    // Side bars.
    side_mode: u8,
    side_last: u32,
    side_p: u16,
    side_phase: u8,
    side_ci: u8,
}

impl Effects {
    pub const fn new() -> Self {
        Self {
            mode: 0xFE,
            last_step: 0,
            steps: 0,
            p: 0,
            h_acc: 0,
            ci: 0,
            aux: 0,
            idx: 0,
            hue: [0; N],
            life: [0; N],
            masks: Masks::EMPTY,
            col_hue: [0; COLS],
            swing_pos: 0,
            swing_dir: 1,
            held: [false; N],
            side_mode: 0xFE,
            side_last: 0,
            side_p: 0,
            side_phase: 0,
            side_ci: 0,
        }
    }

    fn init(&mut self, mode: u8) {
        self.mode = mode;
        self.steps = 0;
        self.p = 0;
        self.idx = 0;
        self.aux = 0;
        self.masks = Masks::EMPTY;
        self.life = [0; N];
        self.hue = [0; N];
        match mode {
            KEY_FLOWER => {
                let mut h = 0u8;
                for i in 0..N {
                    h = wrap224(h.wrapping_add(FLOWER_STEP[i]));
                    self.hue[i] = h;
                }
            }
            KEY_GLISTEN => {
                let mut ph = 0u8;
                for &v in STAR_ORDER.iter() {
                    ph = (ph + 5) % 112;
                    if (v as usize) < N {
                        self.life[v as usize] = ph;
                    }
                }
            }
            KEY_SWING => {
                self.swing_pos = 0;
                self.swing_dir = 1;
            }
            KEY_RIPPLE_ON => self.life = [1; N],
            KEY_ACROSS | KEY_STARRY | KEY_FIREWORK => self.life = [0x5F; N],
            KEY_RAIN => {
                self.life = [0x5F; N];
                for c in 0..COLS {
                    self.col_hue[c] = (8 * c) as u8;
                }
            }
            _ => {}
        }
    }

    /// Records presses and releases; call after the matrix scan.
    pub fn observe(&mut self, m: &Matrix, light: &LightState) {
        for i in 0..N {
            let p = m.is_pressed(i);
            if p != self.held[i] {
                self.held[i] = p;
                self.on_key(i, p, light.key);
            }
        }
    }

    fn on_key(&mut self, i: usize, pressed: bool, k: KeyLight) {
        if k.mode != self.mode {
            return;
        }
        let (c, r) = CELL_OF[i];
        let (c, b) = (c as usize, 1u8 << r);
        match k.mode {
            KEY_RIPPLE | KEY_RIPPLE_ON if pressed => self.masks.set_all(c, b),
            KEY_SINGLE => {
                if pressed {
                    self.life[i] = 64;
                    self.hue[i] = self.aux;
                    if k.dir & 2 != 0 {
                        self.aux = wrap224(self.aux.wrapping_add(16));
                    }
                } else {
                    self.life[i] = 63;
                }
            }
            KEY_CELL => {
                let m = &mut self.masks.up_left;
                if pressed {
                    if c > 0 {
                        m[c - 1] |= b | b << 1;
                    }
                    if c + 1 < COLS {
                        m[c + 1] |= b | b >> 1;
                    }
                    m[c] |= b >> 1 | b << 1;
                } else {
                    m[c] |= b;
                }
            }
            _ => {}
        }
    }

    pub fn render(&mut self, light: &LightState, leds: &mut Leds, ms: u32) {
        // OpenRGB / SignalRGB direct mode: the host supplies all colours, at its own brightness.
        leds.set_host(light.key.mode == KEY_DIRECT);
        if light.key.mode == KEY_DIRECT {
            self.mode = KEY_DIRECT;
            return;
        }
        if light.key.mode != self.mode {
            self.init(light.key.mode);
            self.last_step = ms.wrapping_sub(1000);
        }
        self.key_step(light, leds, ms);
        self.side_step(light.side, leds, ms);
    }

    // ---------------------------------------------------------------------------------- keys

    /// Whether the threshold (in half-ms) has elapsed; if so, restarts the count.
    fn due(&mut self, ms: u32, base: u32, k: u32, speed: u8, strict: bool) -> bool {
        let cnt = ms.wrapping_sub(self.last_step).min(60_000) * 2 * 255;
        let thr = threshold(base, k, speed);
        let ok = if strict { cnt > thr } else { cnt >= thr };
        if ok {
            self.last_step = ms;
            self.steps = self.steps.wrapping_add(1);
        }
        ok
    }

    fn key_step(&mut self, light: &LightState, leds: &mut Leds, ms: u32) {
        let k = light.key;
        let colorful = k.dir & 2 != 0;
        let fwd = k.dir & 1 != 0;
        let user = hsv_to_rgb(k.hue, k.sat, 255);
        let v = k.val;
        let s = k.speed;
        // Key colour from its own hue, or the user colour when not multicolour.
        let base = |h: u8| if colorful { rb(h as u16) } else { user };
        let set = |leds: &mut Leds, i: usize, c: Rgb| leds.set(i, c.0, c.1, c.2);
        let col_keys = |c: usize| (0..ROWS).filter_map(move |r| grid(c, r));

        match k.mode {
            KEY_CUSTOM => {
                if self.due(ms, 51, 0, s, false) {
                    for i in 0..N {
                        let [r, g, b] = light.custom[i];
                        set(leds, i, sc((r, g, b), v));
                    }
                }
            }
            KEY_SPECTRUM => {
                if self.due(ms, 20, 8, s, true) {
                    self.p = if fwd { (self.p + 1) % 224 } else { (self.p + 223) % 224 };
                    for i in 0..N {
                        set(leds, i, sc(rb(self.p), v));
                    }
                }
            }
            KEY_GRADIENT => {
                if self.due(ms, 51, 0, s, false) {
                    for c in 0..COLS {
                        let (r0, g0, b0) = if colorful { rb(6 * c as u16) } else { user };
                        let mix = |x: u8, to: i32| (x as i32 + (to - x as i32) * c as i32 / 23) as u8;
                        let col = (mix(r0, 192), mix(g0, 255), mix(b0, 255));
                        let f = (v as u32 * (23 - c as u32) / 23) as u8;
                        for i in col_keys(c) {
                            set(leds, i, sc(col, f));
                        }
                    }
                }
            }
            KEY_STATIC => {
                if self.due(ms, 51, 0, s, false) {
                    for c in 0..COLS {
                        let col = if colorful { rb(9 * c as u16) } else { user };
                        for i in col_keys(c) {
                            set(leds, i, sc(col, v));
                        }
                    }
                }
            }
            KEY_BREATHE => {
                if self.due(ms, 22, 10, s, true) {
                    self.p = (self.p + 126) % 128;
                    if colorful && self.p == 0 {
                        self.ci = (self.ci + 1) & 7;
                    }
                    let c = if colorful { pal8(self.ci) } else { user };
                    let c = sc(sc(c, BREATH[self.p as usize]), v);
                    for i in 0..N {
                        set(leds, i, c);
                    }
                }
            }
            KEY_FLOWER => {
                if self.due(ms, 25, 12, s, true) {
                    for i in 0..N {
                        self.hue[i] = wrap224(self.hue[i].wrapping_add(3));
                        set(leds, i, sc(rb(self.hue[i] as u16), v));
                    }
                }
            }
            KEY_WAVE | KEY_WAVE_UPR => {
                if self.due(ms, 15, 8, s, true) {
                    let m = if colorful { 224 } else { 112 };
                    self.p = if fwd { (self.p + 3) % m } else { (self.p + m - 3) % m };
                    for c in 0..COLS {
                        for r in 0..ROWS {
                            let Some(i) = grid(c, r) else { continue };
                            let n = if k.mode == KEY_WAVE { c } else { r } as u16;
                            let col = if colorful {
                                rb(self.p + 11 * n)
                            } else {
                                sc(user, WAVE[((self.p + 9 * n) % 112) as usize])
                            };
                            set(leds, i, sc(col, v));
                        }
                    }
                }
            }
            KEY_FOUNTAIN => {
                if self.due(ms, 25, 8, s, false) {
                    let m = if colorful { 224 } else { 112 };
                    self.p = if fwd { (self.p + 3) % m } else { (self.p + m - 3) % m };
                    for g in 0..12u16 {
                        let col = if colorful {
                            rb(self.p + 16 * g)
                        } else {
                            sc(user, WAVE[((self.p + 16 * g) % 112) as usize])
                        };
                        for &led in &FOUNTAIN[g as usize * 13..g as usize * 13 + 13] {
                            if (led as usize) < N {
                                set(leds, led as usize, sc(col, v));
                            }
                        }
                    }
                }
            }
            KEY_GLISTEN => {
                if self.due(ms, 5, 10, s, true) {
                    for i in 0..N {
                        let c = CELL_OF[i].0 as u16;
                        let col = if colorful { rb(7 * c) } else { user };
                        set(leds, i, sc(sc(col, v), WAVE[(self.life[i] % 112) as usize]));
                        self.life[i] = (self.life[i] + 1) % 112;
                    }
                }
            }
            KEY_VORTEX => {
                if self.due(ms, 20, 5, s, true) {
                    let m = if colorful { 224 } else { 112 };
                    self.p = if fwd { (self.p + 3) % m } else { (self.p + m - 3) % m };
                    let mut q = self.p;
                    for &e in VORTEX.iter() {
                        let led = (e & 0x7F) as usize;
                        if led < N {
                            let col = if colorful { rb(q) } else { sc(user, WAVE[(q % 112) as usize]) };
                            set(leds, led, sc(col, v));
                        }
                        if e & 0x80 != 0 {
                            q = if colorful { (q + 18) % 224 } else { (q + 17) % 112 };
                        }
                    }
                }
            }
            KEY_TIDE => {
                if self.due(ms, 20, 6, s, true) {
                    self.p = (self.p + 117) % 120;
                    let t = TIDE[self.p as usize];
                    for c in 0..COLS {
                        let mut col = sc(if colorful { rb(7 * c as u16) } else { user }, v);
                        // Row 5 (bottom) gets t¹, row 0 gets t⁶.
                        for r in (0..ROWS).rev() {
                            col = sc(col, t);
                            if let Some(i) = grid(c, r) {
                                set(leds, i, col);
                            }
                        }
                    }
                }
            }
            KEY_SWING => {
                if self.due(ms, 8, 5, s, false) {
                    self.decay(leds, 1, colorful, user, v);
                    if self.steps % 5 == 0 {
                        self.masks = Masks::EMPTY;
                        self.masks.up_right[self.swing_pos as usize] = 0xFF;
                        self.hit(63, 2, 0);
                        self.masks = Masks::EMPTY;
                        if self.swing_pos + self.swing_dir < 0 || self.swing_pos + self.swing_dir >= COLS as i8 {
                            self.swing_dir = -self.swing_dir;
                        }
                        self.swing_pos += self.swing_dir;
                    }
                }
            }
            KEY_RIPPLE => {
                if self.due(ms, 20, 10, s, false) {
                    self.decay(leds, 5, colorful, user, v);
                    self.hit(63, 1, 16);
                    self.masks.propagate();
                    if self.life.iter().all(|&l| l == 0) {
                        self.hue = [self.hue[0]; N];
                    }
                }
            }
            KEY_RIPPLE_ON => {
                if self.due(ms, 15, 10, s, false) {
                    for i in 0..N {
                        let l = self.life[i];
                        set(leds, i, sc(sc(base(self.hue[i]), RAMP[l.min(64) as usize]), v));
                        self.life[i] = match l {
                            0 => 0,
                            1..=53 => l + 10,
                            54..=63 => l + 1,
                            _ => 64,
                        };
                    }
                    self.hit(1, 2, 0);
                    self.masks.propagate();
                    // Lit keys move one step towards the latest hue.
                    let target = self.h_acc;
                    for i in 0..N {
                        if self.life[i] == 64 && self.hue[i] != target {
                            self.hue[i] = wrap224(self.hue[i].wrapping_add(1));
                        }
                    }
                }
            }
            KEY_SINGLE => {
                if self.due(ms, 5, 10, s, true) {
                    self.decay(leds, 1, colorful, user, v);
                }
            }
            KEY_CELL => {
                if self.due(ms, 15, 10, s, false) {
                    self.hit(63, 1, 16);
                    self.decay(leds, 2, colorful, user, v);
                    self.masks = Masks::EMPTY;
                }
            }
            KEY_KNOCK => {
                if self.due(ms, 18, 10, s, false) {
                    let shrink = self.steps % 3 == 0;
                    for c in 0..COLS {
                        let held = col_keys(c).any(|i| self.held[i]);
                        let b = &mut self.masks.up_right[c];
                        if held {
                            *b = (*b << 1 | 1) & 0x3F;
                        } else if shrink {
                            *b >>= 1;
                        }
                    }
                    let m = self.masks.up_right;
                    for c in 0..COLS {
                        let shown = m[c] | if c > 0 { m[c - 1] >> 2 } else { 0 } | if c + 1 < COLS { m[c + 1] >> 2 } else { 0 };
                        let col = sc(if colorful { rb(8 * c as u16) } else { user }, v);
                        for r in 0..ROWS {
                            if let Some(i) = grid(c, r) {
                                // Bit k = row 5 − k: bars grow from the bottom.
                                let on = shown & (1 << (5 - r)) != 0;
                                set(leds, i, if on { col } else { (0, 0, 0) });
                            }
                        }
                    }
                }
            }
            KEY_ACROSS => {
                if self.due(ms, 20, 8, s, true) {
                    if self.steps % 3 == 0 {
                        // Heads advance one column; each row starts 4 columns later.
                        let m = &mut self.masks.up_right;
                        for c in (1..COLS).rev() {
                            m[c] = m[c - 1];
                        }
                        let t = (self.idx % COLS as u16) as u8;
                        m[0] = if t % 4 == 0 && t / 4 < ROWS as u8 { 1 << (t / 4) } else { 0 };
                        if t == 20 {
                            self.aux = self.aux.wrapping_add(96);
                        }
                        self.idx = self.idx.wrapping_add(1);
                    }
                    self.heads(self.masks.up_right, false);
                    self.trail_render(leds, 3, colorful, user, v);
                }
            }
            KEY_RAIN => {
                if self.due(ms, 24, 12, s, true) {
                    if self.steps % 3 == 0 {
                        for c in 0..COLS {
                            self.masks.down_right[c] = (self.masks.down_right[c] << 1) & 0x3F;
                        }
                        self.p = if self.p == 0 { 32 } else { self.p - 1 };
                        let col = RAIN_COLUMNS[self.p as usize] as usize;
                        if self.masks.down_right[col] == 0 {
                            self.col_hue[col] = self.col_hue[col].wrapping_add(32);
                        }
                        self.masks.down_right[col] |= 1;
                    }
                    self.heads(self.masks.down_right, true);
                    self.trail_render(leds, 3, colorful, user, v);
                }
            }
            KEY_STARRY => {
                if self.due(ms, 22, 8, s, true) {
                    self.trail_render(leds, 2, colorful, user, v);
                    if self.steps % 3 == 0 {
                        self.idx = (self.idx + 1) % 160;
                        let k = STAR_ORDER[self.idx as usize] as usize;
                        if k < N {
                            self.life[k] = 0;
                            self.hue[k] = self.aux;
                        }
                        self.aux = wrap224(self.aux.wrapping_add(16));
                    }
                }
            }
            KEY_FIREWORK => {
                if self.due(ms, 20, 15, s, true) {
                    self.trail_render(leds, 2, colorful, user, v);
                    if self.steps % 3 == 0 {
                        loop {
                            self.idx = (self.idx + 1) % 158;
                            let e = FIREWORK[self.idx as usize];
                            let k = (e & 0x7F) as usize;
                            if k >= N {
                                break; // pause
                            }
                            self.hue[k] = self.aux;
                            self.life[k] = 0;
                            if e & 0x80 == 0 {
                                break;
                            }
                        }
                        self.aux = wrap224(self.aux.wrapping_add(8));
                    }
                }
            }
            KEY_WAVE_BAR => {
                if self.due(ms, 20, 8, s, true) {
                    self.decay(leds, if colorful { 1 } else { 2 }, colorful, user, v);
                    if self.steps % 2 == 0 {
                        let m = &mut self.masks;
                        if m.any(8) == 0 {
                            m.down_right[8] |= 1;
                            m.down_left[8] |= 1;
                        } else if m.any(8) == 0x80 {
                            m.up_left[8] |= 0x20;
                            m.up_right[8] |= 0x20;
                        }
                        self.hit(63, 1, 24);
                        self.masks.propagate();
                    }
                }
            }
            _ => {}
        }
    }

    /// Lights the cells set in the masks with life `l` and a hue chosen by `how`
    /// (1: add `step`, 2: hit hue, 0: a different hue per key).
    fn hit(&mut self, l: u8, how: u8, step: u8) {
        self.h_acc = wrap224(self.h_acc.wrapping_add(16));
        for c in 0..COLS {
            let bits = self.masks.any(c);
            for r in 0..ROWS {
                if bits & (1 << r) == 0 {
                    continue;
                }
                let Some(i) = grid(c, r) else { continue };
                self.life[i] = l;
                self.hue[i] = match how {
                    1 => wrap224(self.hue[i].wrapping_add(step)),
                    2 => self.h_acc,
                    _ => {
                        self.h_acc = wrap224(self.h_acc.wrapping_add(33));
                        self.h_acc
                    }
                };
            }
        }
    }

    /// Draws each key by its life (fade ramp) and decrements it by `d`. Life 64 = stays lit.
    fn decay(&mut self, leds: &mut Leds, d: u8, colorful: bool, user: Rgb, v: u8) {
        for i in 0..N {
            let l = self.life[i];
            let c = if l == 0 {
                (0, 0, 0)
            } else {
                sc(sc(if colorful { rb(self.hue[i] as u16) } else { user }, RAMP[l.min(64) as usize]), v)
            };
            leds.set(i, c.0, c.1, c.2);
            if l != 0 && l != 64 {
                self.life[i] = if l < d { l - 1 } else { l - d };
            }
        }
    }

    /// Trails: `PULSE` advances `d` per step until it ends (0x5F).
    fn trail_render(&mut self, leds: &mut Leds, d: u8, colorful: bool, user: Rgb, v: u8) {
        for i in 0..N {
            let l = self.life[i];
            let c = sc(sc(if colorful { rb(self.hue[i] as u16) } else { user }, PULSE[l.min(95) as usize]), v);
            leds.set(i, c.0, c.1, c.2);
            self.life[i] = if l + d <= 0x5F { l + d } else { 0x5F };
        }
    }

    /// Head cells (trails / drops) restart their pulse with their column's hue.
    fn heads(&mut self, mask: [u8; COLS], rain: bool) {
        for c in 0..COLS {
            for r in 0..ROWS {
                if mask[c] & (1 << r) == 0 {
                    continue;
                }
                if let Some(i) = grid(c, r) {
                    self.life[i] = 0;
                    self.hue[i] = if rain { self.col_hue[c] } else { self.aux.wrapping_add(8 * c as u8) };
                }
            }
        }
    }

    // ---------------------------------------------------------------------------------- side bars

    fn side_due(&mut self, ms: u32, base: u32, k: u32, speed: u8, strict: bool) -> bool {
        let cnt = ms.wrapping_sub(self.side_last).min(60_000) * 255;
        let thr = threshold(base, k, speed);
        let ok = if strict { cnt > thr } else { cnt >= thr };
        if ok {
            self.side_last = ms;
        }
        ok
    }

    fn side_step(&mut self, s: SideLight, leds: &mut Leds, ms: u32) {
        if s.mode != self.side_mode {
            self.side_mode = s.mode;
            self.side_p = 0;
            self.side_phase = 0;
            self.side_last = ms.wrapping_sub(1000);
        }
        let user = hsv_to_rgb(s.hue, s.sat, 255);
        let all = |leds: &mut Leds, c: Rgb| {
            let c = sc(c, s.val);
            for j in 0..SIDE_LEDS * 2 {
                leds.set(SIDE_FIRST + j, c.0, c.1, c.2);
            }
        };
        match s.mode {
            SIDE_ACROSS => {
                if self.side_due(ms, 10, 10, s.speed, true) {
                    self.side_p = (self.side_p + 3) % (224 * 112);
                    for j in 0..SIDE_LEDS * 2 {
                        let q = (self.side_p + 224 * 112 - 16 * (j % SIDE_LEDS) as u16) % (224 * 112);
                        let c = sc(if s.rainbow { rb(q) } else { sc(user, WAVE[(q % 112) as usize]) }, s.val);
                        leds.set(SIDE_FIRST + j, c.0, c.1, c.2);
                    }
                }
            }
            SIDE_RAINBOW => {
                if self.side_due(ms, 10, 10, s.speed, true) {
                    self.side_p = (self.side_p + 1) % 224;
                    all(leds, rb(self.side_p));
                }
            }
            SIDE_STATIC => {
                if self.side_due(ms, 51, 0, s.speed, false) {
                    all(leds, if s.rainbow { pal8(self.side_ci) } else { user });
                }
            }
            SIDE_BREATHE => {
                if self.side_due(ms, 8, 10, s.speed, true) {
                    self.side_phase = (self.side_phase + 127) % 128;
                    if s.rainbow && self.side_phase == 0 {
                        self.side_ci = (self.side_ci + 1) & 7;
                    }
                    let c = if s.rainbow { pal8(self.side_ci) } else { user };
                    all(leds, sc(c, BREATH[self.side_phase as usize]));
                }
            }
            _ => all(leds, (0, 0, 0)),
        }
    }
}
