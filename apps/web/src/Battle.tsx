import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Hex, type HexKey, hexDistance, hexKey, isAdjacent } from '@panzerwar/hex';
import {
  CRT,
  ODDS_COLUMNS,
  T,
  apply,
  allHexes,
  botPlaySegment,
  cargoOf,
  currentScore,
  directAS,
  effectiveDS,
  enemiesAt,
  fireTargets,
  getUnit,
  hasLos,
  hexInfo,
  hexLabel,
  oddsColumn,
  overrunExit,
  reachable,
  unitsAt,
  type Action,
  type GameEvent,
  type GameState,
  type Side,
  type Unit,
} from '@panzerwar/pl';
import { Board, type Overlay } from './Board';

export interface Controllers {
  allied: 'human' | 'bot';
  german: 'human' | 'bot';
}
const PHASE_NAME = { combat: 'Combat', movement: 'Movement', assault: 'Close Assault' } as const;
const PHASE_HELP = {
  combat: 'Select units (shift-click to add more), then click an enemy hex to preview direct fire. Artillery/mortars: “Order indirect fire” (resolves next turn). Units that fire cannot move.',
  movement: 'Select a unit — blue hexes are reachable. Click one to move. Armor next to a clear-terrain enemy may overrun. Trucks/halftracks load and unload passengers.',
  assault: 'Infantry & engineers adjacent to an enemy hex may close assault. Select them and click the enemy hex.',
} as const;
const sideName = (s: Side) => (s === 'allied' ? 'Allied' : 'German');

type Preview = { kind: 'fire' | 'overrun' | 'cat'; target: Hex; targetIds: string[] | null };

