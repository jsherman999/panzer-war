# Panzer War

[Play Panzer War in your browser](https://jsherman999.github.io/panzer-war/)

A browser game of WWII platoon-level armored combat on the Western Front, 1944–45, built on the same engine, monorepo layout and UI approach as [Squad War](https://github.com/jsherman999/squadleader) (pure-TypeScript rules engine + hex library + scripted computer opponent + React/canvas UI). The rules follow *Panzer Leader*'s system (250 m hexes, six-minute turns, platoon/battery counters, odds-ratio CRT, direct/indirect fire, overrun, close assault, transport) on original boards and counters.

![battle](docs/screenshots/battle.png)

## Run it

```bash
npm i -g pnpm   # or corepack enable
pnpm install
pnpm dev        # http://localhost:5173
pnpm check      # lint + typecheck + tests
./check.sh      # everything incl. production build and the Chromium smoke test
```

Browser smoke test (Playwright 1.65.0, Chromium): `cd e2e && npm i && node run.mjs` after `vite build`.

## What's in it

| Package | Contents |
|---|---|
| `packages/hex` | Hex maths (flat-top, axial coords), geometry, seeded RNG (shared with Squad War) |
| `packages/pl` | The game: unit/terrain/CRT data, geomorphic board generator (four 12×8 sections A–D → 24×16 map), line of sight, rules engine (`apply(state, action)`), 20 situations, computer opponent |
| `apps/web` | React UI: scenario menu, canvas board (pan/zoom), battle panel with fire/overrun/assault previews, LOS lab, log, rules & tables page, autosave |

### Game features
* **20 situations** (meeting engagements, ambushes, village fights, minefields, artillery duels, breakout, supply column, the full combined-arms game…) with objectives (★ VP) plus kill points.
* **Sequence of play**: Combat (minefields → indirect fire ordered last turn → direct fire → new indirect orders) → Movement (incl. overruns, loading/unloading) → Close Assault; both players per turn; units turn face-up at the end of their owner's segment.
* **Combat**: odds ratio rounded down, 1-2 … 6-1 CRT with N/D/X results, weapons effectiveness chart (A/H/I/M classes, half-range doubling, armored vs soft targets, towns as armored targets, `*` infantry range), high-ground halving and its exceptions, terrain die modifiers, spotting for woods/towns, scatter for unspotted indirect fire and per-unit division of indirect strength, overrun (+1 column, −2 die, exit hex, clear terrain only), close assault (−2, engineer+infantry bonus, Allied MG only with infantry), minefields (2-1), wrecks (max 3), stacking limit 4.
* **Movement**: road rate ½ MP, slopes/hills/woods costs, streams (infantry roll 1–3, vehicles need a bridge), carriers (trucks, halftracks) with half/full-MA loading, passengers share fate with carriers.
* **Play modes**: you vs the computer (either side), two-player hot-seat, or watch computer vs computer. Deterministic dice from a seed.
* **LOS lab**: toggle LOS to see what the selected unit (or hovered hex) can see.

### Not implemented (documented deviations)
See [docs/rulings.md](docs/rulings.md): air phase / fighter-bombers / anti-aircraft, fortifications and blocks, smoke, opportunity fire, quick-time and the Macro Game are not modelled. Unit factors are reconstructed (the counter art isn't machine-readable) and tuned to the rulebook's worked examples. Forces are auto-deployed in setup zones rather than hand placed.

## GitHub Pages

The [Pages workflow](.github/workflows/pages.yml) runs lint, type checking and tests on every push to `main`. After those pass, it builds the game with `BASE_PATH=/panzer-war/` and publishes `apps/web/dist`. To redeploy the same commit, run **Deploy Panzer War to GitHub Pages** from the Actions tab on `main`.

## Sources
Rules: *Panzer Leader* Rules, Errata, References rev 9a (attached). Original board and scenario content here are generated, not the published maps.
