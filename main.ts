// Wordless Standoff: Robot Vacuum vs. One Stubborn Sock
// Pure-stdlib rasteriser: predicate shapes at 2x, box downsample, hand-rolled PNG.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const S = 1024, SS = 2, W = S * SS, H = S * SS;
const buf = new Uint8ClampedArray(W * H * 3);
type RGB = [number, number, number];
const C = {
  wall: [247, 214, 160], wall2: [240, 193, 130], floor: [176, 116, 72], floor2: [155, 98, 58],
  sun: [255, 205, 66], sunCore: [255, 231, 140], ink: [43, 32, 28],
  rug: [178, 62, 52], rug2: [140, 44, 42], rugTrim: [245, 222, 170],
  sofa: [92, 128, 116], sofaD: [70, 102, 92], lamp: [250, 226, 170], wood: [110, 72, 44],
  leaf: [74, 140, 82], leafD: [52, 108, 62], pot: [184, 96, 58],
  vac: [232, 236, 240], vacD: [168, 178, 188], vacDD: [96, 108, 120], accent: [38, 150, 170],
  hat: [150, 98, 52], hatD: [112, 70, 36], band: [120, 44, 40],
  sock: [250, 246, 236], sockSh: [228, 218, 198], red: [206, 48, 52], redD: [164, 34, 42],
  grey: [150, 146, 140], greyD: [104, 100, 96], dust: [236, 214, 180],
  sweat: [86, 178, 232], white: [255, 255, 255], shadow: [120, 78, 50],
} as Record<string, RGB>;

let seed = 3859;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

function paint(x0: number, y0: number, x1: number, y1: number,
  test: (x: number, y: number) => boolean, col: RGB) {
  const ax = Math.max(0, Math.floor(x0 * SS)), bx = Math.min(W - 1, Math.ceil(x1 * SS));
  const ay = Math.max(0, Math.floor(y0 * SS)), by = Math.min(H - 1, Math.ceil(y1 * SS));
  for (let py = ay; py <= by; py++) for (let px = ax; px <= bx; px++) {
    if (!test(px / SS, py / SS)) continue;
    const i = (py * W + px) * 3;
    buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2];
  }
}
const rect = (x: number, y: number, w: number, h: number, c: RGB) =>
  paint(x, y, x + w, y + h, (px, py) => px >= x && px < x + w && py >= y && py < y + h, c);
function ell(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot), m = Math.max(rx, ry) + 2;
  paint(cx - m, cy - m, cx + m, cy + m, (x, y) => {
    const dx = x - cx, dy = y - cy, u = dx * cs + dy * sn, v = -dx * sn + dy * cs;
    return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
  }, c);
}
const circ = (cx: number, cy: number, r: number, c: RGB) => ell(cx, cy, r, r, c);
function ring(cx: number, cy: number, rx: number, ry: number, wdt: number, c: RGB, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot), m = Math.max(rx, ry) + wdt + 2;
  paint(cx - m, cy - m, cx + m, cy + m, (x, y) => {
    const dx = x - cx, dy = y - cy, u = dx * cs + dy * sn, v = -dx * sn + dy * cs;
    const d = Math.sqrt((u / rx) ** 2 + (v / ry) ** 2);
    return Math.abs(d - 1) * Math.min(rx, ry) <= wdt / 2;
  }, c);
}
function segDist(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1,
    ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(x - (ax + vx * t), y - (ay + vy * t));
}
function line(ax: number, ay: number, bx: number, by: number, wdt: number, c: RGB) {
  const m = wdt / 2 + 2;
  paint(Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m, Math.max(ay, by) + m,
    (x, y) => segDist(x, y, ax, ay, bx, by) <= wdt / 2, c);
}
function poly(pts: [number, number][], c: RGB) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  paint(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }, c);
}
function arc(cx: number, cy: number, r: number, a0: number, a1: number, wdt: number, c: RGB) {
  const m = r + wdt;
  paint(cx - m, cy - m, cx + m, cy + m, (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    if (Math.abs(d - r) > wdt / 2) return false;
    let a = Math.atan2(y - cy, x - cx);
    while (a < a0) a += Math.PI * 2;
    return a <= a1;
  }, c);
}

// ---------- room ----------
rect(0, 0, S, 600, C.wall);
for (let i = 0; i < 8; i++) rect(0, i * 76, S, 38, C.wall2);
rect(0, 600, S, S - 600, C.floor);
for (let i = 0; i < 6; i++) line(0, 640 + i * 68, S, 640 + i * 68, 5, C.floor2);
for (let i = -3; i < 9; i++) line(i * 180, 600, i * 180 - 90, S, 5, C.floor2);
line(0, 600, S, 600, 10, C.ink);