export function Battle(props: { initial: GameState; controllers: Controllers; onExit: () => void; onChange: (g: GameState) => void }) {
  const [g, setG] = useState<GameState>(props.initial);
  const [sel, setSel] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [ifMode, setIfMode] = useState(false);
  const [msg, setMsg] = useState<string>('');
  const [flash, setFlash] = useState<GameEvent[]>([]);
  const [losOn, setLosOn] = useState(false);
  const [hover, setHover] = useState<Hex | null>(null);
  const [thinking, setThinking] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const gRef = useRef(g);
  gRef.current = g;

  const ctl = props.controllers;
  const humanTurn = ctl[g.active] === 'human' && !g.winner;
  const bothHuman = ctl.allied === 'human' && ctl.german === 'human';
  const viewer: Side | null = bothHuman ? g.active : ctl.allied === 'human' ? 'allied' : ctl.german === 'human' ? 'german' : null;

  const commit = useCallback(
    (next: GameState, events: GameEvent[]) => {
      setG(next);
      props.onChange(next);
      const fl = events.filter((e) => e.hex && e.from);
      setFlash(fl);
      if (fl.length) window.setTimeout(() => setFlash((cur) => (cur === fl ? [] : cur)), 2600);
    },
    [props],
  );
  const act = useCallback(
    (a: Action): boolean => {
      const r = apply(gRef.current, a);
      if (!r.ok) {
        setMsg(r.error);
        return false;
      }
      setMsg(r.events.map((e) => e.text).join(' ') || '');
      commit(r.state, r.events);
      return true;
    },
    [commit],
  );

  // computer-controlled side plays its segment
  useEffect(() => {
    if (g.winner || ctl[g.active] !== 'bot') return;
    setThinking(true);
    setSel([]);
    setPreview(null);
    const id = window.setTimeout(() => {
      const r = botPlaySegment(gRef.current);
      setThinking(false);
      setMsg(`${sideName(gRef.current.active)} (computer) played ${r.actions.length} actions.`);
      commit(r.state, r.events);
    }, 900);
    return () => {
      window.clearTimeout(id);
      setThinking(false);
    };
  }, [g.active, g.turn, g.winner, ctl, commit]);

  const selUnits = useMemo(() => sel.map((id) => getUnit(g, id)).filter((u): u is Unit => !!u && u.side === g.active), [sel, g]);

  const overlay: Overlay = useMemo(() => {
    const ov: Overlay = { flash };
    if (!humanTurn) return ov;
    if (g.phase === 'movement' && selUnits.length === 1) {
      const r = reachable(g, selUnits[0]!);
      ov.reach = new Set(r.keys());
    }
    const tg = new Set<HexKey>();
    if (g.phase === 'combat') for (const u of selUnits) for (const h of fireTargets(g, u)) tg.add(hexKey(h));
    if (g.phase === 'movement') {
      for (const u of selUnits)
        if (T(u).overrun !== 'none' && !u.fired && !u.dispersed)
          for (const e of g.units) if (e.side !== u.side && !e.loadedOn && isAdjacent(e.hex, u.hex)) {
            const ex = overrunExit(u.hex, e.hex);
            if (hexInfo(g, e.hex).t === 'clear' && ex && enemiesAt(g, ex, u.side).length === 0) tg.add(hexKey(e.hex));
          }
    }
    if (g.phase === 'assault') for (const u of selUnits) if (T(u).cat_assault || T(u).cat === 'mg') for (const e of g.units) if (e.side !== u.side && !e.loadedOn && isAdjacent(e.hex, u.hex)) tg.add(hexKey(e.hex));
    ov.targets = tg;
    ov.orders = [...g.pending[g.active], ...g.orders[g.active]].map((o) => o.target);
    const origin = selUnits[0]?.hex ?? null;
    if (losOn && (origin || hover)) {
      const o = origin ?? hover!;
      const seen = new Set<HexKey>();
      for (const h of allHexes(g.map)) if (hasLos(g.map, o, h)) seen.add(hexKey(h));
      ov.los = { seen, origin: o };
    }
    ov.selHex = selUnits[0] ? hexKey(selUnits[0].hex) : null;
    return ov;
  }, [g, selUnits, humanTurn, flash, losOn, hover]);

  const onHex = (h: Hex, shift: boolean) => {
    if (!humanTurn) return;
    const here = unitsAt(g, h);
    const own = here.filter((u) => u.side === g.active);
    const foes = here.filter((u) => u.side !== g.active);
    if (ifMode && selUnits.length) {
      if (act({ t: 'orderIF', unitIds: selUnits.map((u) => u.id), target: h })) setIfMode(false);
      return;
    }
    if (foes.length && selUnits.length) {
      const kind = g.phase === 'combat' ? 'fire' : g.phase === 'movement' ? 'overrun' : 'cat';
      setPreview({ kind, target: h, targetIds: null });
      return;
    }
    if (own.length) {
      const ids = own.map((u) => u.id);
      if (shift) setSel((s) => (ids.every((i) => s.includes(i)) ? s.filter((i) => !ids.includes(i)) : [...new Set([...s, ...ids])]));
      else setSel(ids);
      setPreview(null);
      return;
    }
    if (g.phase === 'movement' && selUnits.length === 1) {
      const r = reachable(g, selUnits[0]!).get(hexKey(h));
      if (r) {
        act({ t: 'move', unitId: selUnits[0]!.id, path: r.path });
        return;
      }
    }
    setSel([]);
    setPreview(null);
  };

  const endPhase = () => {
    setSel([]);
    setPreview(null);
    setIfMode(false);
    act({ t: 'endPhase' });
  };

  // ---- preview ----
  const pv = useMemo(() => {
    if (!preview || !humanTurn) return null;
    const foes = enemiesAt(g, preview.target, g.active);
    if (!foes.length) return null;
    const town = hexInfo(g, preview.target).t === 'town';
    const targets = preview.targetIds && !town ? foes.filter((f) => preview.targetIds!.includes(f.id)) : foes;
    const ds = targets.reduce((a, t) => a + effectiveDS(g, t), 0);
    const rows: { u: Unit; as: number; note: string; ok: boolean; why?: string }[] = [];
    let total = 0;
    let col: number;
    let extra = '';
    if (preview.kind === 'fire') {
      for (const u of selUnits) {
        const c = directAS(g, u, preview.target, targets);
        rows.push({ u, as: c.as, note: c.note, ok: c.ok, why: c.reason });
        if (c.ok) total += c.as;
      }
      col = total > 0 ? oddsColumn(total, ds) : -1;
    } else if (preview.kind === 'overrun') {
      for (const u of selUnits) {
        const ok = T(u).overrun !== 'none' && isAdjacent(u.hex, preview.target) && !u.fired && !u.dispersed;
        rows.push({ u, as: T(u).as, note: 'printed AS', ok, why: ok ? undefined : 'cannot overrun' });
        if (ok) total += T(u).as;
      }
      col = Math.min(6, oddsColumn(total, ds) + 1);
      extra = 'Odds raised one column; die −2.';
    } else {
      for (const u of selUnits) {
        const ok = (T(u).cat_assault || (T(u).cat === 'mg' && u.side === 'allied')) && isAdjacent(u.hex, preview.target) && !u.fired && !u.dispersed && !u.rode;
        rows.push({ u, as: T(u).as, note: 'printed AS', ok, why: ok ? undefined : 'cannot assault' });
        if (ok) total += T(u).as;
      }
      col = oddsColumn(total, ds);
      const okU = rows.filter((r) => r.ok).map((r) => r.u);
      if (okU.some((u) => T(u).cat === 'engineer') && okU.some((u) => T(u).cat === 'infantry')) {
        col = Math.min(6, col + 1);
        extra = 'Engineer + infantry: odds raised one column; ';
      }
      extra += 'die −2.';
    }
    return { foes, targets, ds, rows, total, col, extra, town };
  }, [preview, g, selUnits, humanTurn]);

  const resolve = () => {
    if (!preview || !pv) return;
    const ids = pv.rows.filter((r) => r.ok).map((r) => r.u.id);
    if (!ids.length) {
      setMsg('No selected unit can make that attack.');
      return;
    }
    const a: Action =
      preview.kind === 'fire'
        ? { t: 'fire', unitIds: ids, target: preview.target, targetIds: preview.targetIds ?? undefined }
        : preview.kind === 'overrun'
          ? { t: 'overrun', unitIds: ids, target: preview.target }
          : { t: 'cat', unitIds: ids, target: preview.target };
    if (act(a)) {
      setPreview(null);
      setSel((s) => s.filter((i) => !!getUnit(gRef.current, i)));
    }
  };

  const score = currentScore(g);
  const hoverInfo = hover && g.map.hexes[hexKey(hover)] ? { h: hover, i: hexInfo(g, hover), us: unitsAt(g, hover) } : null;
  const orders = g.orders[g.active];

  return (
    <div className="battle">
      <Board g={g} sel={new Set(sel)} overlay={overlay} viewer={viewer} onHex={onHex} onHover={setHover} />
      <aside className="panel">
        <div className="status">
          <div className="row">
            <b>{g.name}</b>
            <button onClick={props.onExit}>Menu</button>
          </div>
          <div className={`turnbar ${g.active}`} data-testid="turnbar">
            Turn {Math.min(g.turn, g.maxTurns)}/{g.maxTurns} · {sideName(g.active)}
            {ctl[g.active] === 'bot' ? ' (computer)' : ''}
          </div>
          <div className="phases">
            {(['combat', 'movement', 'assault'] as const).map((p) => (
              <span key={p} className={g.phase === p ? 'on' : ''}>
                {PHASE_NAME[p]}
              </span>
            ))}
          </div>
          <div className="score">
            <span className="a">Allied {score.allied}</span>
            <span className="g">German {score.german}</span>
            <span className="dim">
              (kills {g.vp.allied}/{g.vp.german})
            </span>
          </div>
          <div className="buttons">
            <button className="primary" disabled={!humanTurn} onClick={endPhase} data-testid="end-phase">
              {g.phase === 'assault' ? 'End turn ⏎' : 'End phase →'}
            </button>
            <button className={losOn ? 'on' : ''} onClick={() => setLosOn((v) => !v)} title="Line-of-sight lab: shows what the selected unit (or hovered hex) can see">
              LOS
            </button>
            <button onClick={() => setShowHelp((v) => !v)}>?</button>
          </div>
          {thinking && <div className="think">Computer is moving…</div>}
          {humanTurn && <div className="help">{PHASE_HELP[g.phase]}</div>}
          {msg && <div className="msg" data-testid="msg">{msg}</div>}
        </div>

        {humanTurn && g.phase === 'combat' && orders.length > 0 && (
          <div className="box">
            <h4>Indirect fire ready</h4>
            {orders.map((o, i) => (
              <div key={i} className="row">
                <span>
                  {o.unitIds.length} unit(s) → {hexLabel(o.target)}
                </span>
                <button onClick={() => act({ t: 'fireIF', target: o.target })}>Fire</button>
              </div>
            ))}
          </div>
        )}

        {humanTurn && selUnits.length > 0 && (
          <div className="box">
            <h4>Selected ({selUnits.length})</h4>
            {selUnits.map((u) => (
              <UnitRow key={u.id} g={g} u={u} act={act} onDeselect={() => setSel((s) => s.filter((i) => i !== u.id))} />
            ))}
            <div className="buttons">
              {g.phase === 'combat' && selUnits.every((u) => T(u).indirect && !u.dispersed) && (
                <button className={ifMode ? 'on' : ''} onClick={() => setIfMode((v) => !v)}>
                  {ifMode ? 'Click target hex…' : 'Order indirect fire'}
                </button>
              )}
              {g.phase === 'combat' &&
                selUnits.some((u) => g.pending[u.side].some((o) => o.unitIds.includes(u.id))) &&
                selUnits.map((u) => (
                  <button key={u.id} onClick={() => act({ t: 'cancelOrder', unitId: u.id })}>
                    Cancel order
                  </button>
                ))}
              {g.phase === 'movement' &&
                selUnits.map((u) =>
                  T(u).carrier ? (
                    cargoOf(g, u.id) ? (
                      <button key={u.id} onClick={() => act({ t: 'unload', carrierId: u.id })}>
                        Unload {T(cargoOf(g, u.id)!).name}
                      </button>
                    ) : (
                      unitsAt(g, u.hex)
                        .filter((p) => p.id !== u.id && p.side === u.side && T(p).passenger && !p.moved)
                        .map((p) => (
                          <button key={p.id} onClick={() => act({ t: 'load', unitId: p.id, carrierId: u.id })}>
                            Load {T(p).name}
                          </button>
                        ))
                    )
                  ) : null,
                )}
            </div>
          </div>
        )}

        {pv && preview && (
          <div className="box preview" data-testid="preview">
            <h4>
              {preview.kind === 'fire' ? 'Direct fire' : preview.kind === 'overrun' ? 'Overrun' : 'Close assault'} → {hexLabel(preview.target)}
            </h4>
            {pv.rows.map((r) => (
              <div key={r.u.id} className={r.ok ? '' : 'bad'}>
                {T(r.u).name}: {r.ok ? `${r.as}${r.note ? ` (${r.note})` : ''}` : r.why}
              </div>
            ))}
            {preview.kind === 'fire' && !pv.town && pv.foes.length > 1 && (
              <div className="targets">
                Target:
                {pv.foes.map((f) => {
                  const on = !preview.targetIds || preview.targetIds.includes(f.id);
                  return (
                    <label key={f.id}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const cur = preview.targetIds ?? pv.foes.map((x) => x.id);
                          const next = on ? cur.filter((i) => i !== f.id) : [...cur, f.id];
                          setPreview({ ...preview, targetIds: next.length ? next : cur });
                        }}
                      />
                      {T(f).name} (DS {effectiveDS(g, f)})
                    </label>
                  );
                })}
              </div>
            )}
            {pv.town && preview.kind === 'fire' && <div className="dim">Units in town must be attacked as one combined defense.</div>}
            <div className="odds">
              AS {Number.isInteger(pv.total) ? pv.total : pv.total.toFixed(1)} vs DS {pv.ds} →{' '}
              <b>{pv.col < 0 ? 'no attack' : ODDS_COLUMNS[pv.col]}</b>
            </div>
            {pv.extra && <div className="dim">{pv.extra}</div>}
            <div className="buttons">
              <button className="primary" onClick={resolve} disabled={pv.col < 0} data-testid="resolve">
                Roll the die
              </button>
              <button onClick={() => setPreview(null)}>Cancel</button>
            </div>
          </div>
        )}

        {hoverInfo && (
          <div className="box hover">
            <b>{hexLabel(hoverInfo.h)}</b> {hoverInfo.i.t}
            {hoverInfo.i.elev === 1 ? ' · slope' : hoverInfo.i.elev === 2 ? ' · hilltop' : ''}
            {hoverInfo.i.road ? ' · road' : ''}
            {hoverInfo.i.bridge ? ' · bridge' : ''}
            {hoverInfo.us.length > 0 && (
              <div className="dim">{hoverInfo.us.map((u) => `${T(u).name}${u.dispersed ? ' (disp.)' : ''}`).join(', ')}</div>
            )}
          </div>
        )}

        <Log g={g} />
      </aside>
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
      {g.winner && <GameOver g={g} onExit={props.onExit} />}
    </div>
  );
}

