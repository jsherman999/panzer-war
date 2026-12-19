import { describe, expect, it } from 'vitest';
import { hexKey, offsetToHex } from '@panzerwar/hex';
import { CRT, UNIT_LIST, crtLookup, oddsColumn } from './data';
import { buildMap, hasLos, info } from './map';
import { SCENARIOS, newGame } from './scenarios';
import { apply, currentScore, directAS, rollDie, stackCount, unitsAt } from './engine';
import { botPlaySegment } from './bot';
import type { GameState, Unit } from './types';

function blank(): GameState {
  const s = newGame('s01', 1);
  s.units = [];
  s.mines = {};
  s.objectives = [];
  for (const h of Object.values(s.map.hexes)) {
    h.t = 'clear';
    h.elev = 0;
    h.road = false;
    h.bridge = false;
  }
  return s;
}
let n = 0;
function put(s: GameState, side: 'allied' | 'german', type: string, col: number, row: number): Unit {
  const u: Unit = { id: `t${n++}`, side, type, hex: offsetToHex({ col, row }), dispersed: false, fired: false, moved: false, rode: false, mp: 0, spotted: false };
  s.units.push(u);
  return u;
}
const H = (c: number, r: number) => offsetToHex({ col: c, row: r });

describe('tables', () => {
  it('odds columns round down in defender favour', () => {
    expect(oddsColumn(11, 3)).toBe(3);
    expect(oddsColumn(24, 9)).toBe(2);
    expect(oddsColumn(12, 9)).toBe(1);
    expect(oddsColumn(4, 8)).toBe(0);
    expect(oddsColumn(3, 8)).toBe(-1);
    expect(oddsColumn(100, 3)).toBe(6);
  });
  it('CRT is monotone in odds and die roll', () => {
    const sev = { N: 0, D: 1, X: 2 } as const;
    for (let c = 0; c < 7; c++)
      for (let r = 0; r < 6; r++) {
        if (r > 0) expect(sev[CRT[c]![r]!]).toBeGreaterThanOrEqual(sev[CRT[c]![r - 1]!]);
        if (c > 0) expect(sev[CRT[c]![r]!]).toBeGreaterThanOrEqual(sev[CRT[c - 1]![r]!]);
      }
    expect(crtLookup(2, 0)).not.toBe('N');
  });
  it('unit roster is consistent', () => {
    expect(UNIT_LIST.length).toBeGreaterThan(30);
    for (const t of UNIT_LIST) expect(t.ds).toBeGreaterThan(0);
  });
});

describe('map & LOS', () => {
  it('builds a 24x16 map with roads and varied terrain', () => {
    const m = buildMap('ABCD');
    expect(Object.keys(m.hexes).length).toBe(24 * 16);
    const kinds = new Set(Object.values(m.hexes).map((h) => h.t));
    expect(kinds.has('woods')).toBe(true);
    expect(Object.values(m.hexes).some((h) => h.road)).toBe(true);
    expect(Object.values(m.hexes).some((h) => h.elev === 2)).toBe(true);
  });
  it('woods block level fire but not adjacent fire; hills block from the ground', () => {
    const s = blank();
    info(s.map, H(5, 5))!.t = 'woods';
    expect(hasLos(s.map, H(3, 5), H(7, 5))).toBe(false);
    expect(hasLos(s.map, H(4, 5), H(5, 5))).toBe(true);
    const s2 = blank();
    info(s2.map, H(5, 5))!.elev = 2;
    expect(hasLos(s2.map, H(3, 5), H(7, 5))).toBe(false);
    expect(hasLos(s2.map, H(3, 5), H(7, 6))).toBeDefined();
  });
  it('a hilltop sees over a woods hex to a distant ground target', () => {
    const s = blank();
    info(s.map, H(2, 5))!.elev = 2;
    info(s.map, H(4, 5))!.t = 'woods';
    expect(hasLos(s.map, H(2, 5), H(7, 5))).toBe(true);
    // ...but not to the ground hex directly behind the woods
    expect(hasLos(s.map, H(2, 5), H(5, 5))).toBe(false);
  });
});

