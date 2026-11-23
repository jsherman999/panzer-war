import {
  type Hex,
  type HexKey,
  type Direction,
  hexKey,
  hexDistance,
  hexEquals,
  directionTo,
  neighbor,
  neighbors,
  isAdjacent,
  oppositeDir,
} from '@panzerwar/hex';
import { CRT, TERRAIN, crtLookup, oddsColumn, ODDS_COLUMNS, unitType, type CrtResult, type Side, type UnitType } from './data';
import { hasLos, info, onMap, hexLabel, type HexInfo } from './map';
import type { Action, GameEvent, GameState, Phase, Result, Unit } from './types';

export const other = (s: Side): Side => (s === 'allied' ? 'german' : 'allied');

// ---- dice -----------------------------------------------------------------
export function rollDie(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const f = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return 1 + Math.floor(f * 6);
}

// ---- queries --------------------------------------------------------------
export const T = (u: Unit): UnitType => unitType(u.type);
export function getUnit(s: GameState, id: string): Unit | undefined {
  return s.units.find((u) => u.id === id);
}
/** Units physically in a hex (excludes passengers). */
export function unitsAt(s: GameState, h: Hex): Unit[] {
  return s.units.filter((u) => !u.loadedOn && hexEquals(u.hex, h));
}
export function cargoOf(s: GameState, carrierId: string): Unit | undefined {
  return s.units.find((u) => u.loadedOn === carrierId);
}
export function stackCount(s: GameState, h: Hex): number {
  return unitsAt(s, h).length + (s.wrecks[hexKey(h)] ?? 0);
}
export function enemiesAt(s: GameState, h: Hex, side: Side): Unit[] {
  return unitsAt(s, h).filter((u) => u.side !== side);
}
export function hexInfo(s: GameState, h: Hex): HexInfo {
  const i = info(s.map, h);
  if (!i) throw new Error('off map ' + hexKey(h));
  return i;
}
export function effectiveDS(s: GameState, u: Unit): number {
  const t = T(u);
  if (t.cat === 'carrier' && cargoOf(s, u.id)) return 1;
  return t.ds;
}
export function isArmored(u: Unit): boolean {
  return T(u).armored;
}

function log(s: GameState, e: GameEvent): GameEvent {
  s.log.push(e);
  if (s.log.length > 600) s.log.splice(0, s.log.length - 600);
  return e;
}

// ---- movement ---------------------------------------------------------------
export function entryCost(s: GameState, u: Unit, from: Hex, to: Hex, roadOk = true): number {
  const t = T(u);
  const ti = hexInfo(s, to);
  const fi = hexInfo(s, from);
  const terr = TERRAIN[ti.t];
  let cost = t.vehicle ? terr.veh : terr.foot;
  if (ti.bridge) cost = 1;
  if (ti.elev === 1) cost = Math.max(cost, 2);
  if (ti.elev === 2) cost = Math.max(cost, 3);
  if (roadOk && ti.road && fi.road) {
    const wrecks = s.wrecks[hexKey(to)] ?? 0;
    const others = unitsAt(s, to).length;
    const mines = s.mines[hexKey(to)] !== undefined;
    if (others + wrecks <= 2 && wrecks < 3 && !mines) cost = 0.5;
  }
  return cost;
}
export function canEnter(s: GameState, u: Unit, to: Hex): boolean {
  const ti = info(s.map, to);
  if (!ti) return false;
  const t = T(u);
  if (t.vehicle && (ti.t === 'stream' || ti.t === 'swamp') && !ti.bridge) return false;
  if (!t.vehicle && ti.t === 'swamp' && false) return false;
  return true;
}