function UnitRow(props: { g: GameState; u: Unit; act: (a: Action) => boolean; onDeselect: () => void }) {
  const { u, g } = props;
  const t = T(u);
  const cargo = cargoOf(g, u.id);
  const ordered = g.pending[u.side].some((o) => o.unitIds.includes(u.id)) || g.orders[u.side].some((o) => o.unitIds.includes(u.id));
  return (
    <div className="unit" onClick={props.onDeselect} title="Click to deselect">
      <b>{t.name}</b> <span className="dim">{t.as}-{t.ds}-{t.range}{t.star ? '*' : ''}-{t.ma} {t.weapon}{t.indirect ? '(ind.)' : ''}</span>
      <div className="dim">
        {hexLabel(u.hex)} · MP {u.mp}
        {u.dispersed ? ' · DISPERSED' : ''}
        {u.fired ? ' · fired' : ''}
        {ordered ? ' · IF order' : ''}
        {cargo ? ` · carrying ${T(cargo).name}` : ''}
      </div>
    </div>
  );
}

function Log({ g }: { g: GameState }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [g.log.length]);
  return (
    <div className="log" ref={ref} data-testid="log">
      {g.log.slice(-120).map((e, i) => (
        <div key={i} className={`ev ${e.kind} ${e.side}`}>
          {e.text}
        </div>
      ))}
    </div>
  );
}