// big high-noon sun through a round window, top centre
circ(512, 168, 138, C.ink); circ(512, 168, 128, [255, 240, 200]);
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  line(512 + Math.cos(a) * 88, 168 + Math.sin(a) * 88,
       512 + Math.cos(a) * 118, 168 + Math.sin(a) * 118, 13, C.sun);
}
circ(512, 168, 80, C.sun); circ(512, 168, 58, C.sunCore);
circ(488, 158, 7, C.ink); circ(536, 158, 7, C.ink);
arc(512, 176, 30, 0.25, Math.PI - 0.25, 8, C.ink);

// sofa, back-left
rect(36, 452, 300, 128, C.ink); rect(46, 462, 280, 108, C.sofa);
rect(36, 408, 300, 74, C.ink); rect(46, 418, 280, 58, C.sofaD);
line(186, 462, 186, 570, 8, C.sofaD);
rect(60, 486, 96, 62, C.rug); rect(216, 486, 96, 62, C.sun);
// lamp, back-right
line(952, 470, 952, 612, 12, C.ink);
poly([[898, 470], [1006, 470], [976, 384], [928, 384]], C.ink);
poly([[908, 460], [996, 460], [970, 394], [934, 394]], C.lamp);
ell(952, 616, 52, 12, C.ink);
// houseplant cactus, far left
poly([[52, 612], [128, 612], [116, 676], [64, 676]], C.ink);
poly([[62, 620], [118, 620], [108, 666], [72, 666]], C.pot);
line(90, 616, 90, 512, 34, C.ink); line(90, 616, 90, 512, 24, C.leaf);
line(90, 556, 52, 556, 22, C.ink); line(52, 556, 52, 516, 22, C.ink);
line(90, 556, 52, 556, 14, C.leaf); line(52, 556, 52, 516, 14, C.leafD);
circ(90, 504, 12, C.red);

// ---------- rug street ----------
const rug: [number, number][] = [[120, 660], [904, 660], [990, 960], [34, 960]];
poly(rug, C.ink);
poly([[136, 674], [888, 674], [966, 946], [58, 946]], C.rug);
poly([[196, 706], [828, 706], [884, 912], [140, 912]], C.rug2);
poly([[250, 736], [774, 736], [812, 882], [212, 882]], C.rug);
for (let i = 0; i < 26; i++) {
  const x = 52 + i * 36;
  line(x, 954, x - 6, 992, 7, C.rugTrim);
  line(x + 14, 954, x + 10, 988, 7, C.rugTrim);
}
for (let i = 0; i < 7; i++) ell(512, 712 + i * 34, 11, 6, C.rugTrim);

// long shadows toward viewer
ell(318, 852, 236, 44, C.shadow);
ell(772, 872, 190, 40, C.shadow);
ell(512, 852, 76, 18, C.shadow);

