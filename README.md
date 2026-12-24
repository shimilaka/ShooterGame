# NEON ROGUE — Roguelite Arena Shooter

A neon-soaked, top-down roguelite shooter built with **HTML5 Canvas**, the **Web Audio API**, and vanilla JS. Zero dependencies — clone and open `index.html` in a browser.

## Play

Open [`index.html`](index.html) in any modern browser. Click **INITIALIZE** to start.

| Input | Action |
|---|---|
| `WASD` | Move |
| Mouse | Aim |
| Click / Hold | Shoot |
| `Space` | Dash (brief i-frames, 2 charges) |
| `P` | Pause |

## Roguelite loop

- Survive endless waves; every 5th wave is a **boss**.
- After each wave, pick **1 of 3 augment cards** (Common → Legendary).
- Effects **stack multiplicatively** and **combine into synergies**:
  - ❄ **Cryo Rounds** + 🧊 **Shatter** → slowed enemies take double damage and burst into ice shards on death.
  - ⚡ **Volt Rounds** + 🔋 **Overcharge** → chain lightning jumps further and hits harder.
  - 💥 **Explosive Rounds** + 🕳 **Singularity** → impacts spawn black holes that drag enemies into the blast.
  - 🌀 **Elemental Fusion** (Legendary) → Fire + Ice + Lightning on every bullet at once.
- 30 augments across 5 rarities, including risk/reward picks like 🗡 **Glass Cannon** and 💀 **Death's Gambit**.

## Features

- **Procedural audio** — every sound effect and the dark-synthwave music loop are synthesized at runtime with the Web Audio API. No audio files. Toggle with the SOUND button.
- **Juice** — screen shake, hit flashes, floating damage numbers, crit callouts, combo counter, particle explosions, bullet trails, and a bullet-time effect on dash.
- **Enemy variety** — grunts, runners, tanks, ranged shooters, suicide bombers, and multi-pattern bosses.

## Project layout

```
index.html      — shell + HUD/menus
css/style.css   — neon UI styling
js/audio.js     — procedural sound engine + music sequencer
js/upgrades.js  — utils, input, and all augment definitions
js/entities.js  — player, bullets, enemies, particles, effects
js/game.js      — game loop, waves, upgrade rolls, rendering
```