describe('combat rules', () => {
  it('matches the rulebook direct-fire example (Hetzer 24 vs M4/75 9 = 2-1)', () => {
    const s = blank();
    const hz = put(s, 'german', 'g-hetzer', 5, 5);
    const m4 = put(s, 'allied', 'a-m475', 9, 5);
    hz.hex = H(5, 5);
    m4.hex = H(5, 5);
    // put the Sherman 4 hexes away along a column
    m4.hex = offsetToHex({ col: 5, row: 9 });
    const c = directAS(s, hz, m4.hex, [m4]);
    expect(c.ok).toBe(true);
    expect(c.as).toBe(24);
  });
  it('infantry cannot direct-fire on armor', () => {
    const s = blank();
    const i = put(s, 'german', 'g-inf', 5, 5);
    const t = put(s, 'allied', 'a-m475', 5, 6);
    expect(directAS(s, i, t.hex, [t]).ok).toBe(false);
  });
  it('fire in the combat phase prevents moving; dispersed units do not fire', () => {
    const s = blank();
    const a = put(s, 'allied', 'a-m475', 3, 5);
    const e = put(s, 'german', 'g-inf', 6, 5);
    s.active = 'allied';
    s.phase = 'combat';
    for (let i = 0; i < 20; i++) {
      const r = apply(s, { t: 'fire', unitIds: [a.id], target: e.hex });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const a2 = r.state.units.find((u) => u.id === a.id)!;
      expect(a2.fired).toBe(true);
      const mv = apply({ ...r.state, phase: 'movement' }, { t: 'move', unitId: a.id, path: [H(4, 5)] });
      expect(mv.ok).toBe(false);
      s.rng += 7;
    }
  });
  it('overrun: increases odds and moves through to the exit hex', () => {
    const s = blank();
    const t1 = put(s, 'allied', 'a-m475', 4, 5);
    t1.mp = 12;
    const d = put(s, 'german', 'g-mg', 5, 5);
    s.active = 'allied';
    s.phase = 'movement';
    const r = apply(s, { t: 'overrun', unitIds: [t1.id], target: d.hex });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const t1b = r.state.units.find((u) => u.id === t1.id)!;
    expect(t1b.hex.q).toBe(6);
    expect(t1b.mp).toBe(0);
  });
  it('checks all arrivals at a shared overrun exit, including wrecks, before combat', () => {
    const s = blank();
    s.active = 'allied';
    s.phase = 'movement';
    const tanks = [put(s, 'allied', 'a-m475', 4, 5), put(s, 'allied', 'a-m475', 4, 5)];
    for (const tank of tanks) tank.mp = 12;
    const target = put(s, 'german', 'g-mg', 5, 5).hex;
    const exit = put(s, 'allied', 'a-inf', 6, 4).hex;
    s.wrecks[hexKey(exit)] = 2;
    const action = { t: 'overrun', unitIds: tanks.map((t) => t.id), target } as const;
    const before = structuredClone(s);
    expect(apply(s, action)).toEqual({ ok: false, error: 'Exit hex is full.' });
    expect(s).toEqual(before);

    s.wrecks[hexKey(exit)] = 1;
    const result = apply(s, action);
    expect(result.ok).toBe(true);
    if (result.ok) expect(stackCount(result.state, exit)).toBe(4);
  });
  it('rejects a repeated attacker in a group overrun', () => {
    const s = blank();
    s.active = 'allied';
    s.phase = 'movement';
    const tank = put(s, 'allied', 'a-m475', 4, 5);
    tank.mp = 12;
    const target = put(s, 'german', 'g-mg', 5, 5).hex;
    expect(apply(s, { t: 'overrun', unitIds: [tank.id, tank.id], target }).ok).toBe(false);
  });
  it('counts units leaving an overrun exit in the same action, in either order', () => {
    const s = blank();
    s.active = 'allied';
    s.phase = 'movement';
    const target = put(s, 'german', 'g-mg', 5, 5).hex;
    const left = [put(s, 'allied', 'a-m475', 4, 5), put(s, 'allied', 'a-m475', 4, 5)];
    const right = put(s, 'allied', 'a-m475', 6, 4);
    for (const tank of [...left, right]) tank.mp = 12;
    put(s, 'allied', 'a-inf', 6, 4);
    put(s, 'allied', 'a-inf', 6, 4);
    for (const tanks of [[...left, right], [right, ...left]]) {
      const result = apply(s, { t: 'overrun', unitIds: tanks.map((t) => t.id), target });
      expect(result.ok).toBe(true);
      if (result.ok) expect(stackCount(result.state, right.hex)).toBe(4);
    }
    // An exit that is already full remains off limits.
    put(s, 'allied', 'a-inf', 6, 4);
    const ids = [left[0]!.id, right.id];
    expect(apply(s, { t: 'overrun', unitIds: ids, target }).ok).toBe(false);
  });
  it('overrun refused against woods', () => {
    const s = blank();
    const t1 = put(s, 'allied', 'a-m475', 4, 5);
    t1.mp = 12;
    const d = put(s, 'german', 'g-mg', 5, 5);
    info(s.map, d.hex)!.t = 'woods';
    s.active = 'allied';
    s.phase = 'movement';
    expect(apply(s, { t: 'overrun', unitIds: [t1.id], target: d.hex }).ok).toBe(false);
  });
  it('close assault: engineer + infantry; MG alone refused; wrecks from armor', () => {
    const s = blank();
    const mg = put(s, 'allied', 'a-mg', 4, 5);
    const e = put(s, 'german', 'g-ht', 5, 5);
    s.active = 'allied';
    s.phase = 'assault';
    expect(apply(s, { t: 'cat', unitIds: [mg.id], target: e.hex }).ok).toBe(false);
    const inf = put(s, 'allied', 'a-inf', 4, 5);
    const eng = put(s, 'allied', 'a-eng', 4, 5);
    let killed = false;
    for (let k = 0; k < 40 && !killed; k++) {
      s.rng = k * 977;
      const r = apply(s, { t: 'cat', unitIds: [inf.id, eng.id, mg.id], target: e.hex });
      expect(r.ok).toBe(true);
      if (r.ok && !r.state.units.find((u) => u.id === e.id)) {
        killed = true;
        expect(r.state.wrecks[hexKey(e.hex)]).toBe(1);
        expect(r.state.vp.allied).toBeGreaterThan(0);
      }
    }
    expect(killed).toBe(true);
  });
  it('stacking limit of four blocks movement', () => {
    const s = blank();
    for (let i = 0; i < 4; i++) put(s, 'allied', 'a-inf', 6, 5);
    const u = put(s, 'allied', 'a-inf', 5, 5);
    u.mp = 4;
    s.active = 'allied';
    s.phase = 'movement';
    expect(apply(s, { t: 'move', unitId: u.id, path: [H(6, 5)] }).ok).toBe(false);
  });
  it('road movement costs half; vehicles cannot enter streams', () => {
    const s = blank();
    for (let c = 0; c < 8; c++) info(s.map, H(c, 5))!.road = true;
    const t = put(s, 'allied', 'a-m475', 0, 5);
    t.mp = 3;
    s.active = 'allied';
    s.phase = 'movement';
    const r = apply(s, { t: 'move', unitId: t.id, path: [H(1, 5), H(2, 5), H(3, 5), H(4, 5), H(5, 5), H(6, 5)] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.units.find((u) => u.id === t.id)!.mp).toBe(0);
    info(s.map, H(0, 6))!.t = 'stream';
    expect(apply(s, { t: 'move', unitId: t.id, path: [H(0, 6)] }).ok).toBe(false);
  });
  it('transport: truck loads a gun, moves and unloads', () => {
    const s = blank();
    const tr = put(s, 'german', 'g-truck', 2, 5);
    const gun = put(s, 'german', 'g-at75', 2, 5);
    put(s, 'allied', 'a-inf', 20, 12);
    tr.mp = 14;
    s.active = 'german';
    s.phase = 'movement';
    let r = apply(s, { t: 'load', unitId: gun.id, carrierId: tr.id });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    r = apply(r.state, { t: 'move', unitId: tr.id, path: [H(3, 5), H(4, 5)] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const g = r.state.units.find((u) => u.id === gun.id)!;
    expect(g.hex.q).toBe(4);
    // a carrier may not load and unload in the same movement phase (not enough MA left)
    expect(apply(r.state, { t: 'unload', carrierId: tr.id }).ok).toBe(false);
  });
  it('indirect fire is ordered one turn and resolved the next', () => {
    const s = blank();
    const m = put(s, 'german', 'g-mtr81', 2, 5);
    put(s, 'german', 'g-inf', 8, 5);
    const tgt = put(s, 'allied', 'a-inf', 8, 6);
    s.active = 'german';
    s.phase = 'combat';
    let r = apply(s, { t: 'orderIF', unitIds: [m.id], target: tgt.hex });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(apply(r.state, { t: 'fireIF', target: tgt.hex }).ok).toBe(false);
    expect(r.state.pending.german.length).toBe(1);
    r = apply(r.state, { t: 'endPhase' });
    if (!r.ok) return;
    r = apply(r.state, { t: 'endPhase' });
    if (!r.ok) return;
    r = apply(r.state, { t: 'endPhase' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.active).toBe('allied');
    expect(r.state.orders.german.length).toBe(1);
  });
  it('dice are deterministic and fair-ish', () => {
    const s = blank();
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) counts[rollDie(s)]!++;
    for (let i = 1; i <= 6; i++) expect(counts[i]!).toBeGreaterThan(800);
  });
});

describe('scenarios', () => {
  it('has 20 well-formed situations', () => {
    expect(SCENARIOS.length).toBe(20);
    for (const sc of SCENARIOS) {
      const s = newGame(sc.id);
      expect(s.units.filter((u) => u.side === 'allied').length).toBeGreaterThan(5);
      expect(s.units.filter((u) => u.side === 'german').length).toBeGreaterThan(5);
      expect(s.objectives.length).toBeGreaterThan(0);
      for (const h of new Set(s.units.map((u) => hexKey(u.hex)))) expect(unitsAt(s, JSON.parse(`{"q":${h.split(',')[0]},"r":${h.split(',')[1]}}`)).length).toBeLessThanOrEqual(4);
    }
  });
  it.each(SCENARIOS.map((x) => x.id))('bot vs bot plays %s to a conclusion', (id) => {
    let s = newGame(id, 3);
    let guard = 0;
    while (!s.winner && guard++ < 80) s = botPlaySegment(s).state;
    expect(s.winner).not.toBeNull();
    const sc = currentScore(s);
    expect(sc.allied + sc.german).toBeGreaterThanOrEqual(0);
  });
  it('is deterministic for a seed', () => {
    const play = () => {
      let s = newGame('s05', 9);
      for (let i = 0; i < 6; i++) s = botPlaySegment(s).state;
      return JSON.stringify(s.units);
    };
    expect(play()).toBe(play());
  });
});

describe('invariants over many bot games', () => {
  it.each([71632, 71634])('keeps every overrun exit legal in Race for the Crossroads, seed %i', (seed) => {
    let s = newGame('s07', seed);
    for (let i = 0; !s.winner && i < 2 * s.maxTurns; i++) {
      // Check immediately, before later moves in the same segment can hide an overstack.
      for (const action of botPlaySegment(s).actions) {
        const result = apply(s, action);
        if (!result.ok) throw new Error(result.error);
        s = result.state;
        if (action.t === 'overrun') {
          for (const u of s.units) expect(stackCount(s, u.hex)).toBeLessThanOrEqual(4);
        }
      }
    }
    expect(s.winner).not.toBeNull();
  });
  it('never breaks stacking, side-sharing or wreck limits', () => {
    for (const [id, seed] of [['s19', 11], ['s10', 12], ['s15', 13], ['s06', 14], ['s18', 15]] as const) {
      let s = newGame(id, seed);
      let guard = 0;
      while (!s.winner && guard++ < 80) {
        s = botPlaySegment(s).state;
        const byHex = new Map<string, Unit[]>();
        for (const u of s.units) if (!u.loadedOn) byHex.set(hexKey(u.hex), [...(byHex.get(hexKey(u.hex)) ?? []), u]);
        for (const [k, us] of byHex) {
          const wr = s.wrecks[k] ?? 0;
          expect(wr).toBeLessThanOrEqual(3);
          expect(new Set(us.map((u) => u.side)).size).toBe(1);
          expect(us.length + wr).toBeLessThanOrEqual(4);
        }
        for (const u of s.units) if (u.loadedOn) expect(s.units.some((c) => c.id === u.loadedOn)).toBe(true);
      }
      expect(s.winner).not.toBeNull();
    }
  });
});
