#!/usr/bin/env node
// Checks the SignalRGB plugin against a simulated keyboard (the parts of firmware/src/openrgb.rs and
// confproto.rs it uses) and that the generated plugin matches its template and the LED layout.
// Usage: node tools/signalrgb/check.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const pluginPath = join(here, "NuPhy_Air75_HE_open-air75he.js");
const source = readFileSync(pluginPath, "utf8");

// 1. Up to date with the template and firmware/src/led_layout.rs.
const tmp = mkdtempSync(join(tmpdir(), "signalrgb-"));
try {
	const fresh = join(tmp, "plugin.js");
	execFileSync("python3", [join(root, "tools/codegen/gen_signalrgb.py"), join(root, "firmware/src/led_layout.rs"), fresh]);
	assert.equal(source, readFileSync(fresh, "utf8"), "plugin is stale: run python3 tools/codegen/gen_signalrgb.py");
} finally {
	rmSync(tmp, { recursive: true, force: true });
}

// 2. Behaviour against a simulated keyboard.
// `hostAware`: firmware 1.11+, where Direct mode is a flag outside the modes (LIGHTING byte 13);
// before, Direct was stored as the mode's key effect.
function keyboard({ firmware = "open-air75he 1.10.0", withReportId = true, hostAware = false } = {}) {
	const kb = {
		leds: Array.from({ length: 96 }, () => [0, 0, 0]),
		modes: [
			[5, 10, 255, 200, 128, 1, 2, 30, 255, 100, 0, 180],
			[0, 20, 128, 255, 60, 0, 4, 0, 0, 128, 0, 255],
			[6, 0, 255, 255, 160, 2, 0, 0, 255, 128, 1, 255],
		],
		mode: 0,
		host: false,
		get lighting() { return this.modes[this.mode]; },
		set lighting(v) { this.modes[this.mode] = v; },
		inbox: [],
		writes: 0,
		lightingSets: 0,
	};
	kb.device = {
		log() {},
		color: (x, y) => [x * 10, y * 40, (x + y) % 256],
		write(packet, length) {
			assert.equal(length, 65);
			assert.equal(packet.length, 65);
			assert.equal(packet[0], 0, "report ID");
			kb.writes++;
			const req = packet.slice(1);
			const out = new Array(64).fill(0);
			out[0] = req[0];
			switch (req[0]) {
				case 0x01: out[1] = 0x0d; break;
				case 0x02: [...firmware].forEach((c, i) => { out[1 + i] = c.charCodeAt(0); }); break;
				case 0x09: {
					assert.ok(req[1] >= 1 && req[1] <= 15, "1..15 LEDs per packet");
					for (let k = 0; k < req[1]; k++) {
						const o = 2 + k * 4;
						assert.ok(req[o] < 96, "LED index");
						kb.leds[req[o]] = [req[o + 1], req[o + 2], req[o + 3]];
					}
					return; // no answer
				}
				case 0x52:
					if (req[1] === 1) {
						kb.lightingSets++;
						if (hostAware && req[2] === 0xff) {
							kb.host = true;
						} else {
							kb.lighting = req.slice(2, 14);
							kb.host = false;
						}
					}
					kb.lighting.forEach((v, i) => { out[1 + i] = v; });
					if (hostAware) out[13] = kb.host ? 1 : 0;
					break;
				default: out[1] = 25;
			}
			kb.inbox.push(withReportId ? [0, ...out] : out);
		},
		read() {
			return kb.inbox.shift() || [];
		},
	};
	return kb;
}

