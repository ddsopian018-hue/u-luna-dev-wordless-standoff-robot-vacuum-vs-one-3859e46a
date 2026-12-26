import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/* Wordless Standoff: a robot vacuum and one stubborn sock, high noon on the rug.
   Hand-rolled supersampled rasteriser + PNG encoder, pure Node stdlib. */

type Col = [number, number, number];
const OUT = 1024;
const S = 2; // supersample factor
const W = OUT * S;
const H = OUT * S;
const buf = new Uint8Array(W * H * 3);

let seed = 3859046;
function rnd(): number {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function blend(x: number, y: number, c: Col, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 3;
  if (a >= 1) { buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; return; }
  buf[i] = buf[i] * (1 - a) + c[0] * a;
  buf[i + 1] = buf[i + 1] * (1 - a) + c[1] * a;
  buf[i + 2] = buf[i + 2] * (1 - a) + c[2] * a;
}

function each(x0: number, y0: number, x1: number, y1: number,
              fn: (x: number, y: number) => void): void {
  const ax = Math.max(0, Math.floor(x0 * S)), bx = Math.min(W - 1, Math.ceil(x1 * S));
  const ay = Math.max(0, Math.floor(y0 * S)), by = Math.min(H - 1, Math.ceil(y1 * S));
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) fn(x, y);
}

function vgrad(x0: number, y0: number, x1: number, y1: number, c1: Col, c2: Col): void {
  each(x0, y0, x1, y1, (x, y) => {
    const t = Math.min(1, Math.max(0, (y / S - y0) / (y1 - y0)));
    blend(x, y, [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t,
                 c1[2] + (c2[2] - c1[2]) * t], 1);
  });
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: Col,
                 a = 1, rot = 0): void {
  const R = Math.max(rx, ry) + 2;
  const cs = Math.cos(-rot), sn = Math.sin(-rot);
  each(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x / S - cx, dy = y / S - cy;
    const u = (dx * cs - dy * sn) / rx, v = (dx * sn + dy * cs) / ry;
    if (u * u + v * v <= 1) blend(x, y, c, a);
  });
}

function ring(cx: number, cy: number, rx: number, ry: number, thick: number,
              c: Col, a = 1, rot = 0, a0 = 0, a1 = Math.PI * 2): void {
  const R = Math.max(rx, ry) + thick + 2;
  const cs = Math.cos(-rot), sn = Math.sin(-rot);
  each(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x / S - cx, dy = y / S - cy;
    const u = (dx * cs - dy * sn) / rx, v = (dx * sn + dy * cs) / ry;
    const d = Math.sqrt(u * u + v * v);
    if (Math.abs(d - 1) * Math.min(rx, ry) > thick / 2) return;
    let ang = Math.atan2(v, u); if (ang < 0) ang += Math.PI * 2;
    if (ang >= a0 && ang <= a1) blend(x, y, c, a);
  });
}

function poly(pts: number[][], c: Col, a = 1): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
                         x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  each(x0, y0, x1, y1, (x, y) => {
    const px = x / S, py = y / S;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    if (inside) blend(x, y, c, a);
  });
}

function capsule(x1: number, y1: number, x2: number, y2: number, w: number,
                 c: Col, a = 1): void {
  const r = w / 2;
  each(Math.min(x1, x2) - r - 1, Math.min(y1, y2) - r - 1,
       Math.max(x1, x2) + r + 1, Math.max(y1, y2) + r + 1, (x, y) => {
    const px = x / S, py = y / S;
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const qx = x1 + t * dx - px, qy = y1 + t * dy - py;
    if (qx * qx + qy * qy <= r * r) blend(x, y, c, a);
  });
}

function polyStroke(pts: number[][], w: number, c: Col, a = 1, close = true): void {
  const n = close ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    capsule(p[0], p[1], q[0], q[1], w, c, a);
  }
}

function rrect(cx: number, cy: number, w: number, h: number, r: number,
               c: Col, a = 1): void {
  each(cx - w / 2 - 1, cy - h / 2 - 1, cx + w / 2 + 1, cy + h / 2 + 1, (x, y) => {
    const dx = Math.abs(x / S - cx) - (w / 2 - r);
    const dy = Math.abs(y / S - cy) - (h / 2 - r);
    const d = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
              Math.min(Math.max(dx, dy), 0);
    if (d <= r) blend(x, y, c, a);
  });
}

function quad(x0: number, y0: number, cx: number, cy: number, x1: number,
              y1: number, w: number, c: Col, a = 1): void {
  let px = x0, py = y0;
  for (let i = 1; i <= 24; i++) {
    const t = i / 24, u = 1 - t;
    const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
    const y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    capsule(px, py, x, y, w, c, a);
    px = x; py = y;
  }
}

