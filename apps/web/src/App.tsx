import { useEffect, useState } from 'react';
import { CRT, ODDS_COLUMNS, SCENARIOS, TERRAIN, UNIT_LIST, newGame, type GameState, type Side } from '@panzerwar/pl';
import { Battle, type Controllers } from './Battle';

const SAVE_KEY = 'panzerwar.save.v1';
interface Save {
  g: GameState;
  controllers: Controllers;
}
function loadSave(): Save | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? (JSON.parse(raw) as Save) : null;
  } catch {
    return null;
  }
}

type Mode = 'allied' | 'german' | 'hot' | 'watch';
const MODES: Record<Mode, Controllers> = {
  allied: { allied: 'human', german: 'bot' },
  german: { allied: 'bot', german: 'human' },
  hot: { allied: 'human', german: 'human' },
  watch: { allied: 'bot', german: 'bot' },
};

export function App() {
  const [session, setSession] = useState<Save | null>(null);
  const [page, setPage] = useState<'menu' | 'rules'>(location.hash === '#/rules' ? 'rules' : 'menu');
  useEffect(() => {
    const f = () => setPage(location.hash === '#/rules' ? 'rules' : 'menu');
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  if (session)
    return (
      <Battle
        key={session.g.scenarioId + session.g.rng}
        initial={session.g}
        controllers={session.controllers}
        onChange={(g) => {
          try {
            localStorage.setItem(SAVE_KEY, JSON.stringify({ g, controllers: session.controllers }));
          } catch {
            /* storage full or unavailable */
          }
        }}
        onExit={() => setSession(null)}
      />
    );
  if (page === 'rules') return <Reference />;
  return <Menu onStart={setSession} />;
}

function Menu({ onStart }: { onStart: (s: Save) => void }) {
  const [sid, setSid] = useState('s01');
  const [mode, setMode] = useState<Mode>('allied');
  const [seed, setSeed] = useState(1);
  const save = loadSave();
  const sc = SCENARIOS.find((s) => s.id === sid)!;
  return (
    <div className="menu">
      <header>
        <h1>PANZER WAR</h1>
        <p>Tactical armored combat on the Western Front, 1944–45. Platoon-sized units, 250-metre hexes, six-minute turns.</p>
        <nav>
          <a href="#/rules">Rules & tables</a>
        </nav>
      </header>
      <div className="menu-body">
        <div className="scenarios" data-testid="scenarios">
          {SCENARIOS.map((s) => (
            <button key={s.id} className={`sc ${s.id === sid ? 'on' : ''}`} onClick={() => setSid(s.id)} data-testid={`sc-${s.id}`}>
              <b>{s.number}. {s.name}</b>
              <span>
                {s.turns} turns · {s.allied.units.reduce((a, u) => a + u[1], 0)} Allied vs {s.german.units.reduce((a, u) => a + u[1], 0)} German
              </span>
            </button>
          ))}
        </div>
        <div className="detail">
          <h2>
            Situation {sc.number}: {sc.name}
          </h2>
          <p>{sc.blurb}</p>
          <p className="dim">
            {sc.first === 'allied' ? 'Allied' : 'German'} moves first. {sc.allied.role === 'attack' ? 'Allied attack' : 'Allied defend'}; {sc.german.role === 'attack' ? 'German attack' : 'German defend'}. Hold the ★ objectives (
            {sc.objectives} × {sc.objectiveVp} VP) and destroy enemy units.
          </p>
          <ForceList title="Allied" f={sc.allied.units} />
          <ForceList title="German" f={sc.german.units} />
          <div className="modes">
            {(
              [
                ['allied', 'Play Allied vs computer'],
                ['german', 'Play German vs computer'],
                ['hot', 'Two players (hot-seat)'],
                ['watch', 'Watch computer vs computer'],
              ] as [Mode, string][]
            ).map(([m, label]) => (
              <label key={m}>
                <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} /> {label}
              </label>
            ))}
          </div>
          <label>
            Dice seed <input type="number" value={seed} min={1} onChange={(e) => setSeed(Math.max(1, Number(e.target.value) || 1))} style={{ width: 80 }} />
          </label>
          <div className="buttons">
            <button className="primary" data-testid="start" onClick={() => onStart({ g: newGame(sid, seed), controllers: MODES[mode] })}>
              Start battle
            </button>
            {save && !save.g.winner && (
              <button data-testid="continue" onClick={() => onStart(save)}>
                Continue: {save.g.name}, turn {save.g.turn}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ForceList({ title, f }: { title: string; f: [string, number][] }) {
  return (
    <div className="force">
      <b>{title}:</b>{' '}
      {f
        .map(([id, n]) => `${n}× ${UNIT_LIST.find((t) => t.id === id)!.name}`)
        .join(', ')}
    </div>
  );
}

export function Reference() {
  const sev: Record<string, string> = { N: '—', D: 'D', X: 'X' };
  return (
    <div className="menu ref">
      <header>
        <h1>Rules & tables</h1>
        <nav>
          <a href="#/">← Back</a>
        </nav>
      </header>
      <section>
        <h2>Sequence of play</h2>
        <ol>
          <li>
            <b>Combat phase</b> — minefields attack; resolve indirect fire ordered last turn; direct fire; write new indirect orders. Firing units are inverted and may not move.
          </li>
          <li>
            <b>Movement phase</b> — move vehicular and other units; overrun with armor; load/unload carriers.
          </li>
          <li>
            <b>Close assault phase</b> — infantry and engineers adjacent to the enemy may assault (−2 die).
          </li>
          <li>Then the other player repeats; a full turn is both segments. All units turn face-up at the end of their owner’s segment.</li>
        </ol>
        <h2>Combat Results Table</h2>
        <table>
          <thead>
            <tr>
              <th>Die</th>
              {ODDS_COLUMNS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3, 4, 5].map((r) => (
              <tr key={r}>
                <td>{r + 1}</td>
                {CRT.map((col, i) => (
                  <td key={i} className={`res-${col[r]}`}>
                    {sev[col[r]!]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="dim">— no effect · D dispersed (inverted: no move, fire or load until its owner’s segment ends) · X eliminated (armor leaves a wreck). Odds round down in the defender’s favour; die rolls below 1 improve the result one step.</p>
        <h2>Weapons effectiveness</h2>
        <ul>
          <li>
            <b>A (armor piercing)</b>: ×2 vs armored targets at half range or less; ×½ vs non-armored. 20mm: normal to 6 hexes, ½ beyond.
          </li>
          <li>
            <b>H / M (HE, mortars)</b>: ×½ vs armored unless a direct-fire H at 6 hexes or less. Towns count as armored targets.
          </li>
          <li>
            <b>I (infantry weapons)</b>: cannot fire at armor — close assault only. * range: fire to double range at ½ AS.
          </li>
          <li>Direct fire at units on slopes/hilltops is halved (exceptions: hilltop vs hilltop, adjacent vs slope). Indirect fire is never halved for elevation.</li>
        </ul>
        <h2>Terrain</h2>
        <table>
          <thead>
            <tr>
              <th>Terrain</th>
              <th>Foot MP</th>
              <th>Vehicle MP</th>
              <th>Defender die mod.</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(TERRAIN).map(([k, t]) => (
              <tr key={k}>
                <td>{t.name}</td>
                <td>{t.foot}</td>
                <td>{Number.isFinite(t.veh) ? t.veh : 'bridge only'}</td>
                <td>{t.dieMod ? `+${t.dieMod}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="dim">Roads cost ½ MP per hex (stacks of ≤2 other units). Slope costs 2, hilltop 3. Streams: infantry roll 1–3 to enter; vehicles need a bridge. Stacking limit 4 (wrecks count). Woods and towns hide units unless spotted.</p>
        <h2>Units (AS–DS–Range–MA)</h2>
        <table>
          <thead>
            <tr>
              <th>Side</th>
              <th>Unit</th>
              <th>Class</th>
              <th>AS</th>
              <th>DS</th>
              <th>Range</th>
              <th>MA</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {UNIT_LIST.map((t) => (
              <tr key={t.id}>
                <td>{(t.side as Side) === 'allied' ? 'Allied' : 'German'}</td>
                <td>{t.name}</td>
                <td>
                  {t.indirect ? `(${t.weapon})` : t.weapon}
                </td>
                <td>{t.as}</td>
                <td>{t.ds}</td>
                <td>
                  {t.range}
                  {t.star ? '*' : ''}
                </td>
                <td>{t.ma}</td>
                <td>{[t.armored ? 'armored' : 'soft', t.carrier ? 'carrier' : '', t.overrun !== 'none' ? (t.overrun === 'na' ? 'overrun (soft)' : 'overrun') : '', t.cat_assault ? 'CAT' : ''].filter(Boolean).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
