import {
  type Hex,
  type HexKey,
  hex,
  hexKey,
  hexDistance,
  hexToPixel,
  mulberry32,
  hashString,
  neighbors,
  offsetToHex,
  hexToOffset,
} from '@panzerwar/hex';
import type { TerrainKind } from './data';

export interface HexInfo {
  t: TerrainKind;
  /** 0 ground, 1 slope (~60 m), 2 hilltop (~120 m). */
  elev: 0 | 1 | 2;
  road: boolean;
  bridge: boolean;
}
export interface MapData {
  name: string;
  width: number;
  height: number;
  hexes: Record<HexKey, HexInfo>;
}

export const SECTION_W = 12;
export const SECTION_H = 8;

interface SectionStyle {
  hills: number;
  woods: number;
  towns: number;
  stream: boolean;
  swamp?: boolean;
}
const STYLES: Record<string, SectionStyle> = {
  A: { hills: 1, woods: 3, towns: 1, stream: false },
  B: { hills: 3, woods: 1, towns: 0, stream: false },
  C: { hills: 0, woods: 2, towns: 2, stream: true },
  D: { hills: 1, woods: 4, towns: 1, stream: true, swamp: true },
};

function section(letter: string): HexInfo[][] {
  const rnd = mulberry32(hashString('panzer-war-board-' + letter));
  const st = STYLES[letter] ?? STYLES['A']!;
  const g: HexInfo[][] = [];
  for (let r = 0; r < SECTION_H; r++) {
    const row: HexInfo[] = [];
    for (let c = 0; c < SECTION_W; c++) row.push({ t: 'clear', elev: 0, road: false, bridge: false });
    g.push(row);
  }
  const at = (c: number, r: number) => g[r]?.[c];
  const blob = (n: number, rad: number, f: (c: number, r: number, d: number, rad: number) => void) => {
    for (let i = 0; i < n; i++) {
      const cc = Math.floor(rnd() * SECTION_W);
      const cr = Math.floor(rnd() * SECTION_H);
      const ch = offsetToHex({ col: cc, row: cr });
      for (let r = 0; r < SECTION_H; r++)
        for (let c = 0; c < SECTION_W; c++) {
          const d = hexDistance(ch, offsetToHex({ col: c, row: r }));
          if (d <= rad) f(c, r, d, rad);
        }
    }
  };
  blob(st.hills, 2, (c, r, d, rad) => {
    const h = at(c, r)!;
    h.elev = d < rad ? 2 : Math.max(h.elev, 1) as 1 | 2;
    if (d === rad) h.elev = Math.max(h.elev, 1) as 1 | 2;
  });
  blob(st.woods, 1 + Math.floor(rnd() * 2), (c, r) => {
    at(c, r)!.t = 'woods';
  });
  if (st.swamp) blob(1, 1, (c, r) => { at(c, r)!.t = 'swamp'; });
  blob(st.towns, 1, (c, r, d) => {
    if (d <= 1 && rnd() < 0.85) { at(c, r)!.t = 'town'; at(c, r)!.elev = 0; }
  });
  // roads: E-W on row 3, N-S on col 5
  for (let c = 0; c < SECTION_W; c++) at(c, 3)!.road = true;
  for (let r = 0; r < SECTION_H; r++) at(5, r)!.road = true;
  if (st.stream) {
    let c = 8 + Math.floor(rnd() * 3);
    for (let r = 0; r < SECTION_H; r++) {
      const h = at(c, r)!;
      if (h.t !== 'town') h.t = 'stream';
      h.elev = 0;
      if (h.road) h.bridge = true;
      c = Math.max(7, Math.min(SECTION_W - 1, c + (rnd() < 0.4 ? (rnd() < 0.5 ? -1 : 1) : 0)));
      const h2 = at(c, r)!;
      if (h2.t !== 'town') h2.t = 'stream';
      h2.elev = 0;
      if (h2.road) h2.bridge = true;
    }
  }
  // roads keep to their own hexes; roads on streams are bridges, never leave swamp on road
  for (const row of g) for (const h of row) if (h.road && h.t === 'swamp') h.t = 'clear';
  return g;
}

