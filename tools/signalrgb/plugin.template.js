// SignalRGB device plugin for the NuPhy Air75 HE running open-air75he.
// https://github.com/androettop/open-air75he · GPL-3.0-or-later. Not affiliated with NuPhy or SignalRGB.
//
// It uses the QMK OpenRGB protocol the firmware already speaks on its vendor HID interface (usage page
// 0xFF60, 64-byte reports): it switches the keyboard to Direct mode with the LIGHTING command of the
// configuration protocol, streams colours with DIRECT_SET_LEDS and, on exit, gives the LEDs back to
// the keyboard's own effects or shows a fixed colour. Direct mode is never saved in the keyboard's
// modes (firmware 1.11+ keeps it outside them; with older firmware the plugin puts the effect back).
// Setup: docs/SIGNALRGB.md.

/* global device, shutdownMode, shutdownColor, LightingMode, forcedColor */

export function Name() { return "NuPhy Air75 HE (open-air75he)"; }
export function VendorId() { return 0x19F5; }
export function ProductId() { return 0x6120; }
export function Publisher() { return "open-air75he"; }
export function Documentation() { return "https://github.com/androettop/open-air75he/blob/main/docs/SIGNALRGB.md"; }
export function Type() { return "hid"; }
export function DeviceType() { return "keyboard"; }
export function Size() { return /*@SIZE@*/; }
export function DefaultPosition() { return [10, 100]; }
export function DefaultScale() { return 8.0; }
export function ConflictingProcesses() { return ["OpenRGB.exe"]; }

export function ControllableParameters() {
	return [
		{ property: "shutdownMode", group: "lighting", label: "Shutdown Mode", description: "On exit: put back the keyboard's own effect, or show the shutdown colour", type: "combobox", values: ["Keyboard effect", "Shutdown colour"], default: "Keyboard effect" },
		{ property: "shutdownColor", group: "lighting", label: "Shutdown Color", min: "0", max: "360", type: "color", default: "#000000" },
		{ property: "LightingMode", group: "lighting", label: "Lighting Mode", type: "combobox", values: ["Canvas", "Forced"], default: "Canvas" },
		{ property: "forcedColor", group: "lighting", label: "Forced Color", min: "0", max: "360", type: "color", default: "#009bde" },
	];
}

const vLedNames = [
	/*@NAMES@*/
];

const vLedPositions = [
	/*@POSITIONS@*/
];

export function LedNames() { return vLedNames; }
export function LedPositions() { return vLedPositions; }

// Interface 1 is the vendor (OpenRGB / configuration) interface.
export function Validate(endpoint) {
	return endpoint.interface === 1 && endpoint.usage_page === 0xFF60;
}

const REPORT = 64;
// QMK OpenRGB protocol.
const GET_PROTOCOL_VERSION = 0x01;
const GET_QMK_VERSION = 0x02;
const DIRECT_SET_LEDS = 0x09;
// open-air75he configuration protocol (docs/CONFIG_PROTOCOL.md).
const LIGHTING = 0x52;
const KEY_DIRECT = 0xFF;
const LEDS_PER_PACKET = 15;
/** Every this many frames all LEDs are sent again, not only the ones that changed. */
const FULL_REFRESH_FRAMES = 50;
/** Every this many frames (~0.3 s) the plugin checks that the keyboard is still in Direct mode. */
const MODE_CHECK_FRAMES = 10;

let ready = false;
/**
 * Firmware 1.11+: Direct mode lives outside the keyboard's modes (LIGHTING answers it in byte 13), so
 * the plugin never has to put anything back; it only hands the LEDs back on exit.
 */
let hostAware = false;
/**
 * Older firmware stores Direct as the mode's effect: the lighting fields from before SignalRGB took
 * over (key mode, h, s, v, speed, dir, side mode, side h, side s, side speed, side multicolour,
 * side v), put back on exit. Never saved to flash by the plugin.
 */
let savedLighting = null;
let lastSent = [];
let frame = 0;