async function loadPlugin(kb, params = {}) {
	Object.assign(globalThis, {
		device: kb.device,
		shutdownMode: "Keyboard effect",
		shutdownColor: "#102030",
		LightingMode: "Canvas",
		forcedColor: "#009bde",
		...params,
	});
	// A fresh module instance each time (the query string changes the URL).
	return import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}%2F%2F${Math.random()}`);
}

const plugin0 = await loadPlugin(keyboard());
const names = plugin0.LedNames();
const positions = plugin0.LedPositions();
const [w, h] = plugin0.Size();
assert.equal(names.length, 96);
assert.equal(positions.length, 96);
assert.equal(new Set(positions.map(String)).size, 96, "one grid cell per LED");
for (const [x, y] of positions) {
	assert.ok(Number.isInteger(x) && x >= 0 && x < w && Number.isInteger(y) && y >= 0 && y < h);
}
assert.equal(names[0], "Esc");
assert.equal(names[84], "Left bar 1");
assert.equal(names[95], "Right bar 6");
assert.equal(plugin0.VendorId(), 0x19f5);
assert.equal(plugin0.ProductId(), 0x6120);
assert.ok(plugin0.Validate({ interface: 1, usage_page: 0xff60, usage: 0x61 }));
assert.ok(!plugin0.Validate({ interface: 0, usage_page: 0x0001, usage: 0x06 }));

for (const withReportId of [true, false]) {
	// Firmware 1.10: streams the canvas in Direct mode, then puts back the previous lighting.
	const kb = keyboard({ withReportId });
	const before = [...kb.lighting];
	const p = await loadPlugin(kb);
	p.Initialize();
	assert.equal(kb.lighting[0], 0xff, "Direct mode");
	assert.deepEqual(kb.lighting.slice(1), before.slice(1), "other fields kept");
	p.Render();
	positions.forEach(([x, y], i) => assert.deepEqual(kb.leds[i], kb.device.color(x, y), `LED ${i}`));
	const writes = kb.writes;
	p.Render(); // nothing changed: no packets
	assert.equal(kb.writes, writes);
	p.Shutdown(false);
	assert.deepEqual(kb.lighting, before, "lighting restored");
}

{
	// Something takes the keyboard out of Direct mode: the plugin takes it back, resends every LED
	// and puts back the new effect on exit.
	const kb = keyboard();
	const p = await loadPlugin(kb);
	p.Initialize();
	for (let i = 0; i < 10; i++) p.Render();
	kb.lighting = [3, 1, 2, 3, 4, 0, 1, 5, 6, 7, 1, 8];
	kb.leds.forEach((c) => c.fill(0));
	p.Render();
	assert.equal(kb.lighting[0], 0xff, "back in Direct mode");
	positions.forEach(([x, y], i) => assert.deepEqual(kb.leds[i], kb.device.color(x, y), `LED ${i}`));
	p.Shutdown(false);
	assert.deepEqual(kb.lighting, [3, 1, 2, 3, 4, 0, 1, 5, 6, 7, 1, 8]);
}

{
	// Shutdown colour, and black on suspend.
	const kb = keyboard();
	const p = await loadPlugin(kb, { shutdownMode: "Shutdown colour" });
	p.Initialize();
	p.Render();
	p.Shutdown(false);
	assert.ok(kb.leds.every((c) => c.join() === "16,32,48"));
	assert.equal(kb.lighting[0], 0xff, "stays in Direct with the colour");
	p.Initialize();
	p.Shutdown(true);
	assert.ok(kb.leds.every((c) => c.join() === "0,0,0"));
}

{
	// Forced colour.
	const kb = keyboard();
	const p = await loadPlugin(kb, { LightingMode: "Forced" });
	p.Initialize();
	p.Render();
	assert.ok(kb.leds.every((c) => c.join() === "0,155,222"));
}

{
	// Restarted while still in Direct mode: falls back to Static, keeping the colours.
	const kb = keyboard();
	kb.lighting[0] = 0xff;
	const p = await loadPlugin(kb);
	p.Initialize();
	p.Shutdown(false);
	assert.equal(kb.lighting[0], 0);
}

{
	// Other firmware: does nothing.
	const kb = keyboard({ firmware: "NuPhy" });
	const p = await loadPlugin(kb);
	p.Initialize();
	p.Render();
	p.Shutdown(false);
	assert.equal(kb.lightingSets, 0);
	assert.equal(kb.writes, 1);
}

// Firmware 1.11+: the modes' lighting is never touched.
for (const withReportId of [true, false]) {
	const kb = keyboard({ hostAware: true, withReportId });
	const stored = structuredClone(kb.modes);
	const p = await loadPlugin(kb);
	p.Initialize();
	assert.ok(kb.host, "host drives the LEDs");
	assert.deepEqual(kb.modes, stored);
	p.Render();
	positions.forEach(([x, y], i) => assert.deepEqual(kb.leds[i], kb.device.color(x, y), `LED ${i}`));
	// Switching modes keeps Direct: the plugin has nothing to take back.
	kb.mode = 2;
	const sets = kb.lightingSets;
	for (let i = 0; i < 30; i++) p.Render();
	assert.equal(kb.lightingSets, sets);
	p.Shutdown(false);
	assert.ok(!kb.host, "LEDs back to the keyboard");
	assert.deepEqual(kb.modes, stored, "every mode as it was");
}

{
	// 1.11+: the configurator sets an effect mid-session; the plugin takes the LEDs back and the
	// new effect stays stored.
	const kb = keyboard({ hostAware: true });
	const p = await loadPlugin(kb);
	p.Initialize();
	for (let i = 0; i < 10; i++) p.Render();
	kb.lighting = [3, 1, 2, 3, 4, 0, 1, 5, 6, 7, 1, 8];
	kb.host = false;
	p.Render();
	assert.ok(kb.host);
	assert.deepEqual(kb.lighting, [3, 1, 2, 3, 4, 0, 1, 5, 6, 7, 1, 8]);
	p.Shutdown(false);
	assert.ok(!kb.host);
	assert.deepEqual(kb.lighting, [3, 1, 2, 3, 4, 0, 1, 5, 6, 7, 1, 8]);
}

{
	// 1.11+: restarted while the host still drives the LEDs.
	const kb = keyboard({ hostAware: true });
	kb.host = true;
	const stored = structuredClone(kb.modes);
	const p = await loadPlugin(kb);
	p.Initialize();
	p.Shutdown(false);
	assert.ok(!kb.host);
	assert.deepEqual(kb.modes, stored);
}

{
	// Direct mode not confirmed (unexpected answer): the LEDs go back to the keyboard.
	const kb = keyboard({ hostAware: true });
	const write = kb.device.write;
	kb.device.write = (packet, length) => {
		write(packet, length);
		if (packet[1] === 0x52 && packet[2] === 1 && packet[3] === 0xff) kb.inbox.pop();
	};
	const p = await loadPlugin(kb);
	p.Initialize();
	assert.ok(!kb.host, "not left frozen");
	p.Render();
	assert.ok(kb.leds.every((c) => c.join() === "0,0,0"), "nothing streamed");
}

console.log("SignalRGB plugin OK");
