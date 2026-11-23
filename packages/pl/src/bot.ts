import { type Hex, type HexKey, hexDistance, hexKey, isAdjacent, neighbors } from '@panzerwar/hex';
import { oddsColumn, unitType, type Side } from './data';
import { T, apply, canMove, directAS, effectiveDS, enemiesAt, hexInfo, keyHex, other, overrunExit, reachable, unitsAt } from './engine';
import { hasLos, onMap } from './map';
import type { Action, GameEvent, GameState, Unit } from './types';

export interface BotResult {
  state: GameState;
  actions: Action[];
  events: GameEvent[];
}

const FACTOR = [0.2, 0.35, 0.5, 0.62, 0.75, 0.88, 1];

function tryApply(res: { s: GameState; actions: Action[]; events: GameEvent[] }, a: Action): boolean {
  const r = apply(res.s, a);
  if (!r.ok) return false;
  res.s = r.state;
  res.actions.push(a);
  res.events.push(...r.events);
  return true;
}

/** Plays the rest of the current phase for the active side (including ending it). */
export function botPlayPhase(state: GameState): BotResult {
  const res = { s: state, actions: [] as Action[], events: [] as GameEvent[] };
  if (state.winner) return { state, actions: [], events: [] };
  const phase = state.phase;
  const side = state.active;
  if (phase === 'combat') combat(res, side);
  else if (phase === 'movement') movement(res, side);
  else assault(res, side);
  if (!res.s.winner && res.s.phase === phase && res.s.active === side) tryApply(res, { t: 'endPhase' });
  return { state: res.s, actions: res.actions, events: res.events };
}

/** Plays out the whole segment for the active side. */
export function botPlaySegment(state: GameState): BotResult {
  const side = state.active;
  let cur = state;
  const actions: Action[] = [];
  const events: GameEvent[] = [];
  let guard = 0;
  while (!cur.winner && cur.active === side && guard++ < 6) {
    const r = botPlayPhase(cur);
    cur = r.state;
    actions.push(...r.actions);
    events.push(...r.events);
  }
  return { state: cur, actions, events };
}

function myUnits(s: GameState, side: Side): Unit[] {
  return s.units.filter((u) => u.side === side && !u.loadedOn);
}

function combat(res: { s: GameState; actions: Action[]; events: GameEvent[] }, side: Side): void {
  // 1. resolve ordered indirect fire
  for (const target of uniqueTargets(res.s.orders[side].map((o) => o.target))) tryApply(res, { t: 'fireIF', target });
  // 2. direct fire
  const skip = new Set<string>();
  for (let guard = 0; guard < 60; guard++) {
    const s = res.s;
    const role = s.roles[side];
    const attackers = myUnits(s, side).filter((u) => !skip.has(u.id) && !u.fired && !u.dispersed && T(u).as > 0 && !s.orders[side].some((o) => o.unitIds.includes(u.id)));
    const enemyHexes = new Map<HexKey, Hex>();
    for (const e of s.units) if (e.side !== side && !e.loadedOn) enemyHexes.set(hexKey(e.hex), e.hex);
    let best: { hex: Hex; units: Unit[]; score: number } | null = null;
    for (const h of enemyHexes.values()) {
      const targets = enemiesAt(s, h, side);
      const ok: { u: Unit; as: number }[] = [];
      for (const u of attackers) {
        if (hexDistance(u.hex, h) > (T(u).star ? T(u).range * 2 : T(u).range)) continue;
        const c = directAS(s, u, h, targets);
        if (c.ok && c.as > 0) ok.push({ u, as: c.as });
      }
      if (!ok.length) continue;
      const total = ok.reduce((a, x) => a + x.as, 0);
      const ds = targets.reduce((a, t) => a + effectiveDS(s, t), 0);
      const col = oddsColumn(total, ds);
      const minCol = role === 'attack' ? 1 : 0;
      if (col < minCol) continue;
      const value = targets.reduce((a, t) => a + unitType(t.type).vp, 0);
      const score = FACTOR[col]! * value + (col >= 3 ? 1 : 0);
      if (!best || score > best.score) best = { hex: h, units: ok.map((x) => x.u), score };
    }
    if (!best) break;
    const ids = best.units.map((u) => u.id);
    if (!tryApply(res, { t: 'fire', unitIds: ids, target: best.hex })) for (const id of ids) skip.add(id);
  }
  // 3. write indirect orders for next turn
  const s = res.s;
  const indirect = myUnits(s, side).filter((u) => T(u).indirect && !u.dispersed && !u.fired && !u.moved);
  if (indirect.length) {
    let best: { hex: Hex; score: number } | null = null;
    const seen = new Set<HexKey>();
    for (const e of s.units) {
      if (e.side === side || e.loadedOn) continue;
      const k = hexKey(e.hex);
      if (seen.has(k)) continue;
      seen.add(k);
      const spot = s.units.some((u) => u.side === side && !u.loadedOn && !u.dispersed && T(u).cat !== 'carrier' && T(u).cat !== 'arty' && hasLos(s.map, u.hex, e.hex));
      const inRange = indirect.filter((u) => hexDistance(u.hex, e.hex) <= T(u).range && (T(u).weapon !== 'H' || hexDistance(u.hex, e.hex) > Math.floor(T(u).range / 4)));
      if (!inRange.length) continue;
      const n = enemiesAt(s, e.hex, side);
      const score = n.reduce((a, t) => a + unitType(t.type).vp, 0) * (spot ? 1.5 : 0.7) + inRange.length;
      if (!best || score > best.score) best = { hex: e.hex, score };
    }
    if (best) {
      const ids = indirect.filter((u) => hexDistance(u.hex, best!.hex) <= T(u).range && (T(u).weapon !== 'H' || hexDistance(u.hex, best!.hex) > Math.floor(T(u).range / 4))).map((u) => u.id);
      if (ids.length) tryApply(res, { t: 'orderIF', unitIds: ids, target: best.hex });
    }
  }
}
function uniqueTargets(hs: Hex[]): Hex[] {
  const m = new Map<HexKey, Hex>();
  for (const h of hs) m.set(hexKey(h), h);
  return [...m.values()];
}

