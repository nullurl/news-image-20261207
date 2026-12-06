// news-image-20261207 — main.ts
//
// Builds a single 1024x1024 newspaper front page PNG summing up the world
// news of Monday 7 December 2026, and writes it to /output/entry.png
// (or $MAKEFUN_OUTPUT_DIR/entry.png).
//
// Pure Node, no dependencies, no network, no randomness: the same input
// always produces byte-identical output. All drawing is done on an RGB
// framebuffer with a small embedded 5x7 bitmap font; the PNG is encoded
// by hand (zlib deflate + CRC32) so the program is fully self-contained.
//
// Stories are real, reported on Monday 7 December 2026, each card naming
// its source and the date:
//   LEAD  Thailand launches air strikes on Cambodia as the border truce
//         breaks (Reuters, 7 Dec 2026)
//   1     Israel says it killed the chief of Hamas's military wing in
//         Gaza; Netanyahu expects to move soon to the truce's second
//         phase (Economic Times / NZ Herald, 7 Dec 2026)
//   2     Brazil's Lula undergoes surgery; Bolsonaro returns to house
//         arrest (The Manila Times, 7 Dec 2026)
//   3     A US admiral calls China's recent space-weapons test "brazen"
//         (Reuters, 7 Dec 2026)
//   4     France's Le Pen meets Italy's Meloni on European ties
//         (AFP via The Manila Times, 7 Dec 2026)
//   5     Sixteen killed in an attack on a mine camp in Pakistan
//         (Associated Press, 7 Dec 2026)
//   Briefs: Trump questions the Netflix bid for Warner Bros;
//         EU set to back migrant "return hubs"; teens react to
//         Australia's social media ban (NZ Herald, 7 Dec 2026)

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";

// ---------------------------------------------------------------- canvas

const W = 1024;
const H = 1024;

type RGB = [number, number, number];

const PAPER: RGB = [246, 241, 229];
const INK: RGB = [22, 21, 19];
const RED: RGB = [163, 22, 22];
const BLUE: RGB = [30, 78, 140];
const GRAY: RGB = [107, 101, 88];
const SKY: RGB = [191, 217, 232];
const SKY_DARK: RGB = [141, 178, 205];
const GREEN: RGB = [74, 110, 68];
const MOUNTAIN: RGB = [94, 102, 96];
const MOUNTAIN_2: RGB = [122, 126, 112];
const NAVY: RGB = [18, 32, 58];
const GOLD: RGB = [198, 158, 62];
const WHITE: RGB = [255, 255, 255];
const CREAM: RGB = [232, 222, 196];

const buf = new Uint8Array(W * H * 3);

function px(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  buf[i] = c[0];
  buf[i + 1] = c[1];
  buf[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) px(xx, yy, c);
  }
}

function hline(x0: number, x1: number, y: number, c: RGB): void {
  const a = Math.min(x0, x1);
  const b = Math.max(x0, x1);
  for (let x = a; x <= b; x++) px(x, y, c);
}

function vline(x: number, y0: number, y1: number, c: RGB): void {
  const a = Math.min(y0, y1);
  const b = Math.max(y0, y1);
  for (let y = a; y <= b; y++) px(x, y, c);
}

function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    px(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    hline(cx - dx, cx + dx, cy + dy, c);
  }
}

function circleOutline(cx: number, cy: number, r: number, c: RGB): void {
  const steps = Math.max(24, r * 4);
  let px0 = cx + r;
  let py0 = cy;
  for (let i = 1; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const x = Math.round(cx + r * Math.cos(a));
    const y = Math.round(cy + r * Math.sin(a));
    line(px0, py0, x, y, c);
    px0 = x;
    py0 = y;
  }
}

function fillTriangle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  c: RGB,
): void {
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    const edges: Array<[number, number, number, number]> = [
      [x0, y0, x1, y1],
      [x1, y1, x2, y2],
      [x2, y2, x0, y0],
    ];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    if (xs.length >= 2) {
      const a = Math.min(...xs);
      const b = Math.max(...xs);
      hline(Math.ceil(a), Math.floor(b), y, c);
    }
  }
}

