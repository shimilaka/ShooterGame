# NEON ROGUE — Roguelite FPS

A neon-soaked **first-person** roguelite shooter built with **vanilla JS**, a custom **raycasting 3D engine** on HTML5 Canvas, and the **Web Audio API**. Zero dependencies, zero assets — everything (textures, sprites, sounds, music) is generated procedurally at runtime.

## Play

Open [`index.html`](index.html) in a modern browser (or run `npm start` and visit `http://localhost:8000`). Click **CLICK TO INITIALIZE** — this captures the mouse (pointer lock).

| Input | Action |
|---|---|
| `WASD` | Move (relative to view) |
| Mouse | Look around |
| Click / Hold | Shoot |
| `Space` | Dash (brief i-frames, 2 charges) |
| `P` / `ESC` | Pause (releases pointer lock) |

## The engine

A Wolfenstein/Doom-style pseudo-3D renderer written from scratch (`js/engine.js`):

- **DDA raycast walls** with distance fog, side shading, panel seams, and neon trim
- **Per-pixel floor casting** with a glowing grid that recedes into the fog
- **Billboard sprites** (enemies, projectiles, pickups, explosions) depth-sorted against a per-column **z-buffer**, so they correctly hide behind walls
- **Procedurally generated arena** each run — scattered pillars and blocks for cover
- Enemies use **line-of-sight** checks, wall-sliding collision, and obstacle avoidance

## Roguelite loop

- Survive endless waves; every 5th wave is a **boss** with radial bursts, aimed spreads, and summons.
- After each wave, pick **1 of 3 augment cards** (Common → Legendary). Effects **stack multiplicatively** and **combine into synergies**:
  - ❄ **Cryo Rounds** + 🧊 **Shatter** → slowed enemies take double damage and burst into ice shards on death.
  - ⚡ **Volt Rounds** + 🔋 **Overcharge** → chain lightning jumps further and hits harder.
  - 💥 **Explosive Rounds** + 🕳 **Singularity** → impacts spawn black holes that drag enemies into the blast.
  - 🌀 **Elemental Fusion** (Legendary) → Fire + Ice + Lightning on every bullet at once.
- 31 augments across 5 rarities, including risk/reward picks like 🗡 **Glass Cannon** and 💀 **Death's Gambit**.
- Your weapon's glow color shifts with your dominant element.

## Features

- **Procedural audio** — every sound effect and the dark-synthwave music loop are synthesized at runtime. No audio files. Toggle with the SOUND button.
- **FPS game feel** — weapon bob, recoil, muzzle flash, hit markers (gold on crit), dynamic crosshair spread, tracers, screen shake, damage numbers projected into 3D space, and bullet-time on dash.
- **Enemy variety** — grunts, runners, tanks, ranged shooters, suicide bombers, and multi-pattern bosses.
- Even the **start menu is a live 3D flythrough** of the arena.

## Project layout

```
index.html        — shell + HUD/menus
css/style.css     — neon UI styling
js/audio.js       — procedural sound engine + music sequencer
js/upgrades.js    — utils, input (pointer lock), and all augment definitions
js/engine.js      — grid map, raycasting renderer, procedural sprite factory
js/entities.js    — player, bullets, enemies, particles, effects (world space)
js/game.js        — game loop, waves, upgrade rolls, FPS render pipeline, weapon
test/smoke-test.js— headless test: stubs DOM/Audio, asserts engine math + full runs
```

## Tests

```
npm test
```

The smoke test runs the entire game headlessly in Node with stubbed browser APIs and asserts: map collision & wall sliding, line-of-sight, projection math (depth, centering, culling, height), wall raycast distances, bullet ricochets, pointer-lock look/pause/resume, full combat frames with all 6 enemy types, all 31 upgrades active simultaneously, wave-clear → card-pick flow, death/restart, boss waves, and the maxed-out-upgrades edge case.