export interface Reach {
  cost: number;
  path: Hex[];
}
/** Reachable hexes with cheapest paths (stream crossings by infantry are shown but need a die roll). */
export function reachable(s: GameState, u: Unit): Map<HexKey, Reach> {
  const out = new Map<HexKey, Reach>();
  if (!canMove(s, u)) return out;
  const start = hexKey(u.hex);
  const best = new Map<HexKey, Reach>([[start, { cost: 0, path: [] }]]);
  const frontier: HexKey[] = [start];
  const stopAt = (k: HexKey) => k !== start && (s.mines[k] !== undefined || hexInfo(s, keyHex(k)).t === 'stream' && !T(u).vehicle && false);
  while (frontier.length) {
    frontier.sort((a, b) => best.get(a)!.cost - best.get(b)!.cost);
    const k = frontier.shift()!;
    const cur = best.get(k)!;
    const h = keyHex(k);
    if (stopAt(k)) continue;
    for (const n of neighbors(h)) {
      if (!onMap(s.map, n)) continue;
      if (!canEnter(s, u, n)) continue;
      if (enemiesAt(s, n, u.side).length) continue;
      if (stackCount(s, n) >= 4) continue; // may not enter or pass
      let c = entryCost(s, u, h, n);
      const nk = hexKey(n);
      let total = cur.cost + c;
      if (total > u.mp + 1e-9) {
        // MA 1 units may always move one hex; otherwise any unit with full mp may take the first hex
        if (!(cur.cost === 0 && T(u).ma === 1 && u.mp >= 1)) continue;
        total = u.mp;
      }
      const prev = best.get(nk);
      if (!prev || prev.cost > total + 1e-9) {
        best.set(nk, { cost: total, path: [...cur.path, n] });
        frontier.push(nk);
      }
    }
  }
  for (const [k, r] of best) {
    if (k === start) continue;
    const h = keyHex(k);
    if (stackCount(s, h) >= 4) continue;
    out.set(k, r);
  }
  return out;
}
export function keyHex(k: HexKey): Hex {
  const [q, r] = k.split(',').map(Number);
  return { q: q!, r: r! };
}
export function canMove(s: GameState, u: Unit): boolean {
  if (u.loadedOn || u.dispersed || u.fired || u.mp <= 0) return false;
  if (s.orders[u.side].some((o) => o.unitIds.includes(u.id)) || s.pending[u.side].some((o) => o.unitIds.includes(u.id))) return false;
  return true;
}

// ---- weapons effectiveness / odds -------------------------------------------
export type TargetClass = 'armored' | 'soft';
export function targetClassFor(s: GameState, targets: Unit[], attacker: UnitType | null): TargetClass {
  if (!targets.length) return 'soft';
  const town = hexInfo(s, targets[0]!.hex).t === 'town';
  if (town) return 'armored';
  const arm = targets.filter((t) => T(t).armored).length;
  const soft = targets.length - arm;
  if (arm > soft) return 'armored';
  if (soft > arm) return 'soft';
  void attacker;
  return 'tie' as unknown as TargetClass; // resolved per attacker by caller
}

export interface FireCalc {
  ok: boolean;
  reason?: string;
  as: number;
  note: string;
  range: number;
}
/** Effective direct-fire AS of one attacker against a target hex group. */
export function directAS(s: GameState, a: Unit, target: Hex, targets: Unit[]): FireCalc {
  const t = T(a);
  const range = hexDistance(a.hex, target);
  const fail = (reason: string): FireCalc => ({ ok: false, reason, as: 0, note: '', range });
  if (a.dispersed) return fail('dispersed');
  if (a.fired) return fail('already fired');
  if (a.loadedOn && t.cat !== 'halftrack') return fail('loaded');
  if (t.as <= 0) return fail('no weapon');
  const maxR = t.star ? t.range * 2 : t.range;
  if (range > maxR || range < 1) return fail('out of range');
  const ai = hexInfo(s, a.hex);
  if (ai.t === 'stream' && !ai.bridge) return fail('in stream');
  const ti = hexInfo(s, target);
  if (ti.t === 'stream' && !ti.bridge && range > 1 && ai.elev <= ti.elev) return fail('target in stream');
  if (!hasLos(s.map, a.hex, target)) return fail('no line of sight');
  // spotting
  if ((ti.t === 'woods' || ti.t === 'town') && range > 1 && !isSpotted(s, a.side, target)) return fail('target not spotted');
  const armoredA = classOf(s, targets, t, true);
  const armored = armoredA;
  let as = t.as;
  const notes: string[] = [];
  if (t.star && range > t.range) {
    as /= 2;
    notes.push('long range ½');
  }
  const half = Math.floor(t.range / 2);
  if (t.weapon === 'I') {
    if (armored) return fail('I-class cannot hit armor (use close assault)');
  } else if (t.weapon === 'A') {
    if (armored) {
      if (t.light) {
        if (range > 6) {
          as /= 2;
          notes.push('20mm >6 hexes ½');
        }
      } else if (range <= half) {
        as *= 2;
        notes.push('half range ×2');
      }
    } else {
      as /= 2;
      notes.push('AP vs soft ½');
    }
  } else {
    if (armored && !(t.weapon === 'H' && range <= 6)) {
      as /= 2;
      notes.push('HE vs armor ½');
    }
  }
  if (ti.elev > 0) {
    let exempt = false;
    if (ti.elev === 2 && ai.elev === 2) exempt = true;
    if (ti.elev === 1 && range === 1) exempt = true;
    if (!exempt) {
      as /= 2;
      notes.push('high ground ½');
    }
  }
  return { ok: true, as, note: notes.join(', '), range };
}
function classOf(s: GameState, targets: Unit[], attacker: UnitType, unfavourable: boolean): boolean {
  if (!targets.length) return false;
  if (hexInfo(s, targets[0]!.hex).t === 'town') return true;
  const arm = targets.filter((t) => T(t).armored).length;
  const soft = targets.length - arm;
  if (arm !== soft) return arm > soft;
  void unfavourable;
  // tie: the type least favourable to this attacker
  if (attacker.weapon === 'I') return true; // cannot hit armor
  if (attacker.weapon === 'A') return false; // AP is halved vs soft
  return true; // HE halved vs armor
}
export function isSpotted(s: GameState, side: Side, target: Hex): boolean {
  const tgt = enemiesAt(s, target, side);
  if (tgt.some((e) => e.spotted && spotters(s, side, target).length > 0)) return true;
  return s.units.some((u) => u.side === side && !u.loadedOn && !u.dispersed && isAdjacent(u.hex, target) && T(u).cat !== 'carrier');
}
export function spotters(s: GameState, side: Side, target: Hex): Unit[] {
  return s.units.filter(
    (u) => u.side === side && !u.loadedOn && !u.dispersed && T(u).cat !== 'carrier' && T(u).cat !== 'arty' && hasLos(s.map, u.hex, target) && hexDistance(u.hex, target) <= 20,
  );
}