/* palette */
const INK: Col = [38, 32, 40];
const CREAM: Col = [250, 238, 214];
const RED: Col = [196, 52, 44];
const TEAL: Col = [36, 110, 108];
const BROWN: Col = [133, 84, 44];
const DARKBROWN: Col = [92, 56, 30];

/* ---------- room as western street ---------- */
vgrad(0, 0, 1024, 620, [252, 222, 158], [244, 183, 110]);       // noon wall
vgrad(0, 620, 1024, 1024, [176, 106, 58], [122, 68, 38]);       // floorboards
for (let i = 0; i < 6; i++) {                                     // plank seams
  const y = 650 + i * 68;
  capsule(0, y, 1024, y, 4, [96, 52, 28], 0.45);
}
ellipse(512, 305, 232, 232, [255, 233, 168], 0.95);               // sun disc
ring(512, 305, 232, 232, 10, [242, 168, 66], 0.9);
ellipse(512, 305, 190, 190, [255, 242, 192], 0.8);
/* distant birds in the window light */
for (const [bx, by, bs] of [[368, 185, 26], [648, 150, 20], [600, 215, 15]] as const) {
  quad(bx - bs, by, bx - bs / 2, by - bs * 0.55, bx, by, 5, INK, 0.75);
  quad(bx, by, bx + bs / 2, by - bs * 0.55, bx + bs, by, 5, INK, 0.75);
}
/* saloon-building furniture silhouettes at the edges */
rrect(88, 585, 230, 230, 42, [94, 58, 74]);                       // left armchair
rrect(88, 520, 196, 130, 38, [112, 70, 88]);
rrect(936, 585, 230, 230, 42, [58, 84, 92]);                      // right sofa
rrect(936, 520, 196, 130, 38, [72, 102, 110]);
capsule(936, 470, 936, 640, 6, [44, 66, 72], 0.7);
/* cactus houseplant, left */
poly([[52, 660], [128, 660], [116, 724], [64, 724]], [172, 84, 52]);
capsule(90, 660, 90, 540, 34, [62, 128, 74]);
capsule(90, 596, 52, 596, 22, [62, 128, 74]);
capsule(52, 596, 52, 548, 22, [62, 128, 74]);
capsule(90, 620, 126, 620, 22, [62, 128, 74]);
capsule(126, 620, 126, 574, 22, [62, 128, 74]);
ellipse(90, 528, 13, 13, [232, 110, 130]);                        // one brave flower
/* floor lamp as water tower, right */
capsule(938, 700, 938, 470, 12, DARKBROWN);
capsule(938, 700, 896, 748, 10, DARKBROWN);
capsule(938, 700, 980, 748, 10, DARKBROWN);
poly([[884, 470], [992, 470], [966, 392], [910, 392]], [250, 205, 120]);
polyStroke([[884, 470], [992, 470], [966, 392], [910, 392]], 7, DARKBROWN);
ellipse(938, 486, 52, 16, [255, 226, 150], 0.85);

/* ---------- the rug: dusty main street ---------- */
const rug: number[][] = [[196, 606], [828, 606], [986, 972], [38, 972]];
poly(rug, [196, 96, 62]);
polyStroke(rug, 8, [128, 58, 36]);
const rugIn: number[][] = [[238, 634], [786, 634], [918, 940], [106, 940]];
poly(rugIn, [214, 122, 74]);
polyStroke(rugIn, 6, [160, 76, 44]);
for (let i = 0; i < 5; i++) {                                     // woven stripes
  const y = 676 + i * 58;
  const t = (y - 606) / (972 - 606);
  const lx = 196 + (38 - 196) * t + 26, rx = 828 + (986 - 828) * t - 26;
  capsule(lx, y, rx, y, 9, i % 2 ? [226, 158, 92] : [176, 84, 52], 0.65);
}
for (let x = 70; x <= 954; x += 34)                               // fringe
  capsule(x, 974, x - 6, 1006, 6, [232, 196, 140], 0.9);
/* dotted duel line down the middle of the street */
for (let x = 196; x <= 828; x += 52)
  ellipse(x, 852, 11, 6, [255, 230, 180], 0.85);
/* long noon shadows stretching toward the viewer */
poly([[150, 792], [462, 792], [600, 992], [250, 992]], INK, 0.26);
poly([[656, 756], [884, 756], [982, 972], [724, 972]], INK, 0.26);

