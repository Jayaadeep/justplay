import { deflateSync } from 'node:zlib';
import { overText } from '@just-play/cricket';

const WIDTH = 1200;
const HEIGHT = 630;
const OG_CACHE_MAX = 50;
const ogCache = new Map();
let brandPngCache = null;

// Precompute CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let j = 0; j < 8; j += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), rowStart + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Compact 5x7 uppercase bitmap font for zero-dependency crisp PNG scorecards
const FONT_5X7 = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 18, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 6, 8, 16, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  6: [14, 16, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 1, 14],
  '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 0, 12, 8],
  ':': [0, 12, 12, 0, 12, 12, 0],
  '-': [0, 0, 0, 14, 0, 0, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '*': [0, 17, 10, 31, 10, 17, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

function createCanvas() {
  const rgba = new Uint8Array(WIDTH * HEIGHT * 4);
  const fillRect = (x, y, w, h, [r, g, b, a = 255]) => {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(WIDTH, Math.ceil(x + w));
    const y1 = Math.min(HEIGHT, Math.ceil(y + h));
    for (let py = y0; py < y1; py += 1) {
      let idx = (py * WIDTH + x0) * 4;
      for (let px = x0; px < x1; px += 1) {
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = a;
        idx += 4;
      }
    }
  };
  const strokeRect = (x, y, w, h, thickness, color) => {
    fillRect(x, y, w, thickness, color);
    fillRect(x, y + h - thickness, w, thickness, color);
    fillRect(x, y, thickness, h, color);
    fillRect(x + w - thickness, y, thickness, h, color);
  };
  const drawText = (text, x, y, scale, color) => {
    const str = String(text || '').toUpperCase();
    let cx = x;
    for (const ch of str) {
      const glyph = FONT_5X7[ch] || FONT_5X7[' '];
      for (let row = 0; row < 7; row += 1) {
        const bits = glyph[row];
        for (let col = 0; col < 5; col += 1) {
          if (bits & (1 << (4 - col))) {
            fillRect(cx + col * scale, y + row * scale, scale, scale, color);
          }
        }
      }
      cx += 6 * scale;
    }
  };
  return { rgba, fillRect, strokeRect, drawText };
}

const C_BG = [10, 11, 10];
const C_SURFACE = [18, 20, 18];
const C_SUNKEN = [14, 16, 14];
const C_BORDER = [35, 39, 35];
const C_TEXT = [244, 246, 244];
const C_MUTED = [155, 163, 155];
const C_GREEN = [91, 209, 107];
const C_GREEN_INK = [6, 20, 10];

function renderFrame() {
  const canvas = createCanvas();
  canvas.fillRect(0, 0, WIDTH, HEIGHT, C_BG);
  canvas.fillRect(56, 48, WIDTH - 112, HEIGHT - 96, C_SURFACE);
  canvas.strokeRect(56, 48, WIDTH - 112, HEIGHT - 96, 2, C_BORDER);
  canvas.fillRect(56, 48, WIDTH - 112, 8, C_GREEN);
  return canvas;
}

export function renderBrandOgPng() {
  if (brandPngCache) return brandPngCache;
  const c = renderFrame();
  c.fillRect(108, 170, 88, 88, C_GREEN);
  c.drawText('JP', 120, 196, 5, C_GREEN_INK);
  c.drawText('JUST PLAY', 220, 184, 9, C_TEXT);
  c.drawText('LOCAL CRICKET SCORING', 108, 320, 5, C_GREEN);
  c.drawText('LIVE BALL BY BALL SCORECARDS', 108, 392, 4, C_MUTED);
  brandPngCache = encodePng(WIDTH, HEIGHT, c.rgba);
  return brandPngCache;
}

function summarizeResult(match) {
  const r = match.result;
  if (!r) {
    if (match.status === 'live') return 'LIVE MATCH IN PROGRESS';
    if (match.status === 'innings-break') return 'INNINGS BREAK';
    return `${match.oversPerInnings || 0} OVERS · ${(match.venue || '').slice(0, 26)}`;
  }
  const winnerTeam = [match.teamA, match.teamB].find(
    (t) => String(t?._id || t) === String(r.winner),
  );
  const wName = winnerTeam?.shortName || winnerTeam?.name || 'WINNER';
  if (r.type === 'runs' || r.type === 'wickets') {
    return `${wName} WON BY ${r.margin} ${r.type}`;
  }
  if (r.type === 'super-over') return `${wName} WON SUPER OVER`;
  if (r.type === 'tie') return 'MATCH TIED';
  if (r.type === 'abandoned') return 'MATCH ABANDONED';
  return 'NO RESULT';
}

export function renderMatchOgPng(match) {
  const key = `${String(match._id)}:${match.revision ?? 0}:${match.status}`;
  if (ogCache.has(key)) {
    const hit = ogCache.get(key);
    ogCache.delete(key);
    ogCache.set(key, hit);
    return hit;
  }

  const c = renderFrame();
  c.drawText('JUST PLAY', 104, 92, 4, C_GREEN);
  const badge =
    match.status === 'live'
      ? 'LIVE'
      : match.status === 'completed'
        ? 'RESULT'
        : match.status === 'innings-break'
          ? 'BREAK'
          : 'UPCOMING';
  c.drawText(
    `${badge}  ${match.oversPerInnings || 0} OV  ${(match.city || match.venue || '').slice(0, 18)}`,
    520,
    94,
    3,
    C_MUTED,
  );

  const bpo = Number(match.ballsPerOver || 6);
  const innings = match.innings || [];
  const aId = String(match.teamA?._id || match.teamA);
  const bId = String(match.teamB?._id || match.teamB);
  const scoreA = innings.filter((i) => String(i.battingTeam) === aId).at(-1);
  const scoreB = innings.filter((i) => String(i.battingTeam) === bId).at(-1);

  const rows = [
    { team: match.teamA, score: scoreA, y: 176 },
    { team: match.teamB, score: scoreB, y: 312 },
  ];

  for (const row of rows) {
    c.fillRect(104, row.y, WIDTH - 208, 110, C_SUNKEN);
    c.strokeRect(104, row.y, WIDTH - 208, 110, 2, C_BORDER);
    const nameLabel = (row.team?.name || row.team?.shortName || 'TEAM').slice(0, 16);
    c.drawText(nameLabel, 134, row.y + 34, 5, C_TEXT);
    const scoreStr = row.score
      ? `${row.score.runs}/${row.score.wickets} (${overText(row.score.legalBalls, row.score.ballsPerOver || bpo)})`
      : 'YET TO BAT';
    c.drawText(scoreStr, 710, row.y + 32, row.score ? 6 : 4, row.score ? C_TEXT : C_MUTED);
  }

  c.drawText(summarizeResult(match).slice(0, 38), 104, 476, 4, C_GREEN);

  const png = encodePng(WIDTH, HEIGHT, c.rgba);
  ogCache.set(key, png);
  if (ogCache.size > OG_CACHE_MAX) {
    ogCache.delete(ogCache.keys().next().value);
  }
  return png;
}