// ---------- robot vacuum (left gunslinger) ----------
const VX = 318, VY = 668;
ell(VX, VY + 46, 222, 104, C.ink);
ell(VX, VY + 38, 212, 96, C.vacD);
ell(VX, VY + 6, 212, 96, C.ink);
ell(VX, VY, 202, 88, C.vac);
ell(VX - 40, VY - 22, 130, 48, C.white);
ring(VX, VY, 176, 72, 10, C.accent);
arc(VX, VY + 34, 196, 0.15, Math.PI - 0.15, 30, C.vacDD);
arc(VX, VY + 34, 196, 0.15, Math.PI - 0.15, 8, C.ink);
circ(VX - 118, VY - 62, 40, C.ink); circ(VX - 118, VY - 62, 32, C.vacDD);
circ(VX - 118, VY - 62, 15, C.accent); circ(VX - 124, VY - 68, 6, C.white);
for (const ex of [VX - 58, VX + 66]) {
  ell(ex, VY + 30, 42, 26, C.ink);
  ell(ex, VY + 30, 35, 20, C.white);
  circ(ex + 16, VY + 32, 13, C.ink);
  circ(ex + 20, VY + 27, 4, C.white);
  ell(ex, VY + 12, 38, 13, C.vac);
  line(ex - 40, VY + 16, ex + 40, VY + 22, 9, C.ink);
}
line(VX - 104, VY - 6, VX - 22, VY + 12, 15, C.ink);
line(VX + 112, VY - 8, VX + 30, VY + 12, 15, C.ink);
line(VX - 34, VY + 78, VX + 44, VY + 74, 10, C.ink);
line(VX + 44, VY + 74, VX + 58, VY + 64, 10, C.ink);
// cowboy hat tilted low
ell(VX + 6, VY - 74, 196, 44, C.ink, -0.06);
ell(VX + 6, VY - 80, 188, 40, C.hat, -0.06);
poly([[VX - 96, VY - 84], [VX - 78, VY - 176], [VX + 84, VY - 186], [VX + 104, VY - 84]], C.ink);
poly([[VX - 84, VY - 88], [VX - 68, VY - 164], [VX + 74, VY - 174], [VX + 92, VY - 88]], C.hat);
poly([[VX - 88, VY - 112], [VX + 96, VY - 116], [VX + 92, VY - 88], [VX - 84, VY - 88]], C.band);
ell(VX + 2, VY - 172, 62, 16, C.hatD);
circ(VX + 4, VY - 104, 13, C.sun); circ(VX + 4, VY - 104, 6, C.ink);
// holster + side-brush hand hovering
poly([[VX + 196, VY + 66], [VX + 246, VY + 78], [VX + 236, VY + 152], [VX + 196, VY + 138]], C.ink);
poly([[VX + 204, VY + 76], [VX + 236, VY + 84], [VX + 228, VY + 140], [VX + 204, VY + 130]], C.hatD);
rect(VX + 206, VY + 58, 30, 22, C.vacDD);
const hubX = VX + 228, hubY = VY + 40;
for (let i = 0; i < 9; i++) {
  const a = -0.55 + i * 0.36;
  line(hubX, hubY, hubX + Math.cos(a) * 72, hubY + Math.sin(a) * 72 + 16, 11, C.ink);
  line(hubX, hubY, hubX + Math.cos(a) * 72, hubY + Math.sin(a) * 72 + 16, 6, C.sun);
}
circ(hubX, hubY, 17, C.ink); circ(hubX, hubY, 10, C.red);
// side vents + power light so it reads as a robot vacuum, not a cake
for (let i = 0; i < 4; i++) line(VX - 168 + i * 22, VY + 92, VX - 156 + i * 22, VY + 116, 8, C.vacDD);
circ(VX - 150, VY - 34, 11, C.ink); circ(VX - 150, VY - 34, 7, C.red);
for (let i = 0; i < 5; i++) {
  const a = 2.4 + i * 0.3;
  line(VX - 196, VY + 96, VX - 196 + Math.cos(a) * 44, VY + 96 + Math.abs(Math.sin(a)) * 30, 8, C.ink);
}
for (const [sx, sy, r] of [[VX - 168, VY - 205, 17], [VX - 128, VY - 238, 13], [VX + 214, VY - 150, 14]] as const) {
  poly([[sx, sy - r * 1.7], [sx - r, sy + r * 0.6], [sx + r, sy + r * 0.6]], C.ink);
  circ(sx, sy + r * 0.5, r, C.ink);
  poly([[sx, sy - r * 1.4], [sx - r * 0.7, sy + r * 0.5], [sx + r * 0.7, sy + r * 0.5]], C.sweat);
  circ(sx, sy + r * 0.5, r * 0.72, C.sweat);
  circ(sx - r * 0.3, sy + r * 0.3, r * 0.22, C.white);
}

// ---------- stubborn sock (right gunslinger) ----------
const sockIn = (x: number, y: number, pad: number) =>
  segDist(x, y, 792, 330, 792, 706) <= 82 + pad ||
  segDist(x, y, 792, 712, 648, 748) <= 70 + pad ||
  Math.hypot(x - 842, y - 700) <= 58 + pad;
paint(540, 220, 950, 850, (x, y) => sockIn(x, y, 11), C.ink);
paint(540, 220, 950, 850, (x, y) => sockIn(x, y, 0), C.sock);
paint(792, 240, 950, 850, (x, y) => sockIn(x, y, 0) && x > 838, C.sockSh);
for (const [y0, y1] of [[252, 292], [308, 336], [560, 592], [612, 640]] as const)
  paint(680, y0, 900, y1, (x, y) => sockIn(x, y, 0) && y >= y0 && y < y1, C.red);