export function Initialize() {
	ready = false;
	lastSent = [];
	frame = 0;

	const version = query([GET_QMK_VERSION]);
	const name = version ? cString(version, 1) : "";
	if (!name.startsWith("open-air75he")) {
		device.log(`Not open-air75he firmware (${name || "no answer"}); install it from the web configurator.`);
		return;
	}
	const protocol = query([GET_PROTOCOL_VERSION]);
	device.log(`${name}, OpenRGB protocol 0x${protocol ? protocol[1].toString(16) : "?"}`);

	const lighting = query([LIGHTING, 0]);
	if (!lighting) {
		device.log("The keyboard did not answer the LIGHTING request.");
		return;
	}
	const fields = lighting.slice(1, 13);
	// Older firmware, restarted without a clean exit: still in Direct mode. Keep the effect saved
	// earlier in this session, or fall back to Static.
	if (fields[0] !== KEY_DIRECT) {
		savedLighting = fields;
	} else if (!savedLighting) {
		savedLighting = [0, ...fields.slice(1)];
	}
	const direct = setLighting([KEY_DIRECT, ...savedLighting.slice(1)]);
	if (!direct || !isDirect(direct)) {
		device.log("The keyboard refused Direct mode.");
		// Never leave the keyboard frozen: hand the LEDs back.
		setLighting(savedLighting);
		return;
	}
	hostAware = direct[13] === 1;
	ready = true;
}

export function Render() {
	if (!ready) {
		return;
	}
	if (frame % MODE_CHECK_FRAMES === 0) {
		keepDirect();
	}
	sendColors(LightingMode === "Forced" ? hexToRgb(forcedColor) : null, frame % FULL_REFRESH_FRAMES === 0);
	frame++;
}

export function Shutdown(SystemSuspended) {
	if (!ready) {
		return;
	}
	if (SystemSuspended) {
		sendColors([0, 0, 0], true);
	} else if (shutdownMode === "Shutdown colour") {
		sendColors(hexToRgb(shutdownColor), true);
	} else if (hostAware) {
		// Setting the current mode's own lighting hands the LEDs back without changing it.
		const lighting = query([LIGHTING, 0]);
		if (lighting) {
			setLighting(lighting.slice(1, 13));
		}
	} else {
		setLighting(savedLighting);
	}
	ready = false;
}

/** Whether a LIGHTING answer says the host drives the LEDs (byte 13 on 1.11+, mode 0xFF before). */
function isDirect(lighting) {
	return lighting[13] === 1 || lighting[1] === KEY_DIRECT;
}

/**
 * Something else (the configurator, another program on the same interface or, on older firmware, a
 * lighting key or the mode switch) can take the keyboard out of Direct mode, and then its own effect
 * and SignalRGB fight over the LEDs. Takes it back.
 */
function keepDirect() {
	const lighting = query([LIGHTING, 0]);
	if (!lighting || isDirect(lighting)) {
		return;
	}
	device.log(`The keyboard left Direct mode (key effect ${lighting[1]}); taking it back.`);
	if (!hostAware) {
		savedLighting = lighting.slice(1, 13);
	}
	setLighting([KEY_DIRECT, ...lighting.slice(2, 13)]);
	lastSent = [];
}

/** Sends the LEDs whose colour changed (all of them when `full`), 15 per DIRECT_SET_LEDS packet. */
function sendColors(override, full) {
	let packet = [];
	for (let i = 0; i < vLedPositions.length; i++) {
		const [r, g, b] = override || device.color(vLedPositions[i][0], vLedPositions[i][1]);
		const prev = lastSent[i];
		if (!full && prev && prev[0] === r && prev[1] === g && prev[2] === b) {
			continue;
		}
		lastSent[i] = [r, g, b];
		packet.push(i, r, g, b);
		if (packet.length === LEDS_PER_PACKET * 4) {
			writeLeds(packet);
			packet = [];
		}
	}
	if (packet.length) {
		writeLeds(packet);
	}
}

function writeLeds(data) {
	write([DIRECT_SET_LEDS, data.length / 4, ...data]);
}

/** Sets the lighting fields in RAM (the keyboard saves them only on SAVE); returns the answer. */
function setLighting(fields) {
	return query([LIGHTING, 1, ...fields]);
}

/** Writes one report: report ID 0 and 64 bytes. */
function write(payload) {
	const packet = [0x00, ...payload];
	while (packet.length < REPORT + 1) {
		packet.push(0);
	}
	device.write(packet, REPORT + 1);
}

/** Sends a command and returns the 64-byte answer (index 0 = command), or null. */
function query(payload) {
	write(payload);
	for (let attempt = 0; attempt < 5; attempt++) {
		const r = device.read([0x00], REPORT + 1, 100);
		if (!r || r.length < REPORT) {
			continue;
		}
		// With or without the report ID in front.
		const answer = r.length > REPORT && r[0] === 0 ? r.slice(1) : r;
		if (answer[0] === payload[0]) {
			return answer;
		}
	}
	return null;
}

function cString(bytes, start) {
	let s = "";
	for (let i = start; i < bytes.length && bytes[i] !== 0; i++) {
		s += String.fromCharCode(bytes[i]);
	}
	return s;
}

function hexToRgb(hex) {
	const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
	return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}