// ---- movement ----------------------------------------------------------------
function goalFor(s: GameState, u: Unit): Hex | null {
  const objs = s.objectives.filter((o) => o.owner !== u.side).map((o) => keyHex(o.hex));
  const enemies = s.units.filter((e) => e.side !== u.side && !e.loadedOn).map((e) => e.hex);
  const pool = objs.length ? objs : enemies;
  if (!pool.length) return null;
  return pool.reduce((b, h) => (hexDistance(u.hex, h) < hexDistance(u.hex, b) ? h : b), pool[0]!);
}

function positionScore(s: GameState, u: Unit, h: Hex, goal: Hex | null): number {
  const t = T(u);
  const hi = hexInfo(s, h);
  let sc = 0;
  if (goal) sc -= hexDistance(h, goal) * 2.2;
  sc += (hi.t === 'town' ? 2 : hi.t === 'woods' ? 1.5 : 0) + hi.elev * 0.8;
  const obj = s.objectives.find((o) => o.hex === hexKey(h));
  if (obj && obj.owner !== u.side) sc += 9;
  const enemies = s.units.filter((e) => e.side !== u.side && !e.loadedOn);
  let seen = 0;
  let threat = 0;
  for (const e of enemies) {
    const d = hexDistance(h, e.hex);
    if (t.cat_assault && d === 1) sc += 5;
    if (t.as > 0 && d <= t.range && t.weapon !== 'I' && hasLos(s.map, h, e.hex)) seen += 1;
    const et = T(e);
    if (et.as > 0 && d <= et.range && hasLos(s.map, e.hex, h)) threat += et.as / 10;
  }
  sc += Math.min(3, seen) * 1.2;
  sc -= threat * (t.armored ? 0.35 : 0.7) * (hi.t === 'clear' ? 1 : 0.6);
  if (t.cat === 'carrier' || t.as <= 0) sc -= threat;
  // ranged units should not wade into point-blank range for no reason
  if (!t.cat_assault && t.range >= 8) {
    const nearest = enemies.reduce((m, e) => Math.min(m, hexDistance(h, e.hex)), 99);
    if (nearest < 3) sc -= 3;
  }
  return sc;
}

function movement(res: { s: GameState; actions: Action[]; events: GameEvent[] }, side: Side): void {
  if (res.s.roles[side] === 'attack') tryOverruns(res, side);
  const order = myUnits(res.s, side)
    .filter((u) => canMove(res.s, u))
    .sort((a, b) => Number(T(b).armored) - Number(T(a).armored));
  for (const u0 of order) {
    const s = res.s;
    const u = s.units.find((x) => x.id === u0.id);
    if (!u || !canMove(s, u)) continue;
    const t = T(u);
    const defender = s.roles[side] === 'defend';
    const goal = goalFor(s, u);
    // defenders hold their ground, except to grab a free objective next to them
    if (defender && !s.objectives.some((o) => o.owner !== side && hexDistance(keyHex(o.hex), u.hex) <= 2)) continue;
    if (t.cat === 'carrier' && s.roles[side] === 'defend') continue;
    const reach = reachable(s, u);
    let bestK: HexKey | null = null;
    let bestScore = positionScore(s, u, u.hex, goal) + 0.5;
    for (const [k, r] of reach) {
      if (!r.path.length) continue;
      const h = keyHex(k);
      if (s.mines[k] !== undefined) continue;
      const sc = positionScore(s, u, h, goal) - r.cost * 0.05;
      if (sc > bestScore) {
        bestScore = sc;
        bestK = k;
      }
    }
    if (bestK) tryApply(res, { t: 'move', unitId: u.id, path: reach.get(bestK)!.path });
  }
}

