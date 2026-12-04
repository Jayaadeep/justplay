// Minimal pure-JS QR Code encoder (Versions 1-6, Byte mode, ECC Level L).
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
let val = 1;
for (let i = 0; i < 255; i += 1) {
  EXP[i] = val;
  LOG[val] = i;
  val <<= 1;
  if (val & 0x100) val ^= 0x11d;
}
for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsPoly(ecLen) {
  let g = [1];
  for (let i = 0; i < ecLen; i += 1) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j += 1) {
      next[j] ^= g[j];
      next[j + 1] ^= gfMul(g[j], EXP[i]);
    }
    g = next;
  }
  return g;
}

function rsRemainder(data, ecLen) {
  const gen = rsPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const factor = res[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

// Version capacity & ECC-L tables (versions 1..6: single block except v6 = 2 blocks)
const VERSIONS = [
  null,
  { size: 21, data: 19, ec: 7, blocks: 1, align: [] },
  { size: 25, data: 34, ec: 10, blocks: 1, align: [6, 18] },
  { size: 29, data: 55, ec: 15, blocks: 1, align: [6, 22] },
  { size: 33, data: 80, ec: 20, blocks: 1, align: [6, 26] },
  { size: 37, data: 108, ec: 26, blocks: 1, align: [6, 30] },
  { size: 41, data: 136, ec: 18, blocks: 2, align: [6, 34] },
];

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text));
  const version = VERSIONS.findIndex((v) => v && bytes.length + 2 <= v.data);
  if (version < 1) return null;
  const spec = VERSIONS[version];

  const bits = [];
  const push = (num, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((num >> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, spec.data * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const pads = [0xec, 0x11];
  for (let i = 0; bits.length < spec.data * 8; i += 1) push(pads[i % 2], 8);

  const cw = new Uint8Array(spec.data);
  for (let i = 0; i < spec.data; i += 1) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | bits[i * 8 + b];
    cw[i] = byte;
  }

  let stream = [];
  if (spec.blocks === 1) {
    const ec = rsRemainder(cw, spec.ec);
    stream = [...cw, ...ec];
  } else {
    const bSize = spec.data / 2;
    const d1 = cw.slice(0, bSize);
    const d2 = cw.slice(bSize);
    const e1 = rsRemainder(d1, spec.ec);
    const e2 = rsRemainder(d2, spec.ec);
    for (let i = 0; i < bSize; i += 1) stream.push(d1[i], d2[i]);
    for (let i = 0; i < spec.ec; i += 1) stream.push(e1[i], e2[i]);
  }

  const n = spec.size;
  const grid = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  const setModule = (r, c, dark, lock = true) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    grid[r][c] = dark ? 1 : 0;
    if (lock) reserved[r][c] = 1;
  };

  const finder = (row, col) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = row + dr;
        const c = col + dc;
        if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const dark =
          dr >= 0 &&
          dr <= 6 &&
          dc >= 0 &&
          dc <= 6 &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, dark, true);
      }
    }
  };
  finder(0, 0);
  finder(0, n - 7);
  finder(n - 7, 0);

  if (spec.align.length) {
    for (const r of spec.align) {
      for (const c of spec.align) {
        if (reserved[r][c]) continue;
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setModule(r + dr, c + dc, dark, true);
          }
        }
      }
    }
  }

  for (let i = 8; i < n - 8; i += 1) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }
  setModule(n - 8, 8, true, true);

  for (let i = 0; i < 9; i += 1) {
    if (!reserved[8][i]) setModule(8, i, false, true);
    if (!reserved[i][8]) setModule(i, 8, false, true);
  }
  for (let i = n - 8; i < n; i += 1) {
    setModule(8, i, false, true);
    if (i !== n - 8) setModule(i, 8, false, true);
  }

  let bitIdx = 0;
  let dir = -1;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < n; step += 1) {
      const row = dir === -1 ? n - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue;
        const byte = stream[Math.floor(bitIdx / 8)] ?? 0;
        const raw = (byte >> (7 - (bitIdx % 8))) & 1;
        bitIdx += 1;
        const masked = raw ^ ((row + c) % 2 === 0 ? 1 : 0); // Mask 0
        setModule(row, c, Boolean(masked), false);
      }
    }
    dir = -dir;
  }

  // Format bits for ECC-L (01) + Mask 0 (000) -> 01000 masked with 101010000010010 = 111011111000100
  const fmt = 0b111011111000100;
  for (let i = 0; i < 15; i += 1) {
    const bit = Boolean((fmt >> (14 - i)) & 1);
    if (i < 6) setModule(8, i, bit, true);
    else if (i < 8) setModule(8, i + 1, bit, true);
    else setModule(n - 15 + i, 8, bit, true);

    if (i < 8) setModule(8, n - 1 - i, bit, true);
    else if (i < 9) setModule(7, 8, bit, true);
    else setModule(14 - i, 8, bit, true);
  }

  return grid;
}

export function QrCode({ value, size = 148 }) {
  const matrix = encodeQrMatrix(value);
  if (!matrix) return null;
  const n = matrix.length;
  const paths = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c] === 1) paths.push(`M${c},${r}h1v1h-1z`);
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`-2 -2 ${n + 4} ${n + 4}`}
      role="img"
      aria-label="Match QR code"
      style={{ background: '#F4F6F4', borderRadius: 12 }}
    >
      <path d={paths.join('')} fill="#0A0B0A" />
    </svg>
  );
}
