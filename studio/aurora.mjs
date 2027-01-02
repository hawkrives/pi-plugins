// Draws `aurora-*.png`: Pi's three colours rising from the foot of a screen, dithered on its pixel grid, as a strip of
// frames the style sheet steps through. Run again after a change: `node aurora.mjs`.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const WIDTH = 512;
const HEIGHT = 56;
const FRAMES = 24;
const BAYER = [
	[0, 32, 8, 40, 2, 34, 10, 42],
	[48, 16, 56, 24, 50, 18, 58, 26],
	[12, 44, 4, 36, 14, 46, 6, 38],
	[60, 28, 52, 20, 62, 30, 54, 22],
	[3, 35, 11, 43, 1, 33, 9, 41],
	[51, 19, 59, 27, 49, 17, 57, 25],
	[15, 47, 7, 39, 13, 45, 5, 37],
	[63, 31, 55, 23, 61, 29, 53, 21],
];
const THEMES = {
	light: ["#f0705c", "#f2b33d", "#3a7bf0", "#8a6bf0"],
	dark: ["#ff7a64", "#ffc04a", "#5a8fff", "#9a7dff"],
};

const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** Which colours a frame has, 0 none, else 1 to 4: everything in it comes round after the last frame. */
function frame(at) {
	const turn = (at / FRAMES) * Math.PI * 2;
	const cells = new Uint8Array(WIDTH * HEIGHT);
	for (let y = 0; y < HEIGHT; y++)
		for (let x = 0; x < WIDTH; x++) {
			const across = (x / WIDTH) * Math.PI * 2;
			// Hills along the foot, each turning at its own pace.
			const hill =
				0.46 +
				0.2 * Math.sin(across + turn) +
				0.16 * Math.sin(across * 2 - turn + 1.7) +
				0.1 * Math.sin(across * 5 + turn + 0.4) +
				0.05 * Math.sin(across * 9 - turn * 2);
			const up = 1 - y / HEIGHT;
			const thick = Math.max(0, 1 - up / (0.22 + 0.78 * hill)) ** 1.7 * 0.86;
			if (thick <= (BAYER[y % 8][x % 8] + 0.5) / 64) continue;
			// The colour goes along the foot and with the height; between two, some pixels have the one, some the other.
			const hue = 1.5 + 1.62 * Math.sin(across + 0.55 * Math.sin(turn + across) - 0.6 + up * 0.9);
			const low = Math.floor(hue);
			const mixed = hue - low > scatter(x, y) ? low + 1 : low;
			cells[y * WIDTH + x] = 1 + Math.min(3, Math.max(0, mixed));
		}
	return cells;
}

/** An even spread of 0 to 1 with no grid of its own to see (interleaved gradient noise). */
function scatter(x, y) {
	const value = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1);
	return value - Math.floor(value);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const crc = (data) => {
	let c = 0xffffffff;
	for (const byte of data) c = CRC[(c ^ byte) & 255] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
	const body = Buffer.concat([Buffer.from(type), data]);
	const size = Buffer.alloc(4);
	size.writeUInt32BE(data.length);
	const sum = Buffer.alloc(4);
	sum.writeUInt32BE(crc(body));
	return Buffer.concat([size, body, sum]);
};

/** A PNG of four bits a pixel over a palette, colour 0 clear. */
function png(cells, height, palette) {
	const head = Buffer.alloc(13);
	head.writeUInt32BE(WIDTH, 0);
	head.writeUInt32BE(height, 4);
	head.set([4, 3, 0, 0, 0], 8);
	const line = WIDTH / 2 + 1;
	const raw = Buffer.alloc(line * height);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < WIDTH; x += 2)
			raw[y * line + 1 + x / 2] = (cells[y * WIDTH + x] << 4) | cells[y * WIDTH + x + 1];
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", head),
		chunk("PLTE", Buffer.from([[0, 0, 0], ...palette.map(rgb)].flat())),
		chunk("tRNS", Buffer.from([0])),
		chunk("IDAT", deflateSync(raw, { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

const strip = new Uint8Array(WIDTH * HEIGHT * FRAMES);
for (let at = 0; at < FRAMES; at++) strip.set(frame(at), at * WIDTH * HEIGHT);
for (const [theme, palette] of Object.entries(THEMES))
	writeFileSync(new URL(`aurora-${theme}.png`, import.meta.url), png(strip, HEIGHT * FRAMES, palette));
