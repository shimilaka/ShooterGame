'use strict';
/* ==================================================================
   NEON ROGUE — Main game orchestration
   ================================================================== */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const Game = {
  W: 0, H: 0,
  state: 'menu', // menu | playing | upgrade | paused | gameover
  time: 0,
  timeScale: 1,
  timeScaleTarget: 1,
  shake: 0,
  shakeX: 0, shakeY: 0,
  flash: 0,
  flashColor: '255,255,255',

  player: null,
  bullets: [],
  enemyBullets: [],
  enemies: [],
  particles: [],
  pickups: [],
  texts: [],
  effects: [],
  drones: [],

  wave: 0,
  waveActive: false,
  spawnQueue: [],
  spawnTimer: 0,
  score: 0,
  combo: 0,
  comboTimer: 0,
  kills: 0,
  runTime: 0,
  upgradeStacks: {},
  artilleryTimer: 0,
  lastT: 0,

  init() {
    this.resize();
    window.addEventListener('resize', () => this.resize());
    Input.init(canvas);

    document.getElementById('start-btn').addEventListener('click', () => this.startRun());
    document.getElementById('restart-btn').addEventListener('click', () => this.startRun());
    document.getElementById('mute-btn').addEventListener('click', () => {
      Audio.setMuted(!Audio.muted);
      document.getElementById('mute-btn').textContent = Audio.muted ? 'SOUND: OFF' : 'SOUND: ON';
    });
    window.addEventListener('keydown', e => {
      if (e.code === 'KeyP' && (this.state === 'playing' || this.state === 'paused')) {
        this.state = this.state === 'playing' ? 'paused' : 'playing';
        if (this.state === 'paused') this.announce('PAUSED', '#ffffff', 999);
        else document.getElementById('announce').style.opacity = '0';
      }
    });

    requestAnimationFrame(t => this.loop(t));
  },

  resize() {
    this.W = canvas.width = window.innerWidth;
    this.H = canvas.height = window.innerHeight;
  },

  announce(text, color, dur) {
    const el = document.getElementById('announce');
    el.textContent = text;
    el.style.color = color || '#fff';
    el.style.textShadow = `0 0 32px ${color || '#fff'}`;
    el.style.transition = 'none';
    el.style.opacity = '1';
    el.style.transform = 'translate(-50%, -50%) scale(1.2)';
    requestAnimationFrame(() => {
      el.style.transition = `opacity ${dur || 1}s ease-out, transform ${dur || 1}s ease-out`;
      el.style.opacity = '0';
      el.style.transform = 'translate(-50%, -50%) scale(1)';
    });
  },

  /* ---------------- RUN LIFECYCLE ---------------- */
  startRun() {
    Audio.init();
    Audio.resume();
    Audio.startMusic();
    document.getElementById('start-screen').classList.add('hidden');
    document.getElementById('game-over').classList.add('hidden');
    document.getElementById('upgrade-screen').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('mute-btn').classList.remove('hidden');

    this.player = new Player(this.W / 2, this.H / 2);
    this.bullets = []; this.enemyBullets = []; this.enemies = [];
    this.particles = []; this.pickups = []; this.texts = []; this.effects = [];
    this.drones = [];
    this.wave = 0; this.score = 0; this.combo = 0; this.comboTimer = 0;
    this.kills = 0; this.runTime = 0; this.upgradeStacks = {};
    this.timeScale = 1; this.timeScaleTarget = 1;
    this.artilleryTimer = 0;
    this.state = 'playing';
    this.updateBuffList();
    this.nextWave();
  },

  nextWave() {
    this.wave++;
    this.waveActive = true;
    this.spawnQueue = this.buildWave(this.wave);
    this.spawnTimer = 0;
    Audio.waveStart(this.wave);
    Audio.intensity = Math.min(1, this.wave / 15);
    const isBoss = this.wave % 5 === 0;
    this.announce(isBoss ? '⚠ BOSS WAVE ⚠' : `WAVE ${this.wave}`,
      isBoss ? '#ff3355' : '#00f0ff', 1.4);
    this.updateHud();
  },

  buildWave(n) {
    const q = [];
    const isBoss = n % 5 === 0;
    if (isBoss) {
      q.push({ type: 'boss', delay: 1.5 });
      const adds = Math.floor(n / 5) * 2;
      for (let i = 0; i < adds; i++) q.push({ type: pick(['grunt', 'runner']), delay: 2 + i * 1.2 });
      return q;
    }
    const budget = 4 + n * 2.2;
    let spent = 0;
    let t = 0.5;
    const pool = [
      { type: 'grunt', cost: 1 },
      { type: 'runner', cost: 1.2, minWave: 2 },
      { type: 'tank', cost: 3, minWave: 3 },
      { type: 'shooter', cost: 2.5, minWave: 4 },
      { type: 'bomber', cost: 2, minWave: 5 },
    ].filter(e => n >= (e.minWave || 1));
    while (spent < budget) {
      const e = pick(pool);
      if (spent + e.cost > budget + 1) break;
      q.push({ type: e.type, delay: t });
      spent += e.cost;
      t += rand(0.25, 0.7);
    }
    return q;
  },

  endWave() {
    this.waveActive = false;
    if (this.player) this.player.hp = Math.min(this.player.maxHp, this.player.hp + 10);
    if (this.wave % 5 === 0) this.score += 500 * this.wave;
    setTimeout(() => this.showUpgrades(), 600);
  },

  gameOver() {
    if (this.state === 'gameover') return;
    this.state = 'gameover';
    Audio.gameOver();
    Audio.stopMusic();
    document.getElementById('go-title').textContent = 'GAME OVER';
    document.getElementById('go-title').style.color = '#ff3355';
    document.getElementById('final-stats').innerHTML =
      `WAVE REACHED: <b>${this.wave}</b><br>` +
      `ENEMIES DESTROYED: <b>${this.kills}</b><br>` +
      `FINAL SCORE: <b>${Math.floor(this.score).toLocaleString()}</b><br>` +
      `SURVIVED: <b>${this.runTime.toFixed(1)}s</b>`;
    document.getElementById('game-over').classList.remove('hidden');
    document.getElementById('hud').classList.add('hidden');
  },

  /* ---------------- UPGRADES ---------------- */
  showUpgrades() {
    if (this.state === 'gameover') return;
    this.state = 'upgrade';
    Audio.upgrade();

    const choices = this.rollUpgrades(3);
    if (choices.length === 0) {
      // All augments maxed — grant a bonus cache instead of softlocking.
      this.score += 1000 * this.wave;
      this.player.hp = this.player.maxHp;
      this.announce('FULLY AUGMENTED  +' + (1000 * this.wave), '#ffd700', 1.5);
      this.state = 'playing';
      this.nextWave();
      return;
    }
    const cardsEl = document.getElementById('cards');
    cardsEl.innerHTML = '';

    choices.forEach(u => {
      const stacks = this.upgradeStacks[u.id] || 0;
      const hasSynergy = u.synergyWith && u.synergyWith.some(id => (this.upgradeStacks[id] || 0) > 0);
      const card = document.createElement('div');
      card.className = `card rarity-${u.rarity}`;
      card.innerHTML = `
        <div class="icon">${u.icon}</div>
        <div class="name">${u.name}</div>
        <div class="rarity">${RARITY[u.rarity].name}</div>
        <div class="desc">${u.desc}</div>
        ${hasSynergy ? '<div class="synergy">⚡ SYNERGY ACTIVE</div>' : ''}
        ${stacks > 0 ? `<div class="stack">Owned: ${stacks}/${u.maxStacks}</div>` : ''}
      `;
      card.addEventListener('click', () => this.chooseUpgrade(u));
      cardsEl.appendChild(card);
    });

    document.getElementById('upgrade-screen').classList.remove('hidden');
  },

  rollUpgrades(n) {
    const pool = UPGRADES.filter(u => (this.upgradeStacks[u.id] || 0) < u.maxStacks);
    const choices = [];
    const used = new Set();
    let guaranteeRare = this.wave >= 3 && this.wave % 2 === 1;
    for (let i = 0; i < n; i++) {
      let candidate = null;
      if (guaranteeRare && i === 0) {
        const rarePool = pool.filter(u => ['rare', 'epic', 'legendary'].includes(u.rarity) && !used.has(u.id));
        if (rarePool.length) { candidate = this.weightedPick(rarePool); guaranteeRare = false; }
      }
      if (!candidate) {
        candidate = this.weightedPick(pool.filter(u => !used.has(u.id)));
      }
      if (!candidate) break;
      used.add(candidate.id);
      choices.push(candidate);
    }
    return choices;
  },

  weightedPick(pool) {
    if (!pool || pool.length === 0) return null;
    const weights = pool.map(u => {
      let w = RARITY[u.rarity].weight;
      if (u.synergyWith && u.synergyWith.some(id => (this.upgradeStacks[id] || 0) > 0)) w *= 2.2;
      return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  },

  chooseUpgrade(u) {
    this.upgradeStacks[u.id] = (this.upgradeStacks[u.id] || 0) + 1;
    u.apply(this.player, this);
    this.player.recalcStats();
    if (u.id === 'orbit') this.syncDrones();
    Audio.pickup();
    document.getElementById('upgrade-screen').classList.add('hidden');
    this.state = 'playing';
    this.updateBuffList();
    this.nextWave();
  },

  syncDrones() {
    while (this.drones.length < this.player.drones) {
      this.drones.push({ angle: (this.drones.length / Math.max(1, this.player.drones)) * TAU, cd: 0, dist: 70, x: undefined, y: undefined });
    }
  },

  updateBuffList() {
    const el = document.getElementById('buff-list');
    el.innerHTML = '';
    Object.entries(this.upgradeStacks).forEach(([id, stacks]) => {
      const u = UPGRADES.find(x => x.id === id);
      if (!u) return;
      const chip = document.createElement('span');
      chip.className = 'buff-chip';
      chip.style.color = RARITY[u.rarity].color;
      chip.style.borderColor = RARITY[u.rarity].color + '55';
      chip.textContent = `${u.icon} ${u.name}${stacks > 1 ? ' x' + stacks : ''}`;
      el.appendChild(chip);
    });
  },

  updateHud() {
    if (!this.player) return;
    const p = this.player;
    document.getElementById('hp-bar').style.width = `${clamp(p.hp / p.maxHp, 0, 1) * 100}%`;
    document.getElementById('hp-text').textContent = `${Math.max(0, Math.ceil(p.hp))} / ${p.maxHp}`;
    document.getElementById('wave-label').textContent = `WAVE ${this.wave}`;
    document.getElementById('wave-sub').textContent = `ENEMIES: ${this.enemies.length + this.spawnQueue.length}`;
    document.getElementById('score-label').textContent = Math.floor(this.score).toLocaleString();
    document.getElementById('stat-dmg').textContent = p.damage.toFixed(1);
    document.getElementById('stat-rate').textContent = p.fireRate.toFixed(1);
    document.getElementById('stat-spd').textContent = p.speedMult.toFixed(2) + 'x';

    const pips = document.getElementById('dash-pips');
    if (pips.children.length !== p.maxDashes) {
      pips.innerHTML = '';
      for (let i = 0; i < p.maxDashes; i++) {
        const d = document.createElement('div');
        d.className = 'dash-pip';
        pips.appendChild(d);
      }
    }
    for (let i = 0; i < pips.children.length; i++) {
      pips.children[i].classList.toggle('ready', i < p.dashCharges);
    }

    const comboEl = document.getElementById('combo-label');
    if (this.combo > 1) {
      comboEl.style.opacity = '1';
      comboEl.textContent = `${this.combo}x COMBO`;
    } else {
      comboEl.style.opacity = '0';
    }
  },

  /* ---------------- MAIN LOOP ---------------- */
  loop(t) {
    const dtReal = Math.min(0.05, (t - (this.lastT || t)) / 1000);
    this.lastT = t;

    this.timeScale = lerp(this.timeScale, this.timeScaleTarget, 0.12);
    if (Math.abs(this.timeScale - this.timeScaleTarget) < 0.01) this.timeScale = this.timeScaleTarget;
    const dt = dtReal * this.timeScale;

    if (this.state === 'playing') {
      this.time += dt;
      this.runTime += dtReal;
      this.update(dt, dtReal);
    } else if (this.state === 'menu') {
      this.updateMenuBg(dtReal);
    }

    this.shake = Math.max(0, this.shake - dtReal * 30);
    this.shakeX = rand(-1, 1) * this.shake;
    this.shakeY = rand(-1, 1) * this.shake;
    this.flash = Math.max(0, this.flash - dtReal * 3);

    this.render();
    requestAnimationFrame(tt => this.loop(tt));
  },

  updateMenuBg(dt) {
    if (chance(0.3)) {
      this.particles.push(new Particle(
        rand(0, this.W), this.H + 10,
        rand(-10, 10), rand(-40, -15),
        pick(['#00f0ff', '#ff2bd6', '#b026ff']), rand(1, 2.5), rand(3, 6), 1
      ));
    }
    this.updateParticles(dt);
  },

  update(dt, dtReal) {
    const p = this.player;
    if (!p) return;

    if (this.comboTimer > 0) {
      this.comboTimer -= dtReal;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    if (p.bulletTimeTimer > 0) {
      p.bulletTimeTimer -= dtReal;
      this.timeScaleTarget = Math.pow(0.45, p.bulletTime);
      if (p.bulletTimeTimer <= 0) this.timeScaleTarget = 1;
    }

    p.update(dt, this);

    // spawning
    if (this.waveActive && this.spawnQueue.length > 0) {
      this.spawnTimer += dt;
      while (this.spawnQueue.length > 0 && this.spawnQueue[0].delay <= this.spawnTimer) {
        const s = this.spawnQueue.shift();
        this.spawnEnemy(s.type);
      }
    }

    // wave cleared?
    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0 && !p.dead) {
      this.endWave();
    }

    this.updateBullets(dt);
    this.updateEnemyBullets(dt);
    this.updateEnemies(dt);
    this.updateDrones(dt);
    this.updateParticles(dt);
    this.updatePickups(dt);
    this.updateTexts(dt);
    this.updateEffects(dt);

    // artillery
    if (p.artillery > 0 && !p.dead) {
      this.artilleryTimer -= dt;
      if (this.artilleryTimer <= 0) {
        this.artilleryTimer = 3 / p.artillery;
        const tx = clamp(Input.mouse.x + rand(-60, 60), 40, this.W - 40);
        const ty = clamp(Input.mouse.y + rand(-60, 60), 40, this.H - 40);
        this.effects.push(new ArtilleryStrike(tx, ty, 0.8, p));
      }
    }

    // regen
    if (p.regen > 0 && p.hp < p.maxHp && !p.dead) {
      p.hp = Math.min(p.maxHp, p.hp + p.regen * dt);
    }

    this.updateHud();
  },

  /* ---------------- SPAWNING ---------------- */
  spawnEnemy(type) {
    const p = this.player;
    let x, y, tries = 0;
    do {
      const edge = randInt(0, 3);
      const m = 60;
      if (edge === 0) { x = rand(0, this.W); y = m; }
      else if (edge === 1) { x = this.W - m; y = rand(0, this.H); }
      else if (edge === 2) { x = rand(0, this.W); y = this.H - m; }
      else { x = m; y = rand(0, this.H); }
      tries++;
    } while (p && dist(x, y, p.x, p.y) < 250 && tries < 20);
    this.enemies.push(new Enemy(x, y, type, this.wave));
    for (let i = 0; i < 12; i++) {
      const a = rand(0, TAU);
      this.particles.push(new Particle(x, y, Math.cos(a) * rand(50, 150), Math.sin(a) * rand(50, 150), '#ff3355', rand(1, 3), rand(0.3, 0.6), 0.9));
    }
  },

  /* ---------------- UPDATE GROUPS ---------------- */
  updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.update(dt, this);
      if (b.dead) this.bullets.splice(i, 1);
    }
  },
  updateEnemyBullets(dt) {
    const p = this.player;
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      b.update(dt, this);
      if (!b.dead && p && !p.dead && dist2(b.x, b.y, p.x, p.y) < (b.r + p.r) ** 2) {
        if (p.invuln <= 0) {
          p.takeDamage(b.damage, this);
          b.dead = true;
        }
      }
      if (b.dead) {
        for (let k = 0; k < 5; k++) {
          const a = rand(0, TAU);
          this.particles.push(new Particle(b.x, b.y, Math.cos(a) * rand(30, 90), Math.sin(a) * rand(30, 90), '#ff3355', rand(1, 2), 0.3, 0.9));
        }
        this.enemyBullets.splice(i, 1);
      }
    }
  },
  updateEnemies(dt) {
    const p = this.player;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.update(dt, this);
      if (p && !p.dead && !e.dead && dist2(e.x, e.y, p.x, p.y) < (e.r + p.r) ** 2) {
        if (p.invuln <= 0) {
          p.takeDamage(e.contactDamage, this);
          const a = angleTo(e.x, e.y, p.x, p.y);
          p.kx += Math.cos(a) * 200; p.ky += Math.sin(a) * 200;
          e.kx -= Math.cos(a) * 100; e.ky -= Math.sin(a) * 100;
        }
      }
      if (e.dead) {
        this.onEnemyKilled(e);
        this.enemies.splice(i, 1);
      }
    }
    // separation
    const n = this.enemies.length;
    for (let i = 0; i < n; i++) {
      const a = this.enemies[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.enemies[j];
        const d2 = dist2(a.x, a.y, b.x, b.y);
        const min = (a.r + b.r) * 0.8;
        if (d2 < min * min && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const push = ((min - d) / d) * 0.5;
          const dx = (b.x - a.x) * push, dy = (b.y - a.y) * push;
          a.x -= dx; a.y -= dy; b.x += dx; b.y += dy;
        }
      }
    }
  },
  updateDrones(dt) {
    const p = this.player;
    if (!p || p.dead) return;
    this.drones.forEach((d, i) => {
      d.angle += dt * 1.8;
      const tx = p.x + Math.cos(d.angle + (i * TAU) / this.drones.length) * d.dist;
      const ty = p.y + Math.sin(d.angle + (i * TAU) / this.drones.length) * d.dist;
      d.x = d.x === undefined ? tx : lerp(d.x, tx, 0.2);
      d.y = d.y === undefined ? ty : lerp(d.y, ty, 0.2);
      d.cd -= dt;
      if (d.cd <= 0) {
        let nearest = null, nd = 420 * 420;
        for (const e of this.enemies) {
          const dd = dist2(d.x, d.y, e.x, e.y);
          if (dd < nd) { nd = dd; nearest = e; }
        }
        if (nearest) {
          d.cd = 0.55 / p.fireRateMult;
          const a = angleTo(d.x, d.y, nearest.x, nearest.y);
          const b = new Bullet(d.x, d.y, a, p, 0.6);
          b.r = 3; b.color = '#b026ff';
          this.bullets.push(b);
          Audio.shoot();
        }
      }
    });
  },
  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.update(dt);
      if (pt.dead) this.particles.splice(i, 1);
    }
  },
  updatePickups(dt) {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.update(dt, this);
      if (p && !p.dead) {
        const d = dist(pk.x, pk.y, p.x, p.y);
        const radius = 130 * p.pickupRadiusMult;
        if (d < radius) {
          const a = angleTo(pk.x, pk.y, p.x, p.y);
          const pull = (1 - d / radius) * 900;
          pk.x += Math.cos(a) * pull * dt;
          pk.y += Math.sin(a) * pull * dt;
        }
        if (d < p.r + pk.r) {
          pk.collect(this);
          this.pickups.splice(i, 1);
          continue;
        }
      }
      if (pk.dead || pk.life <= 0) this.pickups.splice(i, 1);
    }
  },
  updateTexts(dt) {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.update(dt);
      if (t.dead) this.texts.splice(i, 1);
    }
  },
  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.update(dt, this);
      if (e.dead) this.effects.splice(i, 1);
    }
  },

  onEnemyKilled(e) {
    this.kills++;
    this.combo++;
    this.comboTimer = 2.5;
    const comboMult = 1 + Math.min(this.combo, 50) * 0.02;
    this.score += e.scoreValue * comboMult * this.player.scoreMult;

    const col = e.color;
    const count = e.isBoss ? 80 : 18;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), sp = rand(40, e.isBoss ? 500 : 220);
      this.particles.push(new Particle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, col, rand(1, 3.5), rand(0.3, 0.8), 0.92));
    }
    this.shake = Math.max(this.shake, e.isBoss ? 22 : 5);
    Audio.explode(e.isBoss);
    if (e.isBoss) {
      Audio.bossDie();
      this.flash = 0.6; this.flashColor = '255,80,80';
      for (let i = 0; i < 3; i++) this.pickups.push(new Pickup(e.x + rand(-40, 40), e.y + rand(-40, 40), 'health'));
    }

    // shatter synergy: slowed enemies burst into ice shards
    if (e.slowTimer > 0 && this.player.shatter > 0) {
      const shardCount = 6 * this.player.shatter;
      for (let i = 0; i < shardCount; i++) {
        const a = (i / shardCount) * TAU;
        const b = new Bullet(e.x, e.y, a, this.player, 0.5);
        b.r = 3; b.color = '#7df9ff'; b.damage *= 0.5; b.cryo = 1;
        this.bullets.push(b);
      }
      Audio.hit();
    }

    // time fracture
    if (this.player.timeFracture && chance(0.15)) {
      this.enemies.forEach(en => { en.freezeTimer = Math.max(en.freezeTimer, 1.5); });
      this.flash = 0.3; this.flashColor = '120,200,255';
      this.announce('TIME FRACTURE', '#7df9ff', 0.7);
    }

    // drops
    const roll = Math.random();
    if (roll < 0.08) this.pickups.push(new Pickup(e.x, e.y, 'health'));
    else if (roll < 0.20) this.pickups.push(new Pickup(e.x, e.y, 'score'));

    // bomber death explosion
    if (e.type === 'bomber') {
      this.explodeAt(e.x, e.y, 90, 25 + this.wave * 3, '#ff8c00', true);
    }
  },

  explodeAt(x, y, radius, damage, color, hurtsPlayer) {
    this.effects.push(new Explosion(x, y, radius, color || '#ff8c00'));
    Audio.explode(radius > 100);
    this.shake = Math.max(this.shake, radius / 12);
    for (const e of this.enemies) {
      const d = dist(x, y, e.x, e.y);
      if (d < radius + e.r) {
        const falloff = 1 - (d / (radius + e.r)) * 0.5;
        e.takeDamage(damage * falloff, this, false);
      }
    }
    if (hurtsPlayer && this.player && !this.player.dead) {
      const d = dist(x, y, this.player.x, this.player.y);
      if (d < radius + this.player.r && this.player.invuln <= 0) {
        this.player.takeDamage(damage * 0.5, this);
      }
    }
  },

  chainLightning(fromX, fromY, damage, jumps, exclude) {
    let best = null, bd = 260 * 260;
    for (const e of this.enemies) {
      if (e.dead || exclude.has(e)) continue;
      const d = dist2(fromX, fromY, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return;
    exclude.add(best);
    this.effects.push(new LightningArc(fromX, fromY, best.x, best.y));
    best.takeDamage(damage, this, false);
    Audio.crit();
    if (jumps > 0) {
      this.chainLightning(best.x, best.y, damage * 0.8, jumps - 1, exclude);
    }
  },

  /* ---------------- RENDER ---------------- */
  render() {
    ctx.save();
    ctx.clearRect(0, 0, this.W, this.H);

    this.drawBackground();

    ctx.translate(this.shakeX, this.shakeY);

    this.effects.forEach(e => e.renderUnder && e.renderUnder(ctx));
    this.pickups.forEach(p => p.render(ctx));
    this.drones.forEach(d => this.drawDrone(d));
    this.enemies.forEach(e => e.render(ctx));
    this.bullets.forEach(b => b.render(ctx));
    this.enemyBullets.forEach(b => b.render(ctx));

    if (this.player && !this.player.dead) this.player.render(ctx);

    ctx.globalCompositeOperation = 'lighter';
    this.particles.forEach(p => p.render(ctx));
    ctx.globalCompositeOperation = 'source-over';

    this.effects.forEach(e => e.renderOver && e.renderOver(ctx));
    this.texts.forEach(t => t.render(ctx));

    ctx.restore();

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(${this.flashColor},${this.flash * 0.35})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }

    // vignette
    const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.4, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.W, this.H);

    if (this.state === 'playing') this.drawCrosshair();
  },

  drawBackground() {
    ctx.fillStyle = '#05050f';
    ctx.fillRect(0, 0, this.W, this.H);
    const gs = 60;
    const t = this.time * 12;
    ctx.strokeStyle = 'rgba(0,240,255,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = (t % gs); x < this.W; x += gs) { ctx.moveTo(x, 0); ctx.lineTo(x, this.H); }
    for (let y = (t % gs); y < this.H; y += gs) { ctx.moveTo(0, y); ctx.lineTo(this.W, y); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,240,255,0.25)';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 12;
    ctx.strokeRect(10, 10, this.W - 20, this.H - 20);
    ctx.shadowBlur = 0;
  },

  drawCrosshair() {
    const { x, y } = Input.mouse;
    ctx.strokeStyle = 'rgba(0,240,255,0.8)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, TAU);
    ctx.moveTo(x - 16, y); ctx.lineTo(x - 6, y);
    ctx.moveTo(x + 6, y); ctx.lineTo(x + 16, y);
    ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 6);
    ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 16);
    ctx.stroke();
    ctx.shadowBlur = 0;
  },

  drawDrone(d) {
    if (d.x === undefined) return;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.angle * 2);
    ctx.fillStyle = '#b026ff';
    ctx.shadowColor = '#b026ff';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      const x = Math.cos(a) * 8, y = Math.sin(a) * 8;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  },
};

/* ==================== BOOT ==================== */
Game.init();