/** Build a 2x2 geomorphic map from four section letters, e.g. "ABCD" = A B / C D. */
export function buildMap(layout: string, name = layout): MapData {
  const letters = layout.toUpperCase().padEnd(4, 'A').slice(0, 4).split('');
  const secs = letters.map(section);
  const width = SECTION_W * 2;
  const height = SECTION_H * 2;
  const hexes: Record<HexKey, HexInfo> = {};
  for (let r = 0; r < height; r++)
    for (let c = 0; c < width; c++) {
      const si = (r >= SECTION_H ? 2 : 0) + (c >= SECTION_W ? 1 : 0);
      const info = secs[si]![r % SECTION_H]![c % SECTION_W]!;
      hexes[hexKey(offsetToHex({ col: c, row: r }))] = { ...info };
    }
  return { name, width, height, hexes };
}

export function info(map: MapData, h: Hex): HexInfo | undefined {
  return map.hexes[hexKey(h)];
}
export function onMap(map: MapData, h: Hex): boolean {
  return map.hexes[hexKey(h)] !== undefined;
}
export function allHexes(map: MapData): Hex[] {
  const out: Hex[] = [];
  for (let r = 0; r < map.height; r++) for (let c = 0; c < map.width; c++) out.push(offsetToHex({ col: c, row: r }));
  return out;
}
export function hexLabel(h: Hex): string {
  const o = hexToOffset(h);
  return `${String(o.col + 1).padStart(2, '0')}${String(o.row + 1).padStart(2, '0')}`;
}
export function parseLabel(s: string): Hex {
  return offsetToHex({ col: Number(s.slice(0, 2)) - 1, row: Number(s.slice(2)) - 1 });
}
export function mapNeighbors(map: MapData, h: Hex): Hex[] {
  return neighbors(h).filter((n) => onMap(map, n));
}

// ---- Line of sight --------------------------------------------------------

const ELEV_M = [0, 60, 120] as const;
const LOW_OBSTACLE = 15;

/** Hexes strictly between a and b along the straight line between hex centres. */
export function lineBetween(a: Hex, b: Hex): Hex[] {
  const d = hexDistance(a, b);
  const pa = hexToPixel(a);
  const pb = hexToPixel(b);
  const out: Hex[] = [];
  // nudge off exact hex-edge lines (benefit of the doubt goes to the defender: see below)
  for (let i = 1; i < d; i++) {
    const t = i / d;
    const x = pa.x + (pb.x - pa.x) * t + 1e-6;
    const y = pa.y + (pb.y - pa.y) * t + 2e-6;
    const q = (2 / 3) * x;
    const r = (-1 / 3) * x + (Math.sqrt(3) / 3) * y;
    out.push(roundHex(q, r));
  }
  return out;
}
function roundHex(fq: number, fr: number): Hex {
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  if (Math.abs(q - fq) > Math.abs(r - fr) && Math.abs(q - fq) > Math.abs(s - fs)) q = -r - s;
  else if (Math.abs(r - fr) > Math.abs(s - fs)) r = -q - s;
  return hex(q + 0, r + 0);
}

/**
 * Line of sight / fire between two hexes. Terrain model: ground, slope and
 * hilltop elevations; woods and towns are low obstacles. Adjacent hexes can
 * always see each other. Units never block.
 */
export function hasLos(map: MapData, a: Hex, b: Hex): boolean {
  const d = hexDistance(a, b);
  if (d <= 1) return true;
  const ia = info(map, a);
  const ib = info(map, b);
  if (!ia || !ib) return false;
  const ha = ELEV_M[ia.elev];
  const hb = ELEV_M[ib.elev];
  const mid = lineBetween(a, b);
  const bothTop = ia.elev === 2 && ib.elev === 2;
  for (let i = 0; i < mid.length; i++) {
    const h = mid[i]!;
    const m = info(map, h);
    if (!m) return false;
    const low = m.t === 'woods' || m.t === 'town';
    const f = (i + 1) / d;
    const line = ha + (hb - ha) * f;
    const top = ELEV_M[m.elev] + (low ? LOW_OBSTACLE : 0);
    if (bothTop && !low) continue; // hilltop-to-hilltop sees over ridges
    if (top > line + 1e-9) return false;
    // shooting between elevations: a low obstacle abutting the lower end hides it
    if (low && ia.elev !== ib.elev) {
      const lower = ia.elev < ib.elev ? a : b;
      if (hexDistance(h, lower) === 1) return false;
    }
  }
  return true;
}
