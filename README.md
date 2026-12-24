# NEON ROGUE — Roguelite Horror FPS

A first-person roguelite shooter set in a dying facility, built with **vanilla JS**, a custom **raycasting engine** on HTML5 Canvas, and the **Web Audio API**. Zero dependencies and zero assets: textures, creatures, sounds, and ambience are generated procedurally.

## Play

Open [`index.html`](index.html) in a modern browser, or run `npm start` and visit `http://localhost:8000`. Click **ENTER THE FACILITY** to capture the mouse.

| Input | Action |
|---|---|
| `WASD` | Move relative to view |
| Mouse | Look (pointer lock) |
| Click / Hold | Shoot |
| `Space` | Dash with brief i-frames |
| `P` / `ESC` | Pause / release pointer lock |

## Horror presentation

- **Flashlight-driven visibility** with a soft cone, distance fog, subtle flicker, heavy vignette, and film grain.
- **Procedurally textured facility** — concrete, rust, panel seams, grime, wall drips, ceiling pipes, and persistent blood pools that remain fixed in world space.
- **Animated creature billboards** — husks, crawlers, brutes, spitters, bloaters, and the Warden, with walk cycles, floor anchoring, hit reactions, and elemental tints.
- **Physical feedback** — a detailed suppressed weapon with gloved hands, bob, recoil, muzzle flash and smoke, wet impacts, body falls, gore, and blood on the camera at low health.
- **Procedural horror audio** — facility drones, distant metal, whispers, footsteps, proximity heartbeat, growls, spawn rifts, and dissonant boss stingers. No audio files.

## Anti-warping / anti-popping fixes

- Spawn searches return `null` instead of jumping to an arbitrary fallback. Failed searches delay the spawn.
- Enemies materialize at a **fixed, telegraphed rift**, fade in, and cannot move, deal damage, or take damage until materialization finishes.
- Spawn selection prefers distant points outside the player’s clear view; boss summons stay near the boss and away from the player.
- Generated maps seal unreachable pockets. A **flow field** guides enemies around obstacles with smoothed turning.
- Movement and projectiles are **substepped**, preventing wall tunneling even at high upgrade-driven speeds.
- Enemy separation is speed-capped, drones use frame-rate-independent follow movement, and pickups cannot be collected through walls.
- Sprites use near-plane and distance fades; tracers, particles, health bars, and damage numbers share the wall z-buffer instead of appearing through geometry.
- Resize preserves the exact aspect ratio, the first pointer-lock mouse event is ignored, and extreme mouse deltas are clamped.
- World textures are deterministic and cached to prevent shimmer; sprites are prewarmed to avoid first-appearance hitches.

## Roguelite loop

Survive endless incidents; every fifth is a **Warden boss**. After each incident, choose one of three augment cards. Effects stack multiplicatively and combine into synergies:

- ❄ **Cryo Rounds + 🧊 Shatter** — slowed enemies take double damage and burst into ice shards.
- ⚡ **Volt Rounds + 🔋 Overcharge** — chain lightning jumps further and hits harder.
- 💥 **Explosive Rounds + 🕳 Singularity** — impacts create black holes that drag enemies into the blast.
- 🌀 **Elemental Fusion** — Fire, Ice, and Lightning on every bullet.

There are 31 augments across five rarities, including risk/reward picks such as **Glass Cannon** and **Death’s Gambit**.

## Project layout

```
index.html         — shell + HUD/menus
css/style.css      — facility/horror UI styling
js/audio.js        — procedural horror sound engine
js/upgrades.js     — utils, pointer-lock input, augment definitions
js/engine.js       — map, flow field, raycasting renderer, creature sprites
js/entities.js     — player, projectiles, enemies, materialization, effects
js/game.js         — game loop, waves, spawning, atmosphere, render pipeline
test/smoke-test.js — headless regression suite
```

## Tests

```
npm test
```

The suite runs the real game code headlessly with stubbed browser APIs. It covers projection and aspect math, exact wall distances, stable framebuffers, collision and wall sliding, high-speed tunneling, LOS, flow-field navigation, pointer-lock deltas, spawn positioning and materialization, near-plane/overlay fades, full combat with every enemy type, all 31 augments active together, separation limits, card picks, pause/resume, death/restart, boss waves, and edge cases.
