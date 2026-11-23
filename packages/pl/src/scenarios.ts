import { type Hex, type HexKey, hexKey, hashString, mulberry32, offsetToHex, hexDistance } from '@panzerwar/hex';
import { unitType, type Side } from './data';
import { allHexes, buildMap, hexLabel, info, type MapData } from './map';
import { beginSegment } from './engine';
import type { GameState, Objective, Unit } from './types';

export interface Zone {
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}
export interface ForceSpec {
  units: [string, number][];
  zone: Zone;
  role: 'attack' | 'defend';
}
export interface Scenario {
  id: string;
  number: number;
  name: string;
  blurb: string;
  turns: number;
  layout: string;
  first: Side;
  allied: ForceSpec;
  german: ForceSpec;
  objectiveZone: Zone;
  objectives: number;
  objectiveVp: number;
  mines?: { side: Side; zone: Zone; count: number };
}

const W = { c0: 0, c1: 4, r0: 0, r1: 15 };
const E = { c0: 19, c1: 23, r0: 0, r1: 15 };
const N = { c0: 0, c1: 23, r0: 0, r1: 3 };
const S = { c0: 0, c1: 23, r0: 12, r1: 15 };
const CTR = { c0: 8, c1: 15, r0: 4, r1: 11 };
const EW = { c0: 15, c1: 23, r0: 2, r1: 13 };
const WW = { c0: 0, c1: 8, r0: 2, r1: 13 };
const SE = { c0: 14, c1: 23, r0: 8, r1: 15 };
const NW = { c0: 0, c1: 9, r0: 0, r1: 7 };
const NE = { c0: 14, c1: 23, r0: 0, r1: 7 };
const SW = { c0: 0, c1: 9, r0: 8, r1: 15 };

