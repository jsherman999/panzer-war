/**
 * Rules data for Panzer War (after the Panzer Leader tables).
 * Unit factors are reconstructed from the Unit Function Table; the counter
 * art (which carries the printed factors) is not machine readable, so the
 * numbers are tuned to the worked examples in the rulebook (Hetzer 12 AS,
 * M4/75 DS 9, engineer DS 10, 120mm mortar 15 AS...).
 */
export type Side = 'allied' | 'german';
export type WeaponClass = 'I' | 'A' | 'H' | 'M';
export type Cat = 'infantry' | 'engineer' | 'mg' | 'gun' | 'mortar' | 'arty' | 'spa' | 'carrier' | 'halftrack' | 'assault' | 'td' | 'tank' | 'aa';

export interface UnitType {
  id: string;
  side: Side;
  name: string;
  cat: Cat;
  /** Weapon class; `(H)` indirect capable howitzers are H with `indirect`. */
  weapon: WeaponClass;
  indirect: boolean;
  as: number;
  ds: number;
  range: number;
  /** Infantry asterisk: may fire to twice range at half strength. */
  star: boolean;
  ma: number;
  vehicle: boolean;
  armored: boolean;
  /** "C" class: may carry one non-vehicular unit. */
  carrier: boolean;
  /** Can be carried. */
  passenger: boolean;
  /** Overrun capability: 'any' | 'na' (non-armored only) | none. */
  overrun: 'any' | 'na' | 'none';
  cat_assault: boolean;
  /** 20mm light AA-capable gun (normal AS only at range <= 6). */
  light?: boolean;
  /** Victory points when destroyed. */
  vp: number;
  /** Heavy guns (88mm+) need whole MA to load/unload. */
  heavy?: boolean;
}

function u(p: Partial<UnitType> & Pick<UnitType, 'id' | 'side' | 'name' | 'cat' | 'weapon' | 'as' | 'ds' | 'range' | 'ma'>): UnitType {
  const veh = ['spa', 'carrier', 'halftrack', 'assault', 'td', 'tank', 'aa'].includes(p.cat);
  const armored = ['spa', 'halftrack', 'assault', 'td', 'tank'].includes(p.cat);
  return {
    indirect: false,
    star: false,
    vehicle: veh,
    armored,
    carrier: p.cat === 'carrier' || p.cat === 'halftrack',
    passenger: ['infantry', 'engineer', 'mg', 'gun', 'mortar'].includes(p.cat),
    overrun: ['tank', 'assault', 'td'].includes(p.cat) ? 'any' : p.cat === 'halftrack' ? 'na' : 'none',
    cat_assault: ['infantry', 'engineer'].includes(p.cat),
    vp: Math.max(1, Math.round((p.as + p.ds) / 4)),
    ...p,
  } as UnitType;
}