function defenseOf(s: GameState, targets: Unit[]): number {
  return targets.reduce((a, t) => a + effectiveDS(s, t), 0);
}
export function oddsLabel(col: number): string {
  return col < 0 ? 'no attack' : ODDS_COLUMNS[col]!;
}

// ---- applying results -------------------------------------------------------
function destroy(s: GameState, u: Unit, byOwner: Side): void {
  const t = T(u);
  const hx = hexKey(u.hex);
  const gone = [u, ...s.units.filter((p) => p.loadedOn === u.id)];
  for (const g of gone) {
    s.vp[byOwner] += unitType(g.type).vp;
  }
  s.units = s.units.filter((x) => !gone.includes(x));
  if (t.armored) s.wrecks[hx] = Math.min(3, (s.wrecks[hx] ?? 0) + 1);
  for (const o of ['allied', 'german'] as Side[]) {
    s.orders[o] = s.orders[o].map((r) => ({ ...r, unitIds: r.unitIds.filter((id) => !gone.some((g) => g.id === id)) })).filter((r) => r.unitIds.length);
    s.pending[o] = s.pending[o].map((r) => ({ ...r, unitIds: r.unitIds.filter((id) => !gone.some((g) => g.id === id)) })).filter((r) => r.unitIds.length);
  }
}
function disperse(s: GameState, u: Unit): void {
  u.dispersed = true;
  for (const p of s.units.filter((x) => x.loadedOn === u.id)) p.dispersed = true;
  s.orders[u.side] = s.orders[u.side].map((r) => ({ ...r, unitIds: r.unitIds.filter((id) => id !== u.id) })).filter((r) => r.unitIds.length);
  s.pending[u.side] = s.pending[u.side].map((r) => ({ ...r, unitIds: r.unitIds.filter((id) => id !== u.id) })).filter((r) => r.unitIds.length);
}
function applyResult(s: GameState, targets: Unit[], res: CrtResult, attackerSide: Side): void {
  for (const t of targets) {
    if (res === 'X') destroy(s, t, attackerSide);
    else if (res === 'D') disperse(s, t);
  }
}

function mark(s: GameState, a: Unit): void {
  a.fired = true;
  // spotted marker: fired while in LOS of an undispersed enemy unit
  if (s.units.some((e) => e.side !== a.side && !e.loadedOn && !e.dispersed && T(e).cat !== 'carrier' && hexDistance(e.hex, a.hex) <= 20 && hasLos(s.map, e.hex, a.hex))) a.spotted = true;
}

// ---- action handling ----------------------------------------------------------
function fail(error: string): Result {
  return { ok: false, error };
}