const f = (units: [string, number][], zone: Zone, role: 'attack' | 'defend'): ForceSpec => ({ units, zone, role });

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 's01', number: 1, name: 'First Contact', blurb: 'Allied armored spearhead meets a thin German screen at a crossroads village. A gentle opener: learn movement, direct fire and the CRT.',
    turns: 8, layout: 'ACAD', first: 'allied',
    allied: f([['a-m475', 4], ['a-ainf', 3], ['a-ht', 3], ['a-mtr81', 1]], W, 'attack'),
    german: f([['g-inf', 3], ['g-at75', 2], ['g-pz4', 2], ['g-mg', 1]], EW, 'defend'),
    objectiveZone: EW, objectives: 2, objectiveVp: 8,
  },
  {
    id: 's02', number: 2, name: 'Hedgerow Probe', blurb: 'Allied infantry feel their way through close country; German anti-tank guns lie in ambush in the woods.',
    turns: 9, layout: 'DADC', first: 'allied',
    allied: f([['a-inf', 6], ['a-mg', 2], ['a-m475', 2], ['a-mtr81', 2]], W, 'attack'),
    german: f([['g-inf', 4], ['g-mg', 2], ['g-at75', 2], ['g-mtr81', 1]], EW, 'defend'),
    objectiveZone: EW, objectives: 2, objectiveVp: 8,
  },
  {
    id: 's03', number: 3, name: 'Panzer Counterattack', blurb: 'The Germans attack with tanks and halftracked grenadiers against a hastily dug-in Allied infantry line.',
    turns: 8, layout: 'CABD', first: 'german',
    allied: f([['a-inf', 5], ['a-at57', 3], ['a-mg', 2], ['a-m10', 2]], EW, 'defend'),
    german: f([['g-pz4', 4], ['g-ht', 3], ['g-inf', 3], ['g-sg3', 1]], W, 'attack'),
    objectiveZone: EW, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's04', number: 4, name: 'Bridge at the Stream', blurb: 'A single bridge decides the crossing. Hold it or take it.',
    turns: 8, layout: 'CCAD', first: 'allied',
    allied: f([['a-ainf', 4], ['a-ht', 4], ['a-m5', 3], ['a-eng', 1]], W, 'attack'),
    german: f([['g-inf', 4], ['g-at37', 2], ['g-mg', 2], ['g-hetzer', 1]], CTR, 'defend'),
    objectiveZone: { c0: 10, c1: 14, r0: 3, r1: 12 }, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's05', number: 5, name: 'Tigers in the Fields', blurb: 'Two Tigers and a platoon of Panthers hold a ridge. The Allied player has numbers; the Germans have armor.',
    turns: 10, layout: 'BBAD', first: 'allied',
    allied: f([['a-m476', 3], ['a-m475', 5], ['a-m10', 2], ['a-ainf', 3], ['a-ht', 3]], W, 'attack'),
    german: f([['g-pz6', 2], ['g-pz5', 2], ['g-inf', 3], ['g-at88', 1]], EW, 'defend'),
    objectiveZone: EW, objectives: 3, objectiveVp: 8,
  },
  {
    id: 's06', number: 6, name: 'Night of the Mortars', blurb: 'Heavy mortars and artillery duel with secret indirect-fire orders while infantry fight for the village.',
    turns: 10, layout: 'ADCA', first: 'german',
    allied: f([['a-inf', 5], ['a-mtr107', 2], ['a-mtr81', 2], ['a-mg', 2], ['a-how105', 1]], WW, 'defend'),
    german: f([['g-inf', 6], ['g-mtr120', 2], ['g-mtr81', 2], ['g-mg', 2], ['g-eng', 1]], E, 'attack'),
    objectiveZone: WW, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's07', number: 7, name: 'Race for the Crossroads', blurb: 'Both sides rush mobile forces toward the central crossroads. First to hold it wins the day.',
    turns: 8, layout: 'ACAC', first: 'allied',
    allied: f([['a-m5', 3], ['a-m24', 2], ['a-ht', 4], ['a-ainf', 4]], SW, 'attack'),
    german: f([['g-pz4', 3], ['g-ht', 4], ['g-inf', 4], ['g-quad', 1]], NE, 'attack'),
    objectiveZone: CTR, objectives: 2, objectiveVp: 12,
  },
  {
    id: 's08', number: 8, name: 'Hold the Heights', blurb: 'German grenadiers dig in on hills with 75mm AT guns against an Allied brigade attack.',
    turns: 10, layout: 'BBBA', first: 'allied',
    allied: f([['a-inf', 6], ['a-m475', 3], ['a-mtr81', 2], ['a-eng', 1], ['a-mg', 2]], S, 'attack'),
    german: f([['g-inf', 4], ['g-at75', 2], ['g-mg', 2], ['g-mtr81', 2], ['g-eng', 1]], { c0: 0, c1: 23, r0: 1, r1: 6 }, 'defend'),
    objectiveZone: { c0: 0, c1: 23, r0: 1, r1: 6 }, objectives: 3, objectiveVp: 8,
  },
  {
    id: 's09', number: 9, name: 'Tank Destroyer Ambush', blurb: 'M10 and M36 tank destroyers ambush a German armored column on the road.',
    turns: 8, layout: 'AAAD', first: 'german',
    allied: f([['a-m10', 3], ['a-m36', 1], ['a-ainf', 3], ['a-at57', 2]], EW, 'defend'),
    german: f([['g-pz4', 4], ['g-ht', 4], ['g-inf', 4], ['g-sg3', 2]], W, 'attack'),
    objectiveZone: EW, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's10', number: 10, name: 'Village Fight', blurb: 'Street fighting for a large town: close assault and engineers matter more than guns.',
    turns: 9, layout: 'CCCC', first: 'allied',
    allied: f([['a-inf', 5], ['a-eng', 2], ['a-ht', 3], ['a-m4105', 2], ['a-mg', 2]], W, 'attack'),
    german: f([['g-inf', 5], ['g-eng', 1], ['g-mg', 3], ['g-at37', 2], ['g-hetzer', 1]], CTR, 'defend'),
    objectiveZone: CTR, objectives: 3, objectiveVp: 8,
  },
  {
    id: 's11', number: 11, name: 'Breakout', blurb: 'Surrounded Germans try to break through a thin Allied line to reach the east edge.',
    turns: 9, layout: 'ABDA', first: 'german',
    allied: f([['a-inf', 4], ['a-at57', 2], ['a-mg', 2], ['a-m475', 2]], E, 'defend'),
    german: f([['g-pz5', 2], ['g-pz4', 3], ['g-ht', 4], ['g-inf', 4]], W, 'attack'),
    objectiveZone: E, objectives: 3, objectiveVp: 8,
  },
  {
    id: 's12', number: 12, name: 'Assault Guns Forward', blurb: 'Allied assault guns and infantry crack a German hedgehog of anti-tank guns.',
    turns: 9, layout: 'DDAC', first: 'allied',
    allied: f([['a-m4105', 3], ['a-ainf', 4], ['a-ht', 4], ['a-mtr81', 2]], W, 'attack'),
    german: f([['g-at75', 3], ['g-at88', 1], ['g-inf', 4], ['g-mg', 2], ['g-sg3', 1]], EW, 'defend'),
    objectiveZone: EW, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's13', number: 13, name: 'Kampfgruppe Peiper', blurb: 'A powerful German kampfgruppe drives west along the road; thin Allied outposts try to delay it.',
    turns: 10, layout: 'ADAC', first: 'german',
    allied: f([['a-at57', 3], ['a-inf', 4], ['a-m10', 1], ['a-mtr81', 1], ['a-truck', 2]], WW, 'defend'),
    german: f([['g-pz6', 1], ['g-pz5', 2], ['g-pz4', 3], ['g-ht', 4], ['g-inf', 4]], E, 'attack'),
    objectiveZone: WW, objectives: 3, objectiveVp: 8,
  },
  {
    id: 's14', number: 14, name: 'The Last Reserve', blurb: 'Allied tanks arrive piecemeal against dug-in German anti-tank guns and a few tanks.',
    turns: 8, layout: 'BADB', first: 'allied',
    allied: f([['a-m476', 3], ['a-m24', 2], ['a-m5', 2], ['a-ht', 2], ['a-inf', 3]], S, 'attack'),
    german: f([['g-at88', 2], ['g-at75', 2], ['g-pz4', 2], ['g-inf', 3]], { c0: 0, c1: 23, r0: 0, r1: 6 }, 'defend'),
    objectiveZone: { c0: 0, c1: 23, r0: 0, r1: 6 }, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's15', number: 15, name: 'Minefield Barrier', blurb: 'German minefields guard the approach. Engineers must clear the way — or drive through the cost.',
    turns: 10, layout: 'CADC', first: 'allied',
    allied: f([['a-eng', 2], ['a-ainf', 4], ['a-ht', 4], ['a-m475', 4]], W, 'attack'),
    german: f([['g-inf', 4], ['g-at75', 2], ['g-mg', 2], ['g-hetzer', 2]], EW, 'defend'),
    objectiveZone: EW, objectives: 2, objectiveVp: 10,
    mines: { side: 'german', zone: { c0: 10, c1: 16, r0: 1, r1: 14 }, count: 10 },
  },
  {
    id: 's16', number: 16, name: 'Artillery Spotters', blurb: 'Howitzers and spotters decide this fight. Place your observers well and write orders for the next turn.',
    turns: 10, layout: 'ABAB', first: 'german',
    allied: f([['a-how105', 2], ['a-25pdr', 2], ['a-inf', 4], ['a-m10', 1], ['a-mg', 2], ['a-ht', 2]], WW, 'defend'),
    german: f([['g-how105', 2], ['g-wesp', 2], ['g-inf', 5], ['g-pz4', 2], ['g-mg', 1]], E, 'attack'),
    objectiveZone: CTR, objectives: 2, objectiveVp: 10,
  },
  {
    id: 's17', number: 17, name: 'Panther Spearhead', blurb: 'Panthers and Tigers lead an armored thrust; the Allies hold with Achilles tank destroyers.',
    turns: 9, layout: 'ADBC', first: 'german',
    allied: f([['a-achl', 2], ['a-m36', 1], ['a-m476', 2], ['a-ainf', 3], ['a-at17', 1]], EW, 'defend'),
    german: f([['g-pz6', 2], ['g-pz5', 3], ['g-ht', 3], ['g-inf', 3]], W, 'attack'),
    objectiveZone: EW, objectives: 2, objectiveVp: 12,
  },
  {
    id: 's18', number: 18, name: 'Supply Column', blurb: 'A German truck convoy must run a gauntlet of Allied armor to reach the east.',
    turns: 9, layout: 'AACA', first: 'allied',
    allied: f([['a-m5', 3], ['a-m4105', 1], ['a-ht', 3], ['a-ainf', 2]], { c0: 8, c1: 18, r0: 0, r1: 15 }, 'attack'),
    german: f([['g-truck', 6], ['g-inf', 4], ['g-quad', 1], ['g-sg3', 2]], W, 'attack'),
    objectiveZone: E, objectives: 3, objectiveVp: 6,
  },
  {
    id: 's19', number: 19, name: 'Combined Arms', blurb: 'Everything on the table: infantry, guns, mortars, tanks and artillery on both sides. The full game.',
    turns: 12, layout: 'ABCD', first: 'allied',
    allied: f([['a-m475', 3], ['a-m476', 2], ['a-inf', 4], ['a-ainf', 3], ['a-ht', 4], ['a-mtr81', 2], ['a-how105', 1], ['a-eng', 1], ['a-mg', 2], ['a-m10', 2]], W, 'attack'),
    german: f([['g-pz4', 3], ['g-pz5', 2], ['g-inf', 5], ['g-eng', 1], ['g-mg', 2], ['g-at75', 2], ['g-mtr81', 2], ['g-sg3', 1], ['g-how105', 1]], EW, 'defend'),
    objectiveZone: EW, objectives: 4, objectiveVp: 8,
  },
  {
    id: 's20', number: 20, name: 'Götterdämmerung', blurb: 'The last stand: heavily outnumbered Germans with everything they have left hold the town against a massive Allied assault.',
    turns: 12, layout: 'CBCA', first: 'allied',
    allied: f([['a-m475', 6], ['a-m476', 3], ['a-ainf', 5], ['a-ht', 5], ['a-eng', 2], ['a-mtr107', 2], ['a-m4105', 2]], W, 'attack'),
    german: f([['g-pz6', 1], ['g-pz4', 2], ['g-hetzer', 2], ['g-at88', 2], ['g-inf', 6], ['g-eng', 2], ['g-mg', 3], ['g-mtr120', 2]], EW, 'defend'),
    objectiveZone: EW, objectives: 4, objectiveVp: 10,
  },
];