function fillPolygon(points: Array<[number, number]>, c: RGB): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      hline(Math.ceil(xs[k]), Math.floor(xs[k + 1]), y, c);
    }
  }
}

// ------------------------------------------------------------------- font
// 5x7 bitmap font, one row per string, "#" = ink. Uppercase + digits +
// punctuation; text is uppercased before drawing.

const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ";": ["00000", "01100", "01100", "00000", "01100", "00100", "01000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  '"': ["01010", "01010", "00000", "00000", "00000", "00000", "00000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
};

function charAdvance(scale: number): number {
  return 6 * scale;
}

function textWidth(s: string, scale: number): number {
  return s.toUpperCase().length * charAdvance(scale) - scale;
}

function drawGlyph(ch: string, x: number, y: number, scale: number, c: RGB): void {
  const g = FONT[ch];
  if (!g) return;
  for (let r = 0; r < 7; r++) {
    for (let col = 0; col < 5; col++) {
      if (g[r][col] === "1") {
        fillRect(x + col * scale, y + r * scale, scale, scale, c);
      }
    }
  }
}

function drawText(s: string, x: number, y: number, scale: number, c: RGB): number {
  const up = s.toUpperCase();
  let cx = x;
  for (const ch of up) {
    drawGlyph(ch, cx, y, scale, c);
    cx += charAdvance(scale);
  }
  return cx - x - scale;
}

function drawTextCentered(s: string, cx: number, y: number, scale: number, c: RGB): void {
  const w = textWidth(s, scale);
  drawText(s, cx - Math.floor(w / 2), y, scale, c);
}

// Word-wrap plain text to fit maxWidth at the given scale.
function wrapLines(s: string, maxWidth: number, scale: number): string[] {
  const words = s.toUpperCase().split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const trial = cur ? cur + " " + w : w;
    if (textWidth(trial, scale) <= maxWidth || !cur) {
      cur = trial;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function drawPara(
  s: string,
  x: number,
  y: number,
  maxWidth: number,
  scale: number,
  leading: number,
  c: RGB,
): number {
  const lines = wrapLines(s, maxWidth, scale);
  lines.forEach((ln, i) => drawText(ln, x, y + i * leading, scale, c));
  return lines.length * leading;
}

// -------------------------------------------------------------------- png

const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const byte of b) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    raw.set(buf.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- illustrations

// Lead scene: jet over border hills at dawn.
function drawLeadScene(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY);
  fillCircle(x + w - 52, y + 34, 22, GOLD);
  fillCircle(x + 46, y + 30, 9, WHITE);
  fillCircle(x + 62, y + 34, 12, WHITE);
  fillCircle(x + 78, y + 30, 8, WHITE);
  // Hills.
  fillTriangle(x, y + h, x + 90, y + 108, x + 190, y + h, MOUNTAIN_2);
  fillTriangle(x + 120, y + h, x + 250, y + 78, x + w, y + h, MOUNTAIN);
  fillTriangle(x + 210, y + h, x + 300, y + 120, x + w, y + h, GREEN);
  // Jet silhouette flying right.
  const jx = x + 128;
  const jy = y + 52;
  fillPolygon(
    [
      [jx, jy + 10],
      [jx + 96, jy],
      [jx + 112, jy + 7],
      [jx + 96, jy + 12],
      [jx + 46, jy + 14],
      [jx + 34, jy + 26],
      [jx + 26, jy + 14],
      [jx + 8, jy + 16],
      [jx + 18, jy + 10],
    ],
    INK,
  );
  // Smoke plumes rising from the hills.
  fillCircle(x + 236, y + 96, 10, GRAY);
  fillCircle(x + 248, y + 82, 13, GRAY);
  fillCircle(x + 262, y + 66, 9, GRAY);
  fillCircle(x + 96, y + 122, 8, GRAY);
  fillCircle(x + 106, y + 110, 11, GRAY);
  // Ground line.
  fillRect(x, y + h - 4, w, 4, INK);
}

// City skyline at dusk.
function drawSkyline(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY);
  fillCircle(x + w - 26, y + 14, 10, GOLD);
  const base = y + h;
  const buildings: Array<[number, number, number]> = [
    [0, 46, 34],
    [40, 62, 26],
    [72, 38, 30],
    [108, 56, 24],
    [138, 44, 32],
    [176, 66, 26],
    [208, 40, 30],
    [244, 58, 28],
    [278, 48, 30],
    [314, 62, 26],
    [346, 44, 34],
    [386, 58, 28],
    [420, 46, 30],
  ];
  for (const [bx, bh, bw] of buildings) {
    fillRect(x + bx, base - bh, bw, bh, INK);
    for (let wy = base - bh + 6; wy < base - 6; wy += 10) {
      for (let wx = x + bx + 5; wx < x + bx + bw - 4; wx += 9) {
        fillRect(wx, wy, 3, 4, GOLD);
      }
    }
  }
}

