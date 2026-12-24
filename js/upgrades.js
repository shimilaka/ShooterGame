'use strict';
/* ==================================================================
   NEON ROGUE — Utils, Input, and Upgrade (augment) definitions
   ================================================================== */

/* ==================== UTIL ==================== */
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const dist = (ax, ay, bx, by) => Math.sqrt(dist2(ax, ay, bx, by));
const angleTo = (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax);
const chance = p => Math.random() < p;
const turnToward = (current, target, maxDelta) => {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + clamp(delta, -maxDelta, maxDelta);
};

/* ==================== INPUT ==================== */
const Input = {
  keys: {},
  mouse: { down: false, dx: 0, dy: 0 },
  locked: false,
  skipNextMove: false,
  canvas: null,
  init(canvas) {
    this.canvas = canvas;
    window.addEventListener('keydown', e => {
      this.keys[e.code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
    document.addEventListener('mousemove', e => {
      if (!this.locked) return;
      if (this.skipNextMove) { this.skipNextMove = false; return; }
      this.mouse.dx += clamp(e.movementX || 0, -200, 200);
      this.mouse.dy += clamp(e.movementY || 0, -200, 200);
    });
    document.addEventListener('mousedown', e => { if (e.button === 0) this.mouse.down = true; });
    document.addEventListener('mouseup', e => { if (e.button === 0) this.mouse.down = false; });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.skipNextMove = true;
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  },
  requestLock() {
    if (this.canvas && this.canvas.requestPointerLock) this.canvas.requestPointerLock();
  },
  consumeDelta() {
    const d = { dx: this.mouse.dx, dy: this.mouse.dy };
    this.mouse.dx = 0; this.mouse.dy = 0;
    return d;
  }
};

/* ==================== RARITY ==================== */
const RARITY = {
  common:    { name: 'Common',    weight: 100, color: '#c8d0da' },
  uncommon:  { name: 'Uncommon',  weight: 55,  color: '#39ff88' },
  rare:      { name: 'Rare',      weight: 28,  color: '#4da6ff' },
  epic:      { name: 'Epic',      weight: 12,  color: '#b026ff' },
  legendary: { name: 'Legendary', weight: 4,   color: '#ff8c00' },
};

/* ==================== UPGRADES ==================== */
// Effects stack multiplicatively and combine into synergies.
// synergyWith: owning one of these ids flags the card as a synergy pick
// and doubles its roll weight.
const UPGRADES = [
  // ---- COMMON ----
  { id: 'rapid', name: 'Rapid Fire', icon: '⚡', rarity: 'common', maxStacks: 5, tags: ['offense'],
    desc: '+25% fire rate.',
    apply: p => { p.fireRateMult *= 1.25; } },
  { id: 'heavy', name: 'Heavy Rounds', icon: '🔩', rarity: 'common', maxStacks: 5, tags: ['offense'],
    desc: '+30% bullet damage.',
    apply: p => { p.damageMult *= 1.3; } },
  { id: 'swift', name: 'Swift Boots', icon: '👟', rarity: 'common', maxStacks: 4, tags: ['mobility'],
    desc: '+12% move speed.',
    apply: p => { p.speedMult *= 1.12; } },
  { id: 'vitality', name: 'Vitality', icon: '❤️', rarity: 'common', maxStacks: 5, tags: ['defense'],
    desc: '+25 max HP and heal 25.',
    apply: p => { p.maxHp += 25; p.hp = Math.min(p.maxHp, p.hp + 25); } },
  { id: 'quickdash', name: 'Quick Dash', icon: '💨', rarity: 'common', maxStacks: 3, tags: ['mobility'],
    desc: '-20% dash cooldown.',
    apply: p => { p.dashCdMult *= 0.8; } },
  { id: 'velocity', name: 'Hyper Velocity', icon: '➤', rarity: 'common', maxStacks: 4, tags: ['offense'],
    desc: '+25% bullet speed and range.',
    apply: p => { p.bulletSpeedMult *= 1.25; p.bulletRangeMult *= 1.25; } },

  // ---- UNCOMMON ----
  { id: 'split', name: 'Split Shot', icon: '⑂', rarity: 'uncommon', maxStacks: 3, tags: ['offense', 'multishot'],
    desc: '+1 projectile per shot, slightly wider spread.',
    apply: p => { p.extraProjectiles += 1; p.spread += 0.09; } },
  { id: 'pierce', name: 'Piercing Rounds', icon: '↟', rarity: 'uncommon', maxStacks: 3, tags: ['offense'],
    desc: 'Bullets pierce +1 enemy.',
    apply: p => { p.pierce += 1; } },
  { id: 'hollow', name: 'Hollow Point', icon: '◎', rarity: 'uncommon', maxStacks: 4, tags: ['offense', 'crit'],
    desc: '+12% crit chance. Crits deal 2x damage.',
    apply: p => { p.critChance = Math.min(0.9, p.critChance + 0.12); } },
  { id: 'regen', name: 'Regeneration', icon: '✚', rarity: 'uncommon', maxStacks: 4, tags: ['defense'],
    desc: 'Regenerate 1 HP per second.',
    apply: p => { p.regen += 1; } },
  { id: 'blink', name: 'Blink Strike', icon: '✦', rarity: 'uncommon', maxStacks: 3, tags: ['mobility', 'explosive'],
    desc: 'Dashing detonates an explosion at your departure point.',
    apply: p => { p.blinkStrike += 1; } },
  { id: 'scavenger', name: 'Scavenger', icon: '⛃', rarity: 'uncommon', maxStacks: 3, tags: ['utility'],
    desc: '+30% pickup radius, +15% score gain.',
    apply: p => { p.pickupRadiusMult *= 1.3; p.scoreMult *= 1.15; } },
  { id: 'steady', name: 'Steady Aim', icon: '➹', rarity: 'uncommon', maxStacks: 3, tags: ['offense'],
    desc: '-35% spread, +10% bullet speed.',
    apply: p => { p.spread = Math.max(0, p.spread * 0.65); p.bulletSpeedMult *= 1.1; } },

  // ---- RARE ----
  { id: 'explosive', name: 'Explosive Rounds', icon: '💥', rarity: 'rare', maxStacks: 3, tags: ['offense', 'explosive', 'fire'],
    desc: 'Bullets explode on impact, dealing 60% damage in an area.',
    apply: p => { p.explosive += 1; } },
  { id: 'cryo', name: 'Cryo Rounds', icon: '❄', rarity: 'rare', maxStacks: 3, tags: ['offense', 'ice'],
    desc: 'Hits slow enemies by 35% for 2s.',
    apply: p => { p.cryo += 1; } },
  { id: 'volt', name: 'Volt Rounds', icon: '⚡', rarity: 'rare', maxStacks: 3, tags: ['offense', 'lightning'],
    desc: 'Hits have a 30% chance to chain lightning to a nearby enemy.',
    apply: p => { p.volt += 1; } },
  { id: 'vampiric', name: 'Vampiric', icon: '🩸', rarity: 'rare', maxStacks: 3, tags: ['defense', 'sustain'],
    desc: 'Heal for 4% of damage dealt.',
    apply: p => { p.lifesteal += 0.04; } },
  { id: 'berserker', name: 'Berserker', icon: '😠', rarity: 'rare', maxStacks: 1, tags: ['offense'],
    desc: 'Deal up to +80% damage as your HP drops.',
    apply: p => { p.berserker = true; } },
  { id: 'ricochet', name: 'Ricochet', icon: '⤴', rarity: 'rare', maxStacks: 2, tags: ['offense'],
    desc: 'Bullets bounce off arena walls +1 time.',
    apply: p => { p.ricochet += 1; } },
  { id: 'orbit', name: 'Orbital Drone', icon: '🛰', rarity: 'rare', maxStacks: 3, tags: ['offense', 'drone'],
    desc: 'A drone orbits you, firing at nearby enemies.',
    apply: p => { p.drones += 1; } },

  // ---- EPIC ----
  { id: 'shatter', name: 'Shatter', icon: '🧊', rarity: 'epic', maxStacks: 2, tags: ['offense', 'ice'],
    desc: '+100% damage to slowed enemies. They burst into ice shards on death.',
    synergyWith: ['cryo'],
    apply: p => { p.shatter += 1; } },
  { id: 'overcharge', name: 'Overcharge', icon: '🔋', rarity: 'epic', maxStacks: 2, tags: ['offense', 'lightning'],
    desc: 'Chain lightning jumps +2 times and deals +60% damage.',
    synergyWith: ['volt'],
    apply: p => { p.overcharge += 1; } },
  { id: 'glass', name: 'Glass Cannon', icon: '🗡', rarity: 'epic', maxStacks: 1, tags: ['offense', 'risk'],
    desc: '+120% damage, but -40% max HP.',
    apply: p => { p.damageMult *= 2.2; p.maxHp = Math.max(30, Math.floor(p.maxHp * 0.6)); p.hp = Math.min(p.hp, p.maxHp); } },
  { id: 'bullettime', name: 'Bullet Time', icon: '🕐', rarity: 'epic', maxStacks: 2, tags: ['mobility', 'time'],
    desc: 'Dashing slows time by 55% for 2s.',
    apply: p => { p.bulletTime += 1; } },
  { id: 'phoenix', name: 'Phoenix Heart', icon: '🔥', rarity: 'epic', maxStacks: 1, tags: ['defense', 'revive', 'fire'],
    desc: 'Revive once per run with 60% HP in a fiery explosion.',
    apply: p => { p.phoenix += 1; } },
  { id: 'artillery', name: 'Artillery', icon: '🎯', rarity: 'epic', maxStacks: 3, tags: ['offense', 'explosive'],
    desc: 'Every 3s, a shell bombards the area near your cursor.',
    apply: p => { p.artillery += 1; } },

  // ---- LEGENDARY ----
  { id: 'bullethell', name: 'Bullet Hell', icon: '🌌', rarity: 'legendary', maxStacks: 2, tags: ['offense', 'multishot'],
    desc: '+3 projectiles and +40% fire rate, but -25% damage per bullet.',
    apply: p => { p.extraProjectiles += 3; p.fireRateMult *= 1.4; p.damageMult *= 0.75; p.spread += 0.14; } },
  { id: 'singularity', name: 'Singularity', icon: '🕳', rarity: 'legendary', maxStacks: 1, tags: ['offense', 'explosive', 'void'],
    desc: 'Bullet impacts can spawn a micro black hole that pulls enemies in, then explodes.',
    synergyWith: ['explosive'],
    apply: p => { p.singularity = true; } },
  { id: 'fusion', name: 'Elemental Fusion', icon: '🌀', rarity: 'legendary', maxStacks: 1, tags: ['offense', 'fire', 'ice', 'lightning'],
    desc: 'Your bullets gain Fire, Ice AND Lightning effects simultaneously.',
    synergyWith: ['cryo', 'volt', 'explosive'],
    apply: p => { p.fusion = true; p.cryo = Math.max(p.cryo, 1); p.volt = Math.max(p.volt, 1); p.explosive = Math.max(p.explosive, 1); } },
  { id: 'gambit', name: "Death's Gambit", icon: '💀', rarity: 'legendary', maxStacks: 1, tags: ['offense', 'risk'],
    desc: '+150% damage and +60% fire rate. Each shot costs 0.5 HP.',
    apply: p => { p.damageMult *= 2.5; p.fireRateMult *= 1.6; p.hpDrainPerShot += 0.5; } },
  { id: 'timefracture', name: 'Time Fracture', icon: '⌛', rarity: 'legendary', maxStacks: 1, tags: ['time', 'utility'],
    desc: 'Kills have a 15% chance to freeze all enemies for 1.5s.',
    apply: p => { p.timeFracture = true; } },
];