function tryOverruns(res: { s: GameState; actions: Action[]; events: GameEvent[] }, side: Side): void {
  for (let guard = 0; guard < 6; guard++) {
    const s = res.s;
    const cands = myUnits(s, side).filter((u) => T(u).overrun !== 'none' && canMove(s, u) && !(T(u).carrier && s.units.some((p) => p.loadedOn === u.id)));
    const enemyHexes = new Map<HexKey, Hex>();
    for (const e of s.units) if (e.side !== side && !e.loadedOn) enemyHexes.set(hexKey(e.hex), e.hex);
    let best: { target: Hex; plan: { u: Unit; via: Hex[] }[]; score: number } | null = null;
    for (const eh of enemyHexes.values()) {
      const hi = hexInfo(s, eh);
      if (hi.t !== 'clear' || hi.bridge || s.mines[hexKey(eh)] !== undefined || s.assaulted.includes(hexKey(eh))) continue;
      const defs = unitsAt(s, eh);
      if (defs.some((d) => d.side === side)) continue;
      const anyArm = defs.some((d) => T(d).armored);
      const plan: { u: Unit; via: Hex[] }[] = [];
      let total = 0;
      for (const u of cands) {
        const t = T(u);
        if (t.overrun === 'na' && anyArm) continue;
        const reach = reachable(s, u);
        const start = isAdjacent(u.hex, eh) ? [{ h: u.hex, via: [] as Hex[], cost: 0 }] : [];
        for (const n of neighbors(eh)) {
          const r = reach.get(hexKey(n));
          if (r) start.push({ h: n, via: r.path, cost: r.cost });
        }
        for (const st of start) {
          const exit = overrunExit(st.h, eh);
          if (!exit || !onMap(s.map, exit) || enemiesAt(s, exit, side).length || unitsAt(s, exit).length >= 3) continue;
          const ei = hexInfo(s, exit);
          if (t.vehicle && (ei.t === 'stream' || ei.t === 'swamp') && !ei.bridge) continue;
          const need = st.cost + 2 + (ei.t === 'woods' ? 2 : 0);
          if (need > u.mp) continue;
          plan.push({ u, via: st.via });
          total += t.as;
          break;
        }
      }
      if (!plan.length) continue;
      const ds = defs.reduce((a, d) => a + effectiveDS(s, d), 0);
      const col = Math.min(6, oddsColumn(total, ds) + 1);
      if (col < 3) continue;
      const score = FACTOR[col]! * defs.reduce((a, d) => a + unitType(d.type).vp, 0);
      if (!best || score > best.score) best = { target: eh, plan, score };
    }
    if (!best) return;
    // execute: move into place, then overrun together
    const ready: string[] = [];
    for (const p of best.plan) {
      if (p.via.length && !tryApply(res, { t: 'move', unitId: p.u.id, path: p.via })) continue;
      ready.push(p.u.id);
    }
    let done = false;
    // overrun with units whose exit is valid; drop units one by one if the combined action is rejected
    const group = [...ready];
    while (group.length && !done) {
      if (tryApply(res, { t: 'overrun', unitIds: group, target: best.target })) done = true;
      else group.pop();
    }
    if (!done) return;
  }
}

function assault(res: { s: GameState; actions: Action[]; events: GameEvent[] }, side: Side): void {
  for (let guard = 0; guard < 10; guard++) {
    const s = res.s;
    const units = myUnits(s, side).filter((u) => (T(u).cat_assault || (T(u).cat === 'mg' && side === 'allied')) && !u.fired && !u.dispersed && !u.rode);
    const hexes = new Map<HexKey, Hex>();
    for (const u of units) for (const n of neighbors(u.hex)) if (onMap(s.map, n) && enemiesAt(s, n, side).length) hexes.set(hexKey(n), n);
    let best: { target: Hex; ids: string[]; score: number } | null = null;
    for (const h of hexes.values()) {
      if (s.assaulted.includes(hexKey(h))) continue;
      const adj = units.filter((u) => isAdjacent(u.hex, h) && hexInfo(s, u.hex).t !== 'stream');
      const inf = adj.filter((u) => T(u).cat_assault);
      if (!inf.length) continue;
      const mgs = adj.filter((u) => T(u).cat === 'mg' && inf.some((i) => i.hex.q === u.hex.q && i.hex.r === u.hex.r));
      const use = [...inf, ...mgs];
      const total = use.reduce((a, u) => a + T(u).as, 0);
      const defs = enemiesAt(s, h, side);
      const ds = defs.reduce((a, d) => a + effectiveDS(s, d), 0);
      let col = oddsColumn(total, ds);
      if (inf.some((u) => T(u).cat === 'engineer') && inf.some((u) => T(u).cat === 'infantry')) col = Math.min(6, col + 1);
      const thr = s.roles[side] === 'attack' ? 1 : 2;
      if (col < thr) continue;
      const score = FACTOR[col]! * defs.reduce((a, d) => a + unitType(d.type).vp, 0);
      if (!best || score > best.score) best = { target: h, ids: use.map((u) => u.id), score };
    }
    if (!best) return;
    if (!tryApply(res, { t: 'cat', unitIds: best.ids, target: best.target })) {
      // drop MGs and retry once, else give up
      const base = best.ids.filter((id) => T(res.s.units.find((u) => u.id === id)!).cat_assault);
      if (!tryApply(res, { t: 'cat', unitIds: base, target: best.target })) return;
    }
  }
}
export { other };