// Hospital building with a red cross.
function drawHospital(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY);
  fillCircle(x + 30, y + 14, 9, GOLD);
  const bx = x + Math.floor(w / 2) - 34;
  const by = y + h - 46;
  fillRect(bx, by, 68, 46, WHITE);
  fillRect(bx, by, 68, 3, INK);
  fillRect(bx, by, 3, 46, INK);
  fillRect(bx + 65, by, 3, 46, INK);
  // Red cross sign.
  fillRect(bx + 28, by + 6, 12, 26, RED);
  fillRect(bx + 20, by + 13, 28, 12, RED);
  // Windows.
  fillRect(bx + 8, by + 34, 10, 8, BLUE);
  fillRect(bx + 50, by + 34, 10, 8, BLUE);
  // Ambulance stripe.
  fillRect(x, y + h - 6, w, 6, RED);
}

// Satellite over the Earth limb at night. Drawn to fit exactly inside
// its card: nothing may spill past (x, y, w, h).
function drawSatellite(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, NAVY);
  const stars: Array<[number, number]> = [
    [12, 8], [48, 18], [90, 6], [200, 8], [240, 20], [280, 6],
    [30, 32], [70, 40], [250, 34], [270, 42],
  ];
  for (const [sx, sy] of stars) fillRect(x + sx, y + sy, 2, 2, WHITE);
  // Orbit ellipse around the satellite.
  circleOutline(x + 150, y + 22, 17, SKY_DARK);
  // Satellite body + panels.
  fillRect(x + 118, y + 18, 34, 14, WHITE);
  fillRect(x + 122, y + 22, 8, 7, RED);
  fillRect(x + 88, y + 22, 28, 7, GOLD);
  fillRect(x + 154, y + 22, 28, 7, GOLD);
  line(x + 135, y + 18, x + 135, y + 8, WHITE);
  fillCircle(x + 135, y + 7, 3, WHITE);
  // Earth limb: a band along the bottom edge, with green land blobs.
  fillRect(x, y + h - 10, w, 10, BLUE);
  fillCircle(x + 60, y + h - 8, 7, GREEN);
  fillCircle(x + 230, y + h - 7, 6, GREEN);
}

// Two flags on poles: France and Italy.
function drawFlags(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, CREAM);
  const poleY0 = y + 8;
  const poleY1 = y + h - 8;
  const flagW = 62;
  const flagH = Math.min(34, h - 18);
  // France: blue white red.
  const fx = x + 18;
  fillRect(fx, poleY0, 21, flagH, BLUE);
  fillRect(fx + 21, poleY0, 20, flagH, WHITE);
  fillRect(fx + 41, poleY0, 21, flagH, RED);
  vline(fx, poleY0, poleY1, INK);
  fillCircle(fx, poleY0 - 2, 3, GOLD);
  // Italy: green white red.
  const ix = x + w - 80;
  fillRect(ix, poleY0, 21, flagH, GREEN);
  fillRect(ix + 21, poleY0, 20, flagH, WHITE);
  fillRect(ix + 41, poleY0, 21, flagH, RED);
  vline(ix, poleY0, poleY1, INK);
  fillCircle(ix, poleY0 - 2, 3, GOLD);
  // Ground.
  fillRect(x, y + h - 6, w, 6, INK);
}