/* ---------- the robot vacuum gunslinger (left) ---------- */
ellipse(305, 822, 238, 40, INK, 0.32);
ellipse(305, 722, 228, 108, INK);                                 // outline
ellipse(305, 728, 220, 100, [38, 52, 60]);                        // bumper band
ellipse(305, 700, 212, 94, [72, 98, 110]);                        // body shell
ellipse(305, 688, 172, 74, [104, 138, 150]);                      // top plate
ellipse(305, 680, 128, 54, [138, 172, 182]);
ring(305, 688, 172, 74, 6, [52, 76, 88], 0.8);
ellipse(218, 656, 56, 32, [44, 62, 72]);                          // lidar turret
ellipse(218, 648, 46, 25, [120, 152, 164]);
ellipse(218, 644, 14, 9, RED);                                    // sensor eye
ellipse(150, 806, 44, 24, INK);                                   // wheels
ellipse(452, 806, 44, 24, INK);
/* holster belt across the shell */
quad(128, 742, 310, 806, 492, 736, 20, BROWN, 0.95);
poly([[452, 748], [500, 742], [494, 812], [458, 806]], DARKBROWN); // holster
ellipse(476, 740, 17, 12, [200, 160, 90]);                        // brush handle butt
/* determined face on the front rim, eyes locked right */
ellipse(352, 726, 37, 29, [255, 255, 255]);
ellipse(442, 718, 33, 26, [255, 255, 255]);
ellipse(368, 728, 13, 15, INK);
ellipse(456, 720, 12, 14, INK);
ellipse(372, 722, 4, 5, [255, 255, 255]);
ellipse(460, 714, 4, 5, [255, 255, 255]);
capsule(316, 694, 384, 712, 13, INK);                             // angry brows
capsule(478, 688, 412, 706, 13, INK);
rrect(398, 768, 74, 20, 8, [255, 255, 255]);                      // gritted teeth
polyStroke([[361, 758], [435, 758], [435, 778], [361, 778]], 5, INK);
capsule(386, 758, 386, 778, 4, INK);
capsule(410, 758, 410, 778, 4, INK);
/* power button + bumper sensors so it reads as a robot vacuum at thumbnail size */
ring(168, 694, 21, 14, 6, [44, 62, 72], 0.9);
ellipse(168, 694, 6, 5, [120, 220, 160]);
for (const bx of [150, 205, 262] as const)
  ellipse(bx, 782 - Math.abs(bx - 205) * 0.12, 9, 6, [16, 28, 34], 0.85);
/* side brush splayed like a hovering gun hand */
for (const [tx, ty] of [[588, 706], [600, 748], [588, 792], [566, 824]] as const)
  capsule(512, 762, tx, ty, 9, [238, 196, 92]);
ellipse(510, 762, 22, 22, [44, 62, 72]);
ellipse(510, 762, 10, 10, [238, 196, 92]);
/* cowboy hat, tilted low */
ellipse(282, 620, 182, 44, INK, 1, -0.1);
ellipse(282, 614, 176, 40, BROWN, 1, -0.1);
ellipse(282, 606, 150, 30, [160, 106, 58], 1, -0.1);
ellipse(282, 566, 100, 64, BROWN);
rrect(282, 578, 196, 92, 40, BROWN);
ellipse(282, 532, 78, 30, [160, 106, 58]);
capsule(196, 606, 368, 588, 20, RED);                             // hat band
ellipse(352, 596, 13, 13, [250, 205, 90]);                        // sheriff star
/* dust kicked up at its base */
for (let i = 0; i < 14; i++) {
  const x = 96 + rnd() * 190, y = 792 + rnd() * 44, r = 12 + rnd() * 26;
  ellipse(x, y, r, r * 0.62, [238, 214, 178], 0.5);
}

/* ---------- the one stubborn sock (right) ---------- */
ellipse(768, 782, 158, 30, INK, 0.3);
/* arms akimbo first, so the body overlaps the shoulders */
capsule(676, 540, 598, 606, 21, TEAL);
capsule(598, 606, 664, 682, 21, TEAL);
capsule(798, 540, 880, 596, 21, TEAL);
capsule(880, 596, 816, 660, 21, TEAL);
ellipse(668, 686, 24, 24, CREAM);                                 // hands on hips
ring(668, 686, 24, 24, 6, INK);
ellipse(812, 664, 24, 24, CREAM);
ring(812, 664, 24, 24, 6, INK);
const sock: number[][] = [
  [668, 344], [798, 344], [802, 552], [818, 638], [884, 668], [920, 702],
  [912, 746], [858, 770], [702, 770], [654, 752], [640, 702], [660, 656],
  [668, 556],
];
poly(sock, CREAM);
polyStroke(sock, 10, INK);
/* cuff stripes */
rrect(733, 374, 128, 30, 6, RED);
rrect(733, 408, 128, 20, 6, TEAL);
capsule(668, 344, 668, 560, 8, INK);
capsule(798, 344, 802, 552, 8, INK);
/* heel + toe patches */
ellipse(678, 708, 27, 38, RED, 0.9);
poly([[852, 662], [884, 668], [920, 702], [912, 746], [858, 770], [848, 756]],
     TEAL, 0.92);