export function scenarioById(id: string): Scenario {
  const s = SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error('unknown scenario ' + id);
  return s;
}

function zoneHexes(map: MapData, z: Zone): Hex[] {
  return allHexes(map).filter((h) => {
    const o = { col: h.q, row: h.r + (h.q + (h.q & 1)) / 2 };
    return o.col >= z.c0 && o.col <= z.c1 && o.row >= z.r0 && o.row <= z.r1;
  });
}

function coverScore(map: MapData, h: Hex): number {
  const i = info(map, h)!;
  return (i.t === 'town' ? 3 : i.t === 'woods' ? 2 : 0) + i.elev;
}

export function newGame(scenarioId: string, seed = 1): GameState {
  const sc = scenarioById(scenarioId);
  const map = buildMap(sc.layout, `${sc.name} (${sc.layout})`);
  const rnd = mulberry32(hashString(sc.id) ^ seed);
  const units: Unit[] = [];
  let nextId = 1;
  const occupied = new Map<HexKey, number>();
  const place = (side: Side, spec: ForceSpec) => {
    const hexes = zoneHexes(map, spec.zone);
    for (const [typeId, count] of spec.units) {
      const t = unitType(typeId);
      for (let n = 0; n < count; n++) {
        const cands = hexes
          .filter((h) => {
            const i = info(map, h)!;
            if (t.vehicle && (i.t === 'stream' || i.t === 'swamp') && !i.bridge) return false;
            return (occupied.get(hexKey(h)) ?? 0) < 2;
          })
          .map((h) => ({ h, sc: (spec.role === 'defend' && !t.vehicle ? coverScore(map, h) : 0) + rnd() * 3 - (occupied.get(hexKey(h)) ?? 0) * 2.5 }))
          .sort((a, b) => b.sc - a.sc);
        const h = cands[0]!.h;
        occupied.set(hexKey(h), (occupied.get(hexKey(h)) ?? 0) + 1);
        units.push({ id: `${side[0]}${nextId++}`, side, type: typeId, hex: h, dispersed: false, fired: false, moved: false, rode: false, mp: t.ma, spotted: false });
      }
    }
  };
  place('allied', sc.allied);
  place('german', sc.german);
  // objectives: towns first (nearest centre of the objective zone), else open hexes
  const oz = zoneHexes(map, sc.objectiveZone);
  const centre = oz.reduce((a, h) => ({ q: a.q + h.q / oz.length, r: a.r + h.r / oz.length }), { q: 0, r: 0 });
  const ranked = oz
    .filter((h) => info(map, h)!.t !== 'stream' && info(map, h)!.t !== 'swamp')
    .map((h) => ({ h, sc: (info(map, h)!.t === 'town' ? -4 : info(map, h)!.road ? -1 : 0) + Math.hypot(h.q - centre.q, h.r - centre.r) + rnd() }))
    .sort((a, b) => a.sc - b.sc);
  const objectives: Objective[] = [];
  const defender: Side | null = sc.allied.role === 'defend' ? 'allied' : sc.german.role === 'defend' ? 'german' : null;
  for (const c of ranked) {
    if (objectives.length >= sc.objectives) break;
    if (objectives.some((o) => hexDistance(parse(o.hex), c.h) < 3)) continue;
    objectives.push({ hex: hexKey(c.h), vp: sc.objectiveVp, owner: defender });
  }
  const mines: Record<HexKey, Side> = {};
  if (sc.mines) {
    const mh = zoneHexes(map, sc.mines.zone).filter((h) => !['town', 'stream', 'swamp'].includes(info(map, h)!.t) && !objectives.some((o) => o.hex === hexKey(h)) && !occupied.has(hexKey(h)));
    for (let i = 0; i < sc.mines.count && mh.length; i++) {
      const j = Math.floor(rnd() * mh.length);
      mines[hexKey(mh[j]!)] = sc.mines.side;
      mh.splice(j, 1);
    }
  }
  const s: GameState = {
    scenarioId: sc.id,
    name: sc.name,
    turn: 1,
    maxTurns: sc.turns,
    first: sc.first,
    active: sc.first,
    phase: 'combat',
    map,
    units,
    wrecks: {},
    mines,
    objectives,
    orders: { allied: [], german: [] },
    pending: { allied: [], german: [] },
    assaulted: [],
    vp: { allied: 0, german: 0 },
    roles: { allied: sc.allied.role, german: sc.german.role },
    rng: (hashString(sc.id) ^ (seed * 2654435761)) >>> 0,
    log: [],
    winner: null,
    nextId,
  };
  s.log.push({ kind: 'turn', side: sc.first, text: `${sc.name}: ${sc.blurb}` });
  s.log.push({ kind: 'turn', side: sc.first, text: '— Turn 1 —' });
  beginSegment(s, sc.first, (e) => s.log.push(e));
  return s;
}
function parse(k: string): Hex {
  const [q, r] = k.split(',').map(Number);
  return { q: q!, r: r! };
}
export { hexLabel, offsetToHex };