function GameOver({ g, onExit }: { g: GameState; onExit: () => void }) {
  const sc = currentScore(g);
  return (
    <div className="modal" data-testid="gameover">
      <div className="card">
        <h2>{g.winner === 'draw' ? 'Draw' : `${sideName(g.winner as Side)} victory`}</h2>
        <p>
          Allied {sc.allied} — German {sc.german}
        </p>
        <p className="dim">Kill points {g.vp.allied}/{g.vp.german} plus held objectives.</p>
        <button className="primary" onClick={onExit}>
          Back to menu
        </button>
      </div>
    </div>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal" onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <h2>How to play</h2>
        <ul>
          <li>Each player segment: Combat → Movement → Close Assault; then the other side moves. A turn is both segments.</li>
          <li>Click your units to select (shift-click to add). Fire combines attack strength against the target’s defense; ratios round down in the defender’s favour.</li>
          <li>Units that fire cannot move. Mortars/howitzers can order indirect fire for next turn.</li>
          <li>Overrun: armor drives through clear-terrain enemies (+1 odds column, −2 die). Close assault: −2 die; engineer + infantry raise the odds.</li>
          <li>Score: destroyed enemy units + ★ objectives held at the end. Drag to pan, wheel to zoom, LOS button shows line of sight.</li>
        </ul>
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
export { CRT, hexDistance };