export function apply(state: GameState, action: Action): Result {
  if (state.winner) return fail('The game is over.');
  const s: GameState = structuredClone(state);
  const events: GameEvent[] = [];
  const push = (e: GameEvent) => events.push(log(s, e));
  const side = s.active;
  const own = (id: string): Unit | undefined => s.units.find((u) => u.id === id && u.side === side);

  switch (action.t) {
    case 'move': {
      if (s.phase !== 'movement') return fail('Movement happens in the movement phase.');
      const u = own(action.unitId);
      if (!u) return fail('No such unit.');
      if (!canMove(s, u)) return fail(`${T(u).name} cannot move.`);
      if (!action.path.length) return fail('Empty path.');
      let cur = u.hex;
      let mp = u.mp;
      const wasCarrier = T(u).carrier ? cargoOf(s, u.id) : undefined;
      for (let i = 0; i < action.path.length; i++) {
        const n = action.path[i]!;
        if (!isAdjacent(cur, n) || !onMap(s.map, n)) return fail('Path is not contiguous.');
        if (!canEnter(s, u, n)) return fail(`${T(u).name} cannot enter ${hexLabel(n)}.`);
        if (enemiesAt(s, n, side).length) return fail('Cannot enter an enemy-occupied hex (use overrun).');
        const isLast = i === action.path.length - 1;
        if (stackCount(s, n) >= 4) return fail('Stacking limit.');
        if (isLast && stackCount(s, n) >= 4) return fail('Stacking limit.');
        const c = entryCost(s, u, cur, n);
        const ni = hexInfo(s, n);
        let fullFirst = false;
        if (c > mp + 1e-9) {
          if (T(u).ma === 1 && i === 0 && u.mp >= 1) fullFirst = true;
          else return fail('Not enough movement points.');
        }
        // streams: foot units roll 1-3
        if (!T(u).vehicle && ni.t === 'stream' && !ni.bridge) {
          const d = rollDie(s);
          push({ kind: 'move', side, text: `${T(u).name} tries to wade into ${hexLabel(n)}: rolled ${d} — ${d <= 3 ? 'enters' : 'fails'}.`, hex: n, roll: d });
          if (d > 3) {
            u.mp = 0;
            u.moved = true;
            return { ok: true, state: s, events };
          }
        }
        mp = fullFirst ? 0 : mp - c;
        cur = n;
        if (s.mines[hexKey(n)] !== undefined && !isLast) return fail('Units must stop on a minefield.');
      }
      const from = u.hex;
      u.hex = cur;
      u.mp = mp;
      u.moved = true;
      u.spotted = false;
      if (wasCarrier) {
        wasCarrier.hex = cur;
        wasCarrier.rode = true;
      }
      if (s.mines[hexKey(cur)] !== undefined) u.mp = 0;
      claimObjective(s, u);
      push({ kind: 'move', side, text: `${T(u).name} moves ${hexLabel(from)} → ${hexLabel(cur)}.`, from, hex: cur });
      return finish(s, events);
    }
    case 'load': {
      if (s.phase !== 'movement') return fail('Loading happens in the movement phase.');
      const p = own(action.unitId);
      const c = own(action.carrierId);
      if (!p || !c) return fail('Unit not found.');
      const pt = T(p);
      const ct = T(c);
      if (!ct.carrier || !pt.passenger) return fail('That unit cannot be carried.');
      if (!hexEquals(p.hex, c.hex)) return fail('Passenger and carrier must share a hex.');
      if (cargoOf(s, c.id) || p.loadedOn) return fail('Carrier is full.');
      if (p.dispersed || c.dispersed || p.fired || c.fired || p.moved || p.rode) return fail('Passenger cannot load now.');
      if (ct.cat === 'carrier' && ['mortar', 'gun', 'arty'].includes(pt.cat) === false && false) return fail('x');
      const heavy = !!pt.heavy;
      const cost = heavy ? ct.ma : Math.ceil(ct.ma / 2);
      if (c.mp < cost || c.moved && heavy) return fail('Carrier lacks movement points to load.');
      p.loadedOn = c.id;
      p.rode = true;
      p.moved = true;
      c.mp -= cost;
      c.moved = true;
      push({ kind: 'move', side, text: `${pt.name} loads onto ${ct.name} at ${hexLabel(c.hex)}.`, hex: c.hex });
      return finish(s, events);
    }
    case 'unload': {
      if (s.phase !== 'movement') return fail('Unloading happens in the movement phase.');
      const c = own(action.carrierId);
      if (!c) return fail('Unit not found.');
      const p = cargoOf(s, c.id);
      if (!p) return fail('Nothing to unload.');
      const pt = T(p);
      const ct = T(c);
      const cost = pt.heavy ? ct.ma : Math.ceil(ct.ma / 2);
      if (c.mp < cost || c.dispersed || c.fired) return fail('Carrier lacks movement points to unload.');
      if (pt.heavy && c.moved) return fail('Heavy guns need the full movement allowance to unload.');
      if (unitsAt(s, c.hex).length + (s.wrecks[hexKey(c.hex)] ?? 0) >= 4) return fail('Stacking limit.');
      delete p.loadedOn;
      p.rode = true;
      p.moved = true;
      p.mp = 0;
      c.mp -= cost;
      c.moved = true;
      push({ kind: 'move', side, text: `${pt.name} unloads at ${hexLabel(c.hex)}.`, hex: c.hex });
      return finish(s, events);
    }
    case 'orderIF': {
      if (s.phase !== 'combat') return fail('Indirect fire is ordered in the combat phase.');
      const us = action.unitIds.map(own);
      if (us.some((u) => !u)) return fail('Unit not found.');
      for (const u of us as Unit[]) {
        const t = T(u);
        if (!t.indirect) return fail(`${t.name} cannot fire indirectly.`);
        if (u.dispersed || u.loadedOn) return fail(`${t.name} is dispersed or loaded.`);
        if (hexDistance(u.hex, action.target) > t.range) return fail(`${t.name} is out of range.`);
        if (t.weapon === 'H' && hexDistance(u.hex, action.target) <= Math.floor(t.range / 4)) return fail(`${t.name} cannot fire indirectly inside ¼ range.`);
        if (!onMap(s.map, action.target)) return fail('Off map.');
      }
      const ids = new Set(action.unitIds);
      s.pending[side] = s.pending[side].map((r) => ({ ...r, unitIds: r.unitIds.filter((i) => !ids.has(i)) })).filter((r) => r.unitIds.length);
      s.pending[side].push({ unitIds: [...action.unitIds], target: action.target });
      push({ kind: 'info', side, text: `Indirect fire ordered on ${hexLabel(action.target)} (secret; resolves next turn).` });
      return finish(s, events);
    }
    case 'cancelOrder': {
      s.pending[side] = s.pending[side].map((r) => ({ ...r, unitIds: r.unitIds.filter((i) => i !== action.unitId) })).filter((r) => r.unitIds.length);
      return finish(s, events);
    }
    case 'fireIF': {
      if (s.phase !== 'combat') return fail('Combat phase only.');
      const ord = s.orders[side].filter((o) => hexEquals(o.target, action.target));
      if (!ord.length) return fail('No indirect orders for that hex.');
      const units = ord.flatMap((o) => o.unitIds).map(own).filter((u): u is Unit => !!u && !u.dispersed && !u.loadedOn && !u.fired && !u.moved);
      s.orders[side] = s.orders[side].filter((o) => !hexEquals(o.target, action.target));
      if (!units.length) {
        push({ kind: 'info', side, text: 'Ordered indirect fire could not be executed.' });
        return finish(s, events);
      }
      resolveIndirect(s, units, action.target, push);
      return finish(s, events);
    }
    case 'fire': {
      if (s.phase !== 'combat') return fail('Direct fire happens in the combat phase.');
      const us = action.unitIds.map(own);
      if (!us.length || us.some((u) => !u)) return fail('Unit not found.');
      const attackers = us as Unit[];
      if (!onMap(s.map, action.target)) return fail('Off map.');
      const all = enemiesAt(s, action.target, side);
      if (!all.length) return fail('No enemy units there.');
      const town = hexInfo(s, action.target).t === 'town';
      let targets = all;
      if (action.targetIds && action.targetIds.length && !town) {
        targets = all.filter((e) => action.targetIds!.includes(e.id));
        if (!targets.length) return fail('Invalid targets.');
      }
      for (const a of attackers) {
        if (s.orders[side].some((o) => o.unitIds.includes(a.id)) || s.pending[side].some((o) => o.unitIds.includes(a.id))) return fail(`${T(a).name} has indirect-fire orders and may only fire those.`);
      }
      // indirect and direct fire may not be combined on the same hex
      if (s.orders[side].some((o) => hexEquals(o.target, action.target))) return fail('Direct and indirect fire may not be combined on one hex.');
      let total = 0;
      const parts: string[] = [];
      for (const a of attackers) {
        const c = directAS(s, a, action.target, targets);
        if (!c.ok) return fail(`${T(a).name}: ${c.reason}.`);
        total += c.as;
        parts.push(`${T(a).name} ${c.as}${c.note ? ` (${c.note})` : ''}`);
      }
      const ds = defenseOf(s, targets);
      const col = oddsColumn(total, ds);
      if (col < 0) return fail(`Odds are worse than 1-2 (${total} vs ${ds}).`);
      const ti = hexInfo(s, action.target);
      const mod = TERRAIN[ti.t].dieMod;
      const d = rollDie(s);
      const res = crtLookup(col, d + mod);
      for (const a of attackers) mark(s, a);
      const names = targets.map((t) => T(t).name).join(', ');
      applyResult(s, targets, res, side);
      push({
        kind: 'direct',
        side,
        hex: action.target,
        from: attackers[0]!.hex,
        roll: d,
        result: res,
        text: `Direct fire on ${hexLabel(action.target)} [${names}]: ${fmt(total)} vs ${ds} = ${oddsLabel(col)}, die ${d}${mod ? `+${mod}` : ''} → ${resName(res)}. (${parts.join('; ')})`,
      });
      return finish(s, events);
    }
    case 'overrun': {
      if (s.phase !== 'movement') return fail('Overruns happen in the movement phase.');
      return doOverrun(s, action, events, push);
    }
    case 'cat': {
      if (s.phase !== 'assault') return fail('Close assault happens in the close assault phase.');
      return doCat(s, action, events, push);
    }
    case 'endPhase': {
      advancePhase(s, push);
      return finish(s, events);
    }
  }
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
export function resName(r: CrtResult): string {
  return r === 'N' ? 'no effect' : r === 'D' ? 'DISPERSED' : 'ELIMINATED';
}

function finish(s: GameState, events: GameEvent[]): Result {
  checkVictory(s, events);
  return { ok: true, state: s, events };
}

function claimObjective(s: GameState, u: Unit): void {
  const k = hexKey(u.hex);
  const o = s.objectives.find((x) => x.hex === k);
  if (o && !T(u).cat.match(/carrier/)) o.owner = u.side;
}

// ---- indirect fire ---------------------------------------------------------------
const SCATTER: Direction[] = [0, 1, 2, 3, 4, 5];
function resolveIndirect(s: GameState, units: Unit[], target: Hex, push: (e: GameEvent) => void): void {
  const side = units[0]!.side;
  let hit = target;
  const spot = spotters(s, side, target);
  const woodsTown = ['woods', 'town'].includes(hexInfo(s, target).t);
  const spotted = woodsTown ? isSpotted(s, side, target) : spot.length > 0;
  let scatterNote = '';
  if (!spotted) {
    const d = rollDie(s);
    if (d <= 2) scatterNote = ` (no spotter; scatter roll ${d}: on target)`;
    else if (d <= 5) {
      const dir = SCATTER[rollDie(s) - 1]!;
      hit = neighbor(target, dir);
      scatterNote = ` (no spotter; scatter roll ${d}: lands on ${hexLabel(hit)})`;
    } else {
      for (const u of units) mark(s, u);
      push({ kind: 'indirect', side, hex: target, text: `Indirect fire on ${hexLabel(target)} (no spotter): scatter roll 6 — widely dispersed, no effect.` });
      return;
    }
  }
  for (const u of units) mark(s, u);
  if (!onMap(s.map, hit)) {
    push({ kind: 'indirect', side, hex: hit, text: 'Indirect fire falls off the map.' });
    return;
  }
  const targets = unitsAt(s, hit);
  if (!targets.length) {
    push({ kind: 'indirect', side, hex: hit, from: units[0]!.hex, text: `Indirect fire on ${hexLabel(hit)}: empty hex${scatterNote}.` });
    return;
  }
  const armored = classOf(s, targets, T(units[0]!), true);
  let total = 0;
  for (const u of units) {
    const t = T(u);
    let as = t.as;
    if (armored) as /= 2;
    total += as;
  }
  const per = total / targets.length;
  const parts: string[] = [];
  const mod = TERRAIN[hexInfo(s, hit).t].dieMod;
  for (const tg of [...targets]) {
    const ds = effectiveDS(s, tg);
    const col = oddsColumn(per, ds);
    if (col < 0) {
      parts.push(`${T(tg).name}: ${fmt(per)} vs ${ds} no attack`);
      continue;
    }
    const d = rollDie(s);
    const res = crtLookup(col, d + mod);
    applyResult(s, [tg], res, side);
    parts.push(`${T(tg).name} ${oddsLabel(col)} d${d} ${resName(res)}`);
  }
  push({ kind: 'indirect', side, hex: hit, from: units[0]!.hex, text: `Indirect fire on ${hexLabel(hit)}${scatterNote}: ${fmt(total)} ÷ ${targets.length} = ${fmt(per)} each. ${parts.join('; ')}.` });
}

// ---- overrun ---------------------------------------------------------------------
export function overrunExit(from: Hex, target: Hex): Hex | undefined {
  const d = directionTo(from, target);
  if (d === undefined) return undefined;
  return neighbor(target, d);
}
function doOverrun(s: GameState, a: Extract<Action, { t: 'overrun' }>, events: GameEvent[], push: (e: GameEvent) => void): Result {
  const side = s.active;
  const us = a.unitIds.map((id) => s.units.find((u) => u.id === id && u.side === side));
  if (!us.length || us.some((u) => !u)) return fail('Unit not found.');
  const attackers = us as Unit[];
  const tgt = a.target;
  if (!onMap(s.map, tgt)) return fail('Off map.');
  const defenders = unitsAt(s, tgt);
  if (!defenders.length || defenders.some((d) => d.side === side)) return fail('Overrun needs an enemy-only target hex.');
  const ti = hexInfo(s, tgt);
  if (ti.t !== 'clear' || ti.bridge) return fail('Only units in clear terrain may be overrun.');
  if (s.mines[hexKey(tgt)] !== undefined || (s.wrecks[hexKey(tgt)] ?? 0) > 0 && false) return fail('Units on minefields cannot be overrun.');
  if (s.assaulted.includes(hexKey(tgt))) return fail('That stack has already been overrun this phase.');
  const anyArmored = defenders.some((d) => T(d).armored);
  let total = 0;
  const moves: { u: Unit; exit: Hex }[] = [];
  for (const u of attackers) {
    const t = T(u);
    if (t.overrun === 'none') return fail(`${t.name} cannot overrun.`);
    if (t.overrun === 'na' && anyArmored) return fail(`${t.name} cannot overrun armored targets.`);
    if (u.dispersed || u.fired || u.loadedOn || u.mp <= 0) return fail(`${t.name} cannot overrun now.`);
    if (!isAdjacent(u.hex, tgt)) return fail(`${t.name} must start the overrun adjacent to the target.`);
    if (T(u).carrier && cargoOf(s, u.id)) return fail('Loaded carriers cannot overrun.');
    const exit = overrunExit(u.hex, tgt);
    if (!exit || !onMap(s.map, exit)) return fail('Exit hex is off the map.');
    if (enemiesAt(s, exit, side).length) return fail('The exit hex is enemy occupied.');
    if (!canEnter(s, u, exit)) return fail('Cannot exit into that terrain.');
    if (stackCount(s, exit) >= 4) return fail('Exit hex is full.');
    const ci = entryCost(s, u, u.hex, tgt, false);
    const ci2 = hexInfo(s, tgt).road && hexInfo(s, exit).road ? Math.min(ci, 1) : ci;
    const cost = (hexInfo(s, tgt).road ? 1 : ci2) + (hexInfo(s, exit).road && hexInfo(s, tgt).road ? 1 : entryCost(s, u, tgt, exit, false));
    if (cost > u.mp + 1e-9) return fail(`${t.name} lacks movement points (needs ${cost}).`);
    total += t.as;
    moves.push({ u, exit });
  }
  const ds = defenders.reduce((x, d) => x + effectiveDS(s, d), 0);
  let col = oddsColumn(total, ds);
  if (col < 0) col = -1;
  col = Math.min(6, col + 1);
  const d = rollDie(s);
  const res = crtLookup(col, d - 2);
  s.assaulted.push(hexKey(tgt));
  for (const m of moves) {
    m.u.hex = m.exit;
    m.u.mp = 0;
    m.u.moved = true;
    m.u.fired = true; // overrunners may not use direct fire
    claimObjective(s, m.u);
  }
  const names = defenders.map((x) => T(x).name).join(', ');
  applyResult(s, defenders, res, side);
  push({ kind: 'overrun', side, hex: tgt, from: attackers[0]!.hex, roll: d, result: res, text: `OVERRUN on ${hexLabel(tgt)} [${names}]: ${total} vs ${ds} → ${ODDS_COLUMNS[col]} (raised), die ${d}−2 → ${resName(res)}.` });
  return finish(s, events);
}

// ---- close assault ---------------------------------------------------------------
export function doCat(s: GameState, a: Extract<Action, { t: 'cat' }>, events: GameEvent[], push: (e: GameEvent) => void): Result {
  const side = s.active;
  const us = a.unitIds.map((id) => s.units.find((u) => u.id === id && u.side === side));
  if (!us.length || us.some((u) => !u)) return fail('Unit not found.');
  const attackers = us as Unit[];
  const defenders = enemiesAt(s, a.target, side);
  if (!defenders.length) return fail('No enemy there.');
  if (s.assaulted.includes(hexKey(a.target))) return fail('That stack has already been close assaulted this segment.');
  const cats = attackers.filter((u) => T(u).cat_assault);
  if (!cats.length) return fail('Only infantry and engineers can close assault.');
  let total = 0;
  for (const u of attackers) {
    const t = T(u);
    const mgOk = t.cat === 'mg' && side === 'allied' && cats.some((c) => hexEquals(c.hex, u.hex));
    if (!t.cat_assault && !mgOk) return fail(`${t.name} cannot close assault${t.cat === 'mg' ? ' unless stacked with an infantry unit' : ''}.`);
    if (u.dispersed || u.fired || u.rode || u.loadedOn) return fail(`${t.name} is unable to close assault (dispersed, fired, or transported).`);
    if (!isAdjacent(u.hex, a.target)) return fail(`${t.name} is not adjacent.`);
    const ai = hexInfo(s, u.hex);
    if (ai.t === 'stream' && !ai.bridge) return fail('Close assault may not be launched from stream hexes.');
    total += t.as;
  }
  const ds = defenders.reduce((x, d) => x + effectiveDS(s, d), 0);
  let col = oddsColumn(total, ds);
  const eng = attackers.some((u) => T(u).cat === 'engineer');
  const inf = attackers.some((u) => T(u).cat === 'infantry');
  let raised = false;
  if (eng && inf) {
    col = Math.min(6, col + 1);
    raised = true;
  }
  if (col < 0) return fail(`Odds are worse than 1-2 (${total} vs ${ds}).`);
  const mod = TERRAIN[hexInfo(s, a.target).t].dieMod;
  const d = rollDie(s);
  const res = crtLookup(col, d - 2 + mod);
  s.assaulted.push(hexKey(a.target));
  for (const u of attackers) u.fired = true;
  const names = defenders.map((x) => T(x).name).join(', ');
  applyResult(s, defenders, res, side);
  push({ kind: 'cat', side, hex: a.target, from: attackers[0]!.hex, roll: d, result: res, text: `CLOSE ASSAULT on ${hexLabel(a.target)} [${names}]: ${total} vs ${ds} = ${ODDS_COLUMNS[col]}${raised ? ' (engineer bonus)' : ''}, die ${d}−2${mod ? `+${mod}` : ''} → ${resName(res)}.` });
  return finish(s, events);
}

// ---- turn sequence -----------------------------------------------------------------
function advancePhase(s: GameState, push: (e: GameEvent) => void): void {
  const order: Phase[] = ['combat', 'movement', 'assault'];
  const i = order.indexOf(s.phase);
  if (i < 2) {
    s.phase = order[i + 1]!;
    s.assaulted = [];
    return;
  }
  endSegment(s, push);
}
function endSegment(s: GameState, push: (e: GameEvent) => void): void {
  const side = s.active;
  for (const u of s.units) {
    if (u.side === side) {
      u.fired = false;
      u.dispersed = false;
      u.moved = false;
      u.rode = false;
    }
  }
  s.orders[side] = s.pending[side];
  s.pending[side] = [];
  const next = other(side);
  if (next === s.first) {
    s.turn += 1;
    if (s.turn > s.maxTurns) {
      endGame(s, push);
      return;
    }
    push({ kind: 'turn', side: next, text: `— Turn ${s.turn} —` });
  }
  beginSegment(s, next, push);
}
export function beginSegment(s: GameState, side: Side, push: (e: GameEvent) => void): void {
  s.active = side;
  s.phase = 'combat';
  s.assaulted = [];
  for (const u of s.units) {
    if (u.side === side) {
      u.mp = unitType(u.type).ma;
      u.spotted = false;
      u.rode = false;
      u.moved = false;
      if (u.loadedOn) u.mp = 0;
    }
  }
  // minefields attack enemy units standing on them
  for (const [k, owner] of Object.entries(s.mines)) {
    if (owner !== side) continue;
    const h = keyHex(k);
    for (const e of enemiesAt(s, h, side)) {
      const col = oddsColumn(2, 1);
      const d = rollDie(s);
      const res = crtLookup(col, d);
      applyResult(s, [e], res, side);
      push({ kind: 'mine', side, hex: h, roll: d, result: res, text: `Minefield at ${hexLabel(h)} attacks ${T(e).name} (2-1): die ${d} → ${resName(res)}.` });
    }
  }
}
export function currentScore(s: GameState): Record<Side, number> {
  const sc: Record<Side, number> = { allied: s.vp.allied, german: s.vp.german };
  for (const o of s.objectives) if (o.owner) sc[o.owner] += o.vp;
  return sc;
}
function endGame(s: GameState, push: (e: GameEvent) => void): void {
  const sc = currentScore(s);
  s.winner = sc.allied === sc.german ? 'draw' : sc.allied > sc.german ? 'allied' : 'german';
  push({ kind: 'end', side: s.active, text: `Game over — Allied ${sc.allied}, German ${sc.german}: ${s.winner === 'draw' ? 'draw' : s.winner + ' victory'}.` });
}
function checkVictory(s: GameState, events: GameEvent[]): void {
  if (s.winner) return;
  for (const side of ['allied', 'german'] as Side[]) {
    const alive = s.units.some((u) => u.side === side && T(u).as > 0);
    if (!alive) {
      s.winner = other(side);
      events.push(log(s, { kind: 'end', side: other(side), text: `${side} force destroyed — ${s.winner} victory.` }));
      return;
    }
  }
}

// ---- helpers for UI / bot ----------------------------------------------------------
export function fireTargets(s: GameState, u: Unit): Hex[] {
  const out: Hex[] = [];
  const seen = new Set<HexKey>();
  for (const e of s.units) {
    if (e.side === u.side || e.loadedOn) continue;
    const k = hexKey(e.hex);
    if (seen.has(k)) continue;
    seen.add(k);
    const tg = enemiesAt(s, e.hex, u.side);
    if (directAS(s, u, e.hex, tg).ok) out.push(e.hex);
  }
  return out;
}
export function unitEffectivenessSummary(u: Unit): string {
  const t = T(u);
  return `${t.as}-${t.ds}-${t.range}${t.star ? '*' : ''}-${t.ma}`;
}
export { CRT };
export type { UnitType };