const T: UnitType[] = [
  // ---- German ----
  u({ id: 'g-inf', side: 'german', name: 'Infantry', cat: 'infantry', weapon: 'I', as: 8, ds: 8, range: 2, star: true, ma: 4 }),
  u({ id: 'g-eng', side: 'german', name: 'Engineer', cat: 'engineer', weapon: 'I', as: 8, ds: 10, range: 2, star: true, ma: 4 }),
  u({ id: 'g-mg', side: 'german', name: 'MG-42 Team', cat: 'mg', weapon: 'I', as: 10, ds: 4, range: 4, ma: 3 }),
  u({ id: 'g-mtr81', side: 'german', name: '81mm Mortar', cat: 'mortar', weapon: 'M', indirect: true, as: 8, ds: 3, range: 9, ma: 2 }),
  u({ id: 'g-mtr120', side: 'german', name: '120mm Mortar', cat: 'mortar', weapon: 'M', indirect: true, as: 15, ds: 6, range: 18, ma: 2, heavy: true }),
  u({ id: 'g-at37', side: 'german', name: '37mm AT Gun', cat: 'gun', weapon: 'A', as: 6, ds: 3, range: 8, ma: 2 }),
  u({ id: 'g-at75', side: 'german', name: '75mm PaK 40', cat: 'gun', weapon: 'A', as: 16, ds: 4, range: 14, ma: 2 }),
  u({ id: 'g-at88', side: 'german', name: '88mm PaK 43', cat: 'gun', weapon: 'A', as: 24, ds: 5, range: 20, ma: 2, heavy: true }),
  u({ id: 'g-how105', side: 'german', name: '105mm leFH', cat: 'arty', weapon: 'H', indirect: true, as: 20, ds: 4, range: 30, ma: 2, heavy: true }),
  u({ id: 'g-truck', side: 'german', name: 'Truck', cat: 'carrier', weapon: 'I', as: 0, ds: 2, range: 0, ma: 14 }),
  u({ id: 'g-ht', side: 'german', name: 'SdKfz 251 Halftrack', cat: 'halftrack', weapon: 'I', as: 6, ds: 5, range: 4, ma: 12 }),
  u({ id: 'g-quad', side: 'german', name: 'Quad 20mm Flak', cat: 'aa', weapon: 'A', as: 8, ds: 3, range: 12, ma: 10, light: true }),
  u({ id: 'g-sg3', side: 'german', name: 'StuG III', cat: 'assault', weapon: 'A', as: 12, ds: 11, range: 12, ma: 10 }),
  u({ id: 'g-hetzer', side: 'german', name: 'Hetzer', cat: 'td', weapon: 'A', as: 12, ds: 12, range: 12, ma: 10 }),
  u({ id: 'g-pz4', side: 'german', name: 'Panzer IV', cat: 'tank', weapon: 'A', as: 14, ds: 10, range: 12, ma: 12 }),
  u({ id: 'g-pz5', side: 'german', name: 'Panther', cat: 'tank', weapon: 'A', as: 20, ds: 14, range: 18, ma: 12 }),
  u({ id: 'g-pz6', side: 'german', name: 'Tiger I', cat: 'tank', weapon: 'A', as: 24, ds: 16, range: 20, ma: 8 }),
  u({ id: 'g-wesp', side: 'german', name: 'Wespe SPA', cat: 'spa', weapon: 'H', indirect: true, as: 20, ds: 4, range: 30, ma: 10, overrun: 'none' }),
  // ---- Allied ----
  u({ id: 'a-inf', side: 'allied', name: 'Rifle Platoon', cat: 'infantry', weapon: 'I', as: 8, ds: 6, range: 2, star: true, ma: 4 }),
  u({ id: 'a-ainf', side: 'allied', name: 'Armored Infantry', cat: 'infantry', weapon: 'I', as: 8, ds: 7, range: 2, star: true, ma: 4 }),
  u({ id: 'a-eng', side: 'allied', name: 'Engineer', cat: 'engineer', weapon: 'I', as: 8, ds: 10, range: 2, star: true, ma: 4 }),
  u({ id: 'a-mg', side: 'allied', name: 'MG Team', cat: 'mg', weapon: 'I', as: 8, ds: 4, range: 4, ma: 3, cat_assault: false }),
  u({ id: 'a-mtr81', side: 'allied', name: '81mm Mortar', cat: 'mortar', weapon: 'M', indirect: true, as: 8, ds: 3, range: 9, ma: 2 }),
  u({ id: 'a-mtr107', side: 'allied', name: '4.2in Mortar', cat: 'mortar', weapon: 'M', indirect: true, as: 15, ds: 6, range: 18, ma: 2, heavy: true }),
  u({ id: 'a-at57', side: 'allied', name: '57mm AT Gun', cat: 'gun', weapon: 'A', as: 10, ds: 4, range: 10, ma: 2 }),
  u({ id: 'a-at17', side: 'allied', name: '17-pdr AT Gun', cat: 'gun', weapon: 'A', as: 22, ds: 5, range: 18, ma: 2, heavy: true }),
  u({ id: 'a-how105', side: 'allied', name: '105mm Howitzer', cat: 'arty', weapon: 'H', indirect: true, as: 20, ds: 4, range: 30, ma: 2, heavy: true }),
  u({ id: 'a-25pdr', side: 'allied', name: '25-pdr Gun', cat: 'arty', weapon: 'H', indirect: true, as: 22, ds: 4, range: 35, ma: 2, heavy: true }),
  u({ id: 'a-truck', side: 'allied', name: 'Truck', cat: 'carrier', weapon: 'I', as: 0, ds: 2, range: 0, ma: 14 }),
  u({ id: 'a-ht', side: 'allied', name: 'M3 Halftrack', cat: 'halftrack', weapon: 'I', as: 6, ds: 5, range: 4, ma: 12 }),
  u({ id: 'a-m5', side: 'allied', name: 'M5 Stuart', cat: 'tank', weapon: 'A', as: 6, ds: 5, range: 8, ma: 14 }),
  u({ id: 'a-m24', side: 'allied', name: 'M24 Chaffee', cat: 'tank', weapon: 'A', as: 10, ds: 6, range: 12, ma: 14 }),
  u({ id: 'a-crom', side: 'allied', name: 'Cromwell', cat: 'tank', weapon: 'A', as: 12, ds: 8, range: 12, ma: 12 }),
  u({ id: 'a-m475', side: 'allied', name: 'M4 Sherman (75)', cat: 'tank', weapon: 'A', as: 12, ds: 9, range: 12, ma: 12 }),
  u({ id: 'a-m476', side: 'allied', name: 'M4A3E8 Sherman (76)', cat: 'tank', weapon: 'A', as: 16, ds: 9, range: 14, ma: 12 }),
  u({ id: 'a-m4105', side: 'allied', name: 'M4/105 Assault Gun', cat: 'assault', weapon: 'H', as: 16, ds: 9, range: 12, ma: 12 }),
  u({ id: 'a-m10', side: 'allied', name: 'M10 Wolverine', cat: 'td', weapon: 'A', as: 14, ds: 6, range: 14, ma: 12 }),
  u({ id: 'a-achl', side: 'allied', name: 'Achilles', cat: 'td', weapon: 'A', as: 20, ds: 6, range: 18, ma: 12 }),
  u({ id: 'a-m36', side: 'allied', name: 'M36 Jackson', cat: 'td', weapon: 'A', as: 22, ds: 7, range: 20, ma: 12 }),
  u({ id: 'a-m7', side: 'allied', name: 'M7 Priest SPA', cat: 'spa', weapon: 'H', indirect: true, as: 20, ds: 4, range: 30, ma: 10, overrun: 'none' }),
];