polyStroke(sock, 10, INK);
/* unimpressed half-lidded eye, staring left */
ellipse(733, 482, 44, 36, [255, 255, 255]);
ellipse(714, 488, 15, 17, INK);
ellipse(709, 481, 5, 6, [255, 255, 255]);
poly([[689, 482], [777, 482], [777, 448], [689, 448]], CREAM);    // heavy lid
capsule(686, 478, 780, 478, 9, INK);
capsule(690, 440, 776, 440, 11, INK);                             // flat brow
capsule(706, 552, 762, 552, 8, INK);                              // flat mouth
capsule(752, 552, 806, 526, 6, [214, 178, 110]);                  // lint toothpick
ellipse(812, 524, 10, 7, [150, 190, 110]);
/* mini cowboy hat perched on the cuff */
ellipse(733, 338, 112, 27, INK, 1, 0.08);
ellipse(733, 333, 107, 24, BROWN, 1, 0.08);
ellipse(733, 300, 60, 42, BROWN);
rrect(733, 312, 116, 58, 26, BROWN);
capsule(680, 330, 786, 338, 14, RED);
/* toe tapping impatiently: motion arcs + dust */
ring(934, 716, 30, 30, 7, INK, 0.55, 0, -0.7, 0.9);
ring(934, 716, 50, 50, 6, INK, 0.35, 0, -0.7, 0.9);
for (let i = 0; i < 8; i++) {
  const x = 812 + rnd() * 110, y = 758 + rnd() * 30, r = 9 + rnd() * 18;
  ellipse(x, y, r, r * 0.6, [238, 214, 178], 0.5);
}

/* ---------- lint tumbleweed rolling between them ---------- */
ellipse(548, 884, 62, 14, INK, 0.28);
for (let i = 0; i < 26; i++) {
  const a = rnd() * Math.PI * 2, r = 16 + rnd() * 34;
  const x = 548 + Math.cos(a) * r * 0.72, y = 838 + Math.sin(a) * r * 0.72;
  ring(x, y, 14 + rnd() * 22, 10 + rnd() * 16, 5,
       i % 3 ? [168, 158, 148] : [128, 118, 112], 0.9, rnd() * 3);
}
ring(548, 838, 52, 46, 6, [110, 100, 96], 0.85);
for (let i = 0; i < 5; i++)                                       // dust trail
  ellipse(452 - i * 34, 866 + (i % 2) * 10, 20 - i * 2, 11 - i, [238, 214, 178], 0.45);

/* ---------- noon heat + nerves (the vacuum is sweating, the sock is not) ---------- */
for (const [hx, hy] of [[250, 452], [512, 520], [566, 648]] as const) {
  quad(hx, hy, hx - 16, hy - 34, hx, hy - 66, 6, [255, 246, 220], 0.55);
  quad(hx + 34, hy + 8, hx + 18, hy - 26, hx + 34, hy - 58, 6, [255, 246, 220], 0.4);
}
/* sweat drops flying off the vacuum's shell */
for (const [sx, sy, sr] of [[492, 648, 17], [528, 690, 13], [462, 606, 12]] as const) {
  poly([[sx, sy - sr * 1.7], [sx + sr, sy + sr * 0.5], [sx - sr, sy + sr * 0.5]],
       [110, 190, 235]);
  ellipse(sx, sy + sr * 0.35, sr, sr * 0.9, [110, 190, 235]);
  ellipse(sx - sr * 0.35, sy + sr * 0.1, sr * 0.32, sr * 0.42, [220, 245, 255]);
}
/* stray lint strands trailing the tumbleweed, plus its motion arcs */
ring(548, 838, 78, 66, 6, INK, 0.3, 0, 2.6, 4.1);
ring(548, 838, 98, 82, 5, INK, 0.18, 0, 2.7, 4.0);
for (let i = 0; i < 7; i++) {
  const x = 470 + rnd() * 60, y = 806 + rnd() * 60;
  quad(x, y, x - 22 - rnd() * 20, y - 8 + rnd() * 16, x - 44 - rnd() * 26,
       y + rnd() * 14, 4, [150, 140, 132], 0.8);
}

/* ---------- downsample + PNG encode ---------- */
const raw = Buffer.alloc(OUT * (1 + OUT * 3));
for (let y = 0; y < OUT; y++) {
  const row = y * (1 + OUT * 3);
  raw[row] = 0;
  for (let x = 0; x < OUT; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) {
      const i = ((y * S + dy) * W + x * S + dx) * 3;
      r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
    }
    const o = row + 1 + x * 3, n = S * S;
    raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n);
    raw[o + 2] = Math.round(b / n);
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++)
    c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(OUT, 0); ihdr.writeUInt32BE(OUT, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.MAKEFUN_OUTPUT_DIR || ".";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`entry.png ${OUT}x${OUT} ${png.length} bytes`);