// Mountains and a mine headframe.
function drawMine(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, SKY);
  fillCircle(x + w - 24, y + 12, 9, GOLD);
  fillTriangle(x, y + h, x + 70, y + 22, x + 150, y + h, MOUNTAIN_2);
  fillTriangle(x + 110, y + h, x + 210, y + 14, x + w, y + h, MOUNTAIN);
  // Headframe: two legs + crossbeam + dark shaft.
  const hx = x + 46;
  const hy = y + h;
  line(hx, hy, hx + 18, hy - 40, INK);
  line(hx + 36, hy, hx + 18, hy - 40, INK);
  hline(hx + 2, hx + 34, hy - 40, INK);
  hline(hx + 6, hx + 30, hy - 26, INK);
  fillRect(hx + 12, hy - 14, 12, 14, INK);
  fillRect(x, y + h - 4, w, 4, INK);
}

// -------------------------------------------------------------------- page

function rule(y: number, thick: boolean): void {
  fillRect(28, y, W - 56, thick ? 4 : 2, INK);
}

function buildPage(): void {
  fillRect(0, 0, W, H, PAPER);

  // Masthead.
  drawTextCentered("THE MONDAY WIRE", W / 2, 26, 6, INK);
  fillRect(28, 96, W - 56, 4, INK);
  fillRect(28, 104, W - 56, 2, INK);
  drawText("MONDAY 7 DECEMBER 2026", 28, 116, 2, INK);
  const right = "WORLD EDITION";
  drawText(right, W - 28 - textWidth(right, 2), 116, 2, INK);
  rule(140, false);

  // ---- Lead story.
  const LX = 28;
  const LW = 592;
  drawText("LEAD - ASIA", LX, 154, 2, RED);
  drawText("THAI JETS STRIKE CAMBODIA", LX, 178, 4, INK);
  drawText("AS BORDER TRUCE BREAKS", LX, 214, 4, INK);
  drawPara(
    "BORDER GUNFIRE RESUMED ON MONDAY IN PREAH VIHEAR PROVINCE. " +
      "THAILAND SAYS ONE SOLDIER WAS KILLED AND FOUR WOUNDED, AND ITS " +
      "JETS STRUCK CAMBODIAN POSITIONS. EACH SIDE BLAMES THE OTHER FOR " +
      "BREAKING THE TRUMP-BROKERED CEASEFIRE.",
    LX,
    258,
    LW,
    2,
    17,
    INK,
  );
  drawText("SOURCE: REUTERS - 7 DEC 2026", LX, 356, 2, RED);
  drawLeadScene(648, 154, 348, 216);
  drawTextCentered("F-16S OVER THE BORDER HILLS", 648 + 174, 378, 2, GRAY);
  rule(410, true);

  // ---- Row 2: two cards.
  const row2Y = 426;
  const cardH2 = 232;
  // Card A — Middle East.
  drawText("MIDDLE EAST", 28, row2Y, 2, RED);
  drawText("ISRAEL KILLS HAMAS", 28, row2Y + 24, 3, INK);
  drawText("MILITARY CHIEF", 28, row2Y + 50, 3, INK);
  drawPara(
    "ISRAEL SAYS IT KILLED THE CHIEF OF HAMAS'S MILITARY WING IN GAZA. " +
      "NETANYAHU EXPECTS TO MOVE SOON TO THE TRUCE'S SECOND PHASE.",
    28,
    row2Y + 84,
    474,
    2,
    17,
    INK,
  );
  drawText("ECONOMIC TIMES / NZ HERALD - 7 DEC 2026", 28, row2Y + 158, 2, GRAY);
  drawSkyline(28, row2Y + 180, 474, 52);
  // Card B — Americas.
  drawText("AMERICAS", 522, row2Y, 2, RED);
  drawText("LULA HAS SURGERY;", 522, row2Y + 24, 3, INK);
  drawText("BOLSONARO HELD", 522, row2Y + 50, 3, INK);
  drawPara(
    "BRAZIL'S PRESIDENT LULA UNDERGOES SURGERY WHILE FORMER PRESIDENT " +
      "BOLSONARO RETURNS TO HOUSE ARREST.",
    522,
    row2Y + 84,
    474,
    2,
    17,
    INK,
  );
  drawText("THE MANILA TIMES - 7 DEC 2026", 522, row2Y + 158, 2, GRAY);
  drawHospital(522, row2Y + 180, 474, 52);
  // Divider between the two cards.
  vline(510, row2Y, row2Y + cardH2, GRAY);
  rule(670, false);

  // ---- Row 3: three cards.
  const row3Y = 684;
  const cols: Array<[number, number]> = [
    [28, 309],
    [357, 309],
    [686, 310],
  ];
  // Card C — US / China space.
  {
    const [cx, cw] = cols[0];
    drawText("US - CHINA", cx, row3Y, 2, RED);
    drawText("SPACE TEST", cx, row3Y + 24, 3, INK);
    drawText("'BRAZEN', US SAYS", cx, row3Y + 50, 3, INK);
    drawPara(
      "A US ADMIRAL CALLS CHINA'S RECENT SPACE TEST BRAZEN.",
      cx,
      row3Y + 84,
      cw,
      2,
      17,
      INK,
    );
    drawText("REUTERS - 7 DEC 2026", cx, row3Y + 150, 2, GRAY);
    drawSatellite(cx, row3Y + 172, cw, 44);
  }
  // Card D — Europe.
  {
    const [cx, cw] = cols[1];
    drawText("EUROPE", cx, row3Y, 2, RED);
    drawText("LE PEN MEETS", cx, row3Y + 24, 3, INK);
    drawText("MELONI IN ROME", cx, row3Y + 50, 3, INK);
    drawPara(
      "FRANCE'S LE PEN MEETS MELONI IN ROME TO TALK EUROPEAN TIES.",
      cx,
      row3Y + 84,
      cw,
      2,
      17,
      INK,
    );
    drawText("AFP - 7 DEC 2026", cx, row3Y + 150, 2, GRAY);
    drawFlags(cx, row3Y + 172, cw, 44);
  }
  // Card E — Asia.
  {
    const [cx, cw] = cols[2];
    drawText("ASIA", cx, row3Y, 2, RED);
    drawText("16 KILLED IN", cx, row3Y + 24, 3, INK);
    drawText("PAKISTAN ATTACK", cx, row3Y + 50, 3, INK);
    drawPara(
      "SIXTEEN ARE KILLED IN AN ATTACK ON A MINE CAMP IN PAKISTAN.",
      cx,
      row3Y + 84,
      cw,
      2,
      17,
      INK,
    );
    drawText("AP - 7 DEC 2026", cx, row3Y + 150, 2, GRAY);
    drawMine(cx, row3Y + 172, cw, 44);
  }
  vline(345, row3Y, row3Y + 216, GRAY);
  vline(674, row3Y, row3Y + 216, GRAY);
  rule(912, false);

  // ---- Briefs strip.
  const bY = 922;
  drawText("ALSO TODAY", 28, bY, 2, RED);
  const briefs: Array<[number, string, string]> = [
    [28, "TRUMP QUESTIONS NETFLIX-WARNER DEAL.", "NZ HERALD"],
    [357, "EU TO BACK MIGRANT RETURN HUBS.", "NZ HERALD"],
    [686, "TEENS REACT TO AUSTRALIA MEDIA BAN.", "NZ HERALD"],
  ];
  for (const [bx, text, src] of briefs) {
    drawPara(text, bx, bY + 22, 309, 2, 17, INK);
    drawText(src + " - 7 DEC 2026", bx, bY + 56, 2, GRAY);
  }

  // ---- Footer.
  drawTextCentered(
    "ALL STORIES DATED MONDAY 7 DECEMBER 2026 - SOURCES ON EACH CARD",
    W / 2,
    1006,
    2,
    GRAY,
  );
}

// --------------------------------------------------------------------- main

function main(): void {
  buildPage();
  const png = encodePNG();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  const outPath = outDir + "/entry.png";
  writeFileSync(outPath, png);
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(`wrote ${outPath} ${png.length} bytes sha256=${sha}`);
  if (png.length > 1048576) {
    throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB cap`);
  }
}

main();