paint(540, 660, 700, 850, (x, y) => sockIn(x, y, 0) && x < 656, C.red);
paint(800, 640, 950, 790, (x, y) => sockIn(x, y, 0) && Math.hypot(x - 856, y - 706) <= 52, C.redD);
for (let i = 0; i < 7; i++) line(736 + i * 19, 258, 736 + i * 19, 330, 6, C.redD);
ell(756, 420, 44, 34, C.ink); ell(756, 420, 37, 28, C.white);
circ(738, 426, 15, C.ink); circ(733, 420, 5, C.white);
rect(714, 384, 86, 30, C.sock);
line(714, 414, 800, 408, 10, C.ink);
line(716, 376, 798, 368, 13, C.ink);
arc(748, 486, 34, Math.PI * 1.08, Math.PI * 1.72, 9, C.ink);
line(716, 478, 656, 452, 8, C.wood);
for (let i = 0; i < 6; i++) circ(648 + (rnd() - 0.5) * 26, 448 + (rnd() - 0.5) * 26, 9 + rnd() * 7, C.grey);
poly([[706, 300], [880, 292], [886, 344], [712, 352]], C.ink);
poly([[714, 306], [872, 300], [876, 338], [718, 344]], C.red);
circ(884, 322, 22, C.ink); circ(884, 322, 16, C.redD);
poly([[892, 338], [934, 398], [896, 412], [872, 352]], C.ink);
poly([[890, 348], [920, 394], [896, 402], [880, 356]], C.red);
for (const s of [-1, 1]) {
  const shX = 792 + s * 78, elX = 792 + s * 168;
  line(shX, 520, elX, 596, 30, C.ink);
  line(elX, 596, 792 + s * 84, 652, 30, C.ink);
  line(shX, 520, elX, 596, 19, C.sock);
  line(elX, 596, 792 + s * 84, 652, 19, C.sockSh);
  circ(792 + s * 80, 656, 24, C.ink); circ(792 + s * 80, 656, 17, C.sock);
}

// ---------- lint tumbleweed ----------
const TWX = 512, TWY = 866;
arc(TWX - 92, TWY + 4, 44, Math.PI * 0.7, Math.PI * 1.5, 9, C.rugTrim);
arc(TWX - 112, TWY + 10, 56, Math.PI * 0.75, Math.PI * 1.45, 8, C.dust);
for (let i = 0; i < 26; i++) {
  const a = rnd() * Math.PI * 2, r = 14 + rnd() * 44;
  ring(TWX + Math.cos(a) * r * 0.55, TWY + Math.sin(a) * r * 0.4,
    16 + rnd() * 38, 12 + rnd() * 28, 6, i % 3 ? C.grey : C.greyD, rnd() * 3);
}
ring(TWX, TWY, 62, 52, 8, C.greyD);
for (let i = 0; i < 10; i++) circ(TWX + (rnd() - 0.5) * 96, TWY + (rnd() - 0.5) * 72, 5 + rnd() * 6, C.dust);
for (const [dx, dy] of [[150, 824], [452, 836], [636, 846], [884, 830]] as const)
  for (let i = 0; i < 5; i++)
    circ(dx + (rnd() - 0.5) * 70, dy + (rnd() - 0.5) * 22, 12 + rnd() * 16, C.dust);

// ---------- downsample + PNG ----------
const out = new Uint8Array(S * S * 3);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  for (let ch = 0; ch < 3; ch++) {
    let s = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++)
      s += buf[((y * SS + dy) * W + x * SS + dx) * 3 + ch];
    out[(y * S + x) * 3 + ch] = Math.round(s / (SS * SS));
  }
}
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Uint8Array) {
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffff_ff) >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const len = new Uint8Array(4), td = new TextEncoder().encode(type);
  new DataView(len.buffer).setUint32(0, data.length);
  const body = new Uint8Array(4 + data.length);
  body.set(td); body.set(data, 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(body));
  return [len, body, crc];
}
const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
dv.setUint32(0, S); dv.setUint32(4, S);
ihdr[8] = 8; ihdr[9] = 2;
const raw = new Uint8Array(S * (1 + S * 3));
for (let y = 0; y < S; y++) raw.set(out.subarray(y * S * 3, (y + 1) * S * 3), y * (1 + S * 3) + 1);
const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  ...chunk("IHDR", ihdr), ...chunk("IDAT", deflateSync(raw, { level: 9 })),
  ...chunk("IEND", new Uint8Array(0))];
const dir = process.env.MAKEFUN_OUTPUT_DIR || ".";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.png"), Buffer.concat(parts.map(p => Buffer.from(p))));
console.log(`entry.png ${S}x${S} written to ${dir}`);
