# Rulings and deviations

Interpretation calls made by the engine (`packages/pl/src/engine.ts`).

* **Boards**: four generated geomorphic sections (A hedgerow farmland, B hills, C town + stream, D woods/stream/swamp) joined 2×2. Terrain per hex: clear, woods, town, stream, swamp, with elevation 0/1/2 (ground/slope/hilltop), roads and bridges. The rulebook's hex-side obstacle symbols are replaced by an elevation model: a hex obstructs LOS if its height (elevation + 15 m for woods/towns) rises above the straight sight line; a woods/town hex adjacent to the lower end of an up/down shot hides it (rules VII.J.2–3); hilltop-to-hilltop sees over ridges; adjacent hexes always see each other; units never block.
* **CRT**: results N (none), D (dispersed), X (eliminated). Rolls below 1 (overrun/close-assault −2) are one step better. A dispersed unit hit by D again is unaffected.
* **Terrain modifiers**: woods, town, swamp add +1 to the die roll against the attacker's favour; slopes and hilltops halve direct fire per rule VII.H.
* **Spotting**: a unit in woods/town may be fired on at range only if an undispersed friendly unit is adjacent or it fired last segment while visible to a friendly undispersed unit ("spotted" marker).
* **Transport**: loading/unloading costs half the carrier's MA (heavy guns ≥88mm: all of it). Carriers may not load and unload in one phase (insufficient MA). Passengers may not move or close-assault in the segment they ride.
* **Victory**: end of the last turn — kill points (≈ (AS+DS)/4 per unit) plus objective points for each ★ hex last occupied; immediate win if the enemy has no combat units.
* **Omitted**: air phase, anti-aircraft, fortifications/blocks, smoke shell concentrations, opportunity fire, quick-time, macro game, hand placement. The bot does not use transport.
* **Unit factors** are reconstructed: the printed counter values are in artwork. They are calibrated to the rules' examples (Hetzer 12 AS, M4/75 DS 9, StuG range, engineer DS 10, 120mm mortar 15 AS…). The Cromwell uses MA 12 per the generally accepted correction.