export const UNIT_TYPES: Readonly<Record<string, UnitType>> = Object.fromEntries(T.map((t) => [t.id, t]));
export const UNIT_LIST: readonly UnitType[] = T;
export function unitType(id: string): UnitType {
  const t = UNIT_TYPES[id];
  if (!t) throw new Error(`unknown unit type ${id}`);
  return t;
}

// ---- Terrain ------------------------------------------------------------

export type TerrainKind = 'clear' | 'woods' | 'town' | 'stream' | 'swamp';
export interface TerrainInfo {
  name: string;
  /** Entry cost for non-vehicular units / vehicles; Infinity = prohibited. */
  foot: number;
  veh: number;
  /** Modifier added to the defender-side die roll (positive helps defender). */
  dieMod: number;
  /** Counts as obstacle to line of sight. */
  blocks: boolean;
}
export const TERRAIN: Readonly<Record<TerrainKind, TerrainInfo>> = {
  clear: { name: 'Clear', foot: 1, veh: 1, dieMod: 0, blocks: false },
  woods: { name: 'Woods', foot: 2, veh: 3, dieMod: 1, blocks: true },
  town: { name: 'Town', foot: 1, veh: 2, dieMod: 1, blocks: true },
  stream: { name: 'Stream', foot: 1, veh: Infinity, dieMod: 0, blocks: false },
  swamp: { name: 'Swamp', foot: 3, veh: Infinity, dieMod: 1, blocks: false },
};

// ---- Combat Results Table -----------------------------------------------

export type CrtResult = 'N' | 'D' | 'X';
/** Odds columns 1-2, 1-1, 2-1 ... 6-1. Rows are die rolls 1..6. */
export const ODDS_COLUMNS = ['1-2', '1-1', '2-1', '3-1', '4-1', '5-1', '6-1'] as const;
export const CRT: readonly (readonly CrtResult[])[] = [
  ['N', 'N', 'N', 'N', 'N', 'D'],
  ['N', 'N', 'N', 'N', 'D', 'D'],
  ['N', 'N', 'D', 'D', 'D', 'X'],
  ['N', 'D', 'D', 'D', 'X', 'X'],
  ['D', 'D', 'D', 'X', 'X', 'X'],
  ['D', 'D', 'X', 'X', 'X', 'X'],
  ['D', 'X', 'X', 'X', 'X', 'X'],
];

/** Column index for an attack:defense ratio (rounded down in defender's favour), or -1 if below 1-2. */
export function oddsColumn(as: number, ds: number): number {
  if (ds <= 0) return 6;
  const r = as / ds;
  if (r < 0.5) return -1;
  if (r < 1) return 0;
  return Math.min(6, Math.floor(r));
}
export function crtLookup(col: number, modifiedRoll: number): CrtResult {
  const c = Math.max(0, Math.min(6, col));
  const row = CRT[c] as readonly CrtResult[];
  const base = row[Math.max(1, Math.min(6, modifiedRoll)) - 1] as CrtResult;
  if (modifiedRoll >= 1) return base;
  // rolls below 1 (overrun / CAT) are one step better for the attacker
  return base === 'N' ? 'D' : 'X';
}
