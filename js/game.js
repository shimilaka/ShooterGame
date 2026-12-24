'use strict';
/* ==================================================================
   NEON ROGUE — Main game orchestration (FPS)
   ================================================================== */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const Game = {
  W: 0, H: 0,
  ctx,
  state: 'menu', // menu | playing | upgrade | paused | gameover
  time: 0,
  timeScale: 1,
  timeScaleTarget: 1,
  shake: 0,
  shakeX: 0, shakeY: 0,
  flash: 0,
  flashColor: '255,255,255',
  hitMarker: 0,
  hitMarkerCrit: false,

  player: null,
  bullets: [],
  enemyBullets: [],
  enemies: [],
  particles: [],
  pickups: [],
  texts: [],
  effects: [],
  drones: [],
  spawners: [],
  flashlight: 1,
  flickerTarget: 1,
  flickerTimer: 0,
  heartTimer: 0,
  ambientTimer: 5,
  growlTimer: 3,
  grainFrame: 0,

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
    Renderer.init();
    Sprites.prewarm();
    Map.generate();
    // live 3D menu backdrop: slow rotating camera at map center
    this.player = new Player(WORLD_W / 2, WORLD_H / 2);

    Input.onLockChange = (locked) => {
      if (!locked && this.state === 'playing') {
        this.state = 'paused';
        document.getElementById('paused-screen').classList.remove('hidden');
      } else if (locked && this.state === 'paused') {
        this.state = 'playing';
        document.getElementById('paused-screen').classList.add('hidden');
      }
    };

    document.getElementById('start-btn').addEventListener('click', () => {
      this.startRun();
      Input.requestLock();
    });
    document.getElementById('restart-btn').addEventListener('click', () => {
      this.startRun();
      Input.requestLock();
    });
    document.getElementById('resume-btn').addEventListener('click', () => Input.requestLock());
    document.getElementById('mute-btn').addEventListener('click', () => {
      Audio.setMuted(!Audio.muted);
      document.getElementById('mute-btn').textContent = Audio.muted ? 'SOUND: OFF' : 'SOUND: ON';
    });
    window.addEventListener('keydown', e => {
      if (e.code === 'KeyP') {
        if (this.state === 'playing') document.exitPointerLock();
        else if (this.state === 'paused') Input.requestLock();
      }
    });

    requestAnimationFrame(t => this.loop(t));
  },

  resize() {
    this.W = canvas.width = window.innerWidth;
    this.H = canvas.height = window.innerHeight;
    if (Renderer.canvas) Renderer.resize(this.W / Math.max(1, this.H));
  },

  inputLocked() {
    return this.state !== 'playing' || !Input.locked;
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
    document.getElementById('paused-screen').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('mute-btn').classList.remove('hidden');

    Map.generate();
    this.player = new Player(WORLD_W / 2, WORLD_H / 2);
    this.bullets = []; this.enemyBullets = []; this.enemies = [];
    this.particles = []; this.pickups = []; this.texts = []; this.effects = [];
    this.drones = []; this.spawners = [];
    this.flashlight = 1; this.flickerTarget = 1; this.flickerTimer = 0;
    this.heartTimer = 0; this.ambientTimer = 5; this.growlTimer = 3;
    this.wave = 0; this.score = 0; this.combo = 0; this.comboTimer = 0;
    this.kills = 0; this.runTime = 0; this.upgradeStacks = {};
    this.timeScale = 1; this.timeScaleTarget = 1;
    this.artilleryTimer = 0;
    this.hitMarker = 0;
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
    this.announce(isBoss ? '⚠ THE WARDEN AWAKENS ⚠' : `INCIDENT ${this.wave}`,
      isBoss ? '#a61e2d' : '#d8c7a1', 1.4);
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
    if (document.exitPointerLock) document.exitPointerLock();
    document.getElementById('go-title').textContent = 'YOU DIED';
    document.getElementById('go-title').style.color = '#ff3355';
    document.getElementById('final-stats').innerHTML =
      `INCIDENT REACHED: <b>${this.wave}</b><br>` +
      `ENEMIES DESTROYED: <b>${this.kills}</b><br>` +
      `FINAL SCORE: <b>${Math.floor(this.score).toLocaleString()}</b><br>` +
      `SURVIVED: <b>${this.runTime.toFixed(1)}s</b>`;
    document.getElementById('game-over').classList.remove('hidden');
    document.getElementById('hud').classList.add('hidden');
  },

  /* ---------------- UPGRADES ---------------- */
  showUpgrades() {
    if (this.state === 'gameover' || !this.player || this.player.dead) return;
    this.state = 'upgrade';
    if (document.exitPointerLock) document.exitPointerLock();
    Audio.upgrade();

    const choices = this.rollUpgrades(3);
    if (choices.length === 0) {
      // All augments maxed — grant a bonus cache instead of softlocking.
      this.score += 1000 * this.wave;
      this.player.hp = this.player.maxHp;
      this.announce('FULLY AUGMENTED  +' + (1000 * this.wave), '#ffd700', 1.5);
      this.state = 'playing';
      Input.requestLock();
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
      if (!candidate) candidate = this.weightedPick(pool.filter(u => !used.has(u.id)));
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
    Input.requestLock();
    this.updateBuffList();
    this.nextWave();
  },

  syncDrones() {
    while (this.drones.length < this.player.drones) {
      this.drones.push({
        angle: (this.drones.length / Math.max(1, this.player.drones)) * TAU,
        cd: 0, dist: 70, r: 8,
        x: this.player.x, y: this.player.y,
      });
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
    document.getElementById('wave-label').textContent = `INCIDENT ${this.wave}`;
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
      this.time += dtReal;
      if (this.player) this.player.angle += dtReal * 0.12;
    }

    this.shake = Math.max(0, this.shake - dtReal * 30);
    this.shakeX = rand(-1, 1) * this.shake;
    this.shakeY = rand(-1, 1) * this.shake;
    this.flash = Math.max(0, this.flash - dtReal * 3);
    this.hitMarker = Math.max(0, this.hitMarker - dtReal);

    this.render();
    requestAnimationFrame(tt => this.loop(tt));
  },

  update(dt, dtReal) {
    const p = this.player;
    if (!p) return;

    // mouse look (pointer lock deltas)
    const d = Input.consumeDelta();
    if (Input.locked && !p.dead) {
      p.angle += d.dx * 0.0023;
      p.pitch = clamp(p.pitch - d.dy * 0.35, -110, 110);
    }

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
    Map.updateFlow(p, dt);
    this.updateAtmosphere(dt, dtReal);

    if (this.waveActive && this.spawnQueue.length > 0) {
      this.spawnTimer += dt;
      while (this.spawnQueue.length > 0 && this.spawnQueue[0].delay <= this.spawnTimer) {
        const s = this.spawnQueue.shift();
        if (!this.spawnEnemy(s.type)) {
          this.spawnQueue.unshift({ type: s.type, delay: this.spawnTimer + 0.5 });
          break;
        }
      }
    }
    this.updateSpawners(dt);

    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0 && this.spawners.length === 0 && !p.dead) {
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

    // artillery: bombard the area ahead of the player
    if (p.artillery > 0 && !p.dead) {
      this.artilleryTimer -= dt;
      if (this.artilleryTimer <= 0) {
        this.artilleryTimer = 3 / p.artillery;
        const ahead = rand(220, 520);
        const side = rand(-90, 90);
        const tx = p.x + Math.cos(p.angle) * ahead + Math.cos(p.angle + Math.PI / 2) * side;
        const ty = p.y + Math.sin(p.angle) * ahead + Math.sin(p.angle + Math.PI / 2) * side;
        this.effects.push(new ArtilleryStrike(tx, ty, 0.8, p));
      }
    }

    if (p.regen > 0 && p.hp < p.maxHp && !p.dead) {
      p.hp = Math.min(p.maxHp, p.hp + p.regen * dt);
    }

    this.updateHud();
  },

  /* ---------------- SPAWNING & ATMOSPHERE ---------------- */
  spawnEnemy(type) {
    const p = this.player;
    const spot = Map.randomEmptySpot(p, 520, (x, y) => {
      const d = dist(p.x, p.y, x, y);
      if (d > 1500) return false;
      const a = angleTo(p.x, p.y, x, y);
      const delta = Math.abs(Math.atan2(Math.sin(a - p.angle), Math.cos(a - p.angle)));
      if (d < 950 && delta < 0.85 && Map.hasLOS(p.x, p.y, x, y)) return false;
      return true;
    });
    if (!spot) return false;
    this.spawners.push(new SpawnPortal(spot.x, spot.y, type, this.wave, type === 'boss' ? 1.8 : 1.1));
    Audio.portal();
    return true;
  },

  spawnMinion(type, source) {
    const p = this.player;
    const spot = Map.randomEmptySpot(source, 90, (x, y) => {
      if (dist(x, y, source.x, source.y) > 360) return false;
      return !p || dist(x, y, p.x, p.y) > 240;
    });
    if (!spot) return false;
    this.spawners.push(new SpawnPortal(spot.x, spot.y, type, this.wave, 0.9));
    Audio.portal();
    return true;
  },

  updateSpawners(dt) {
    for (let i = this.spawners.length - 1; i >= 0; i--) {
      const portal = this.spawners[i];
      portal.update(dt, this);
      if (portal.dead) this.spawners.splice(i, 1);
    }
  },

  updateAtmosphere(dt, dtReal) {
    const p = this.player;
    this.flickerTimer -= dtReal;
    if (this.flickerTimer <= 0) {
      this.flickerTimer = rand(0.12, 0.32);
      this.flickerTarget = chance(0.07) ? rand(0.68, 0.84) : rand(0.94, 1);
    }
    this.flashlight = lerp(this.flashlight, this.flickerTarget, 1 - Math.pow(0.002, dtReal));

    let nearest = Infinity;
    let visibleEnemy = null;
    for (const e of this.enemies) {
      if (e.spawnAnim > 0) continue;
      const d = dist(p.x, p.y, e.x, e.y);
      if (d < nearest) nearest = d;
      if (d < 620 && Map.hasLOS(p.x, p.y, e.x, e.y)) visibleEnemy = e;
    }
    const hpRatio = clamp(p.hp / p.maxHp, 0, 1);
    this.heartTimer -= dtReal;
    if ((hpRatio < 0.5 || nearest < 280) && this.heartTimer <= 0) {
      const intensity = clamp((1 - hpRatio) + (nearest < 280 ? 0.35 : 0), 0, 1);
      Audio.heartbeat(intensity);
      this.heartTimer = lerp(1.1, 0.42, intensity);
    }
    this.ambientTimer -= dtReal;
    if (this.ambientTimer <= 0) {
      Audio.ambientEvent(Audio.intensity);
      this.ambientTimer = rand(7, 15);
    }
    this.growlTimer -= dtReal;
    if (this.growlTimer <= 0) {
      if (visibleEnemy) Audio.growl(visibleEnemy.isBoss ? 1 : 0.4);
      this.growlTimer = rand(4, 9);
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
          this.particles.push(new Particle(b.x, b.y, Math.cos(a) * rand(30, 90), Math.sin(a) * rand(30, 90), b.color || '#6f0d16', rand(1, 2), 0.3, 0.9, 35));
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
      if (p && !p.dead && !e.dead && e.spawnAnim <= 0 && dist2(e.x, e.y, p.x, p.y) < (e.r + p.r) ** 2) {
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
        if (a.spawnAnim > 0 || b.spawnAnim > 0) continue;
        if (d2 < min * min && d2 > 0.01) {
          const dd = Math.sqrt(d2);
          const move = Math.min((min - dd) * 0.5, 140 * dt);
          const dx = (b.x - a.x) / dd * move, dy = (b.y - a.y) / dd * move;
          Map.moveEntity(a, -dx, -dy);
          Map.moveEntity(b, dx, dy);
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
      const follow = 1 - Math.pow(0.0005, dt);
      let dx = (tx - d.x) * follow, dy = (ty - d.y) * follow;
      const length = Math.hypot(dx, dy);
      const maxStep = 600 * dt;
      if (length > maxStep) { dx *= maxStep / length; dy *= maxStep / length; }
      Map.moveEntity(d, dx, dy);
      d.cd -= dt;
      if (d.cd <= 0) {
        let nearest = null, nd = 460 * 460;
        for (const e of this.enemies) {
          if (e.spawnAnim > 0) continue;
          const dd = dist2(d.x, d.y, e.x, e.y);
          if (dd < nd && Map.hasLOS(d.x, d.y, e.x, e.y)) { nd = dd; nearest = e; }
        }
        if (nearest) {
          d.cd = 0.55 / p.fireRateMult;
          const a = angleTo(d.x, d.y, nearest.x, nearest.y);
          const b = new Bullet(d.x, d.y, a, p, 0.6);
          b.color = '#b026ff';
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
    if (this.particles.length > 260) this.particles.splice(0, this.particles.length - 260);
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
          Map.moveEntity(pk, Math.cos(a) * pull * dt, Math.sin(a) * pull * dt);
        }
        if (d < p.r + pk.r && Map.hasLOS(p.x, p.y, pk.x, pk.y)) {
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

    const count = e.isBoss ? 80 : 24;
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), sp = rand(40, e.isBoss ? 500 : 220);
      this.particles.push(new Particle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp,
        pick(['#6f0d16', '#4a1015', '#2b2927']), rand(1, 3.5), rand(0.3, 0.8), 0.92, e.r));
    }
    Map.addDecal(e.x, e.y, e.isBoss ? 65 : rand(20, 34));
    this.shake = Math.max(this.shake, e.isBoss ? 22 : 5);
    if (e.isBoss) {
      Audio.bossDie();
      this.flash = 0.6; this.flashColor = '255,80,80';
      for (let i = 0; i < 3; i++) {
        const spot = Map.nearbyEmptySpot(e.x, e.y, 70);
        if (spot) this.pickups.push(new Pickup(spot.x, spot.y, 'health'));
      }
    } else {
      Audio.bodyFall();
    }

    // shatter synergy: slowed enemies burst into ice shards
    if (e.slowTimer > 0 && this.player.shatter > 0) {
      const shardCount = 6 * this.player.shatter;
      for (let i = 0; i < shardCount; i++) {
        const a = (i / shardCount) * TAU;
        const b = new Bullet(e.x, e.y, a, this.player, 0.5);
        b.color = '#7df9ff'; b.damage *= 0.5; b.cryo = 1;
        this.bullets.push(b);
      }
      Audio.hit();
    }

    if (this.player.timeFracture && chance(0.15)) {
      this.enemies.forEach(en => { en.freezeTimer = Math.max(en.freezeTimer, 1.5); });
      this.flash = 0.3; this.flashColor = '120,200,255';
      this.announce('TIME FRACTURE', '#7df9ff', 0.7);
    }

    const roll = Math.random();
    if (roll < 0.08) this.pickups.push(new Pickup(e.x, e.y, 'health'));
    else if (roll < 0.20) this.pickups.push(new Pickup(e.x, e.y, 'score'));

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
    let best = null, bd = 300 * 300;
    for (const e of this.enemies) {
      if (e.dead || e.spawnAnim > 0 || exclude.has(e)) continue;
      const d = dist2(fromX, fromY, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return;
    exclude.add(best);
    this.effects.push(new LightningArc(fromX, fromY, best.x, best.y));
    best.takeDamage(damage, this, false);
    Audio.crit();
    if (jumps > 0) this.chainLightning(best.x, best.y, damage * 0.8, jumps - 1, exclude);
  },

  /* ---------------- SPRITE COLLECTION ---------------- */
  collectSprites() {
    const list = [];
    for (const e of this.enemies) list.push(e.sprite());
    for (const b of this.bullets) list.push(b.sprite());
    for (const b of this.enemyBullets) list.push(b.sprite());
    for (const p of this.pickups) list.push(p.sprite());
    for (const e of this.effects) { const s = e.sprite(); if (s) list.push(s); }
    for (const portal of this.spawners) list.push(portal.sprite());
    for (const d of this.drones) {
      if (d.x === undefined) continue;
      list.push({ x: d.x, y: d.y, z: 70, h: 20, centered: true, additive: true, img: Sprites.orb('#b026ff', 32) });
    }
    return list;
  },

  /* ---------------- RENDER ---------------- */
  render() {
    if (!this.player) return;
    const scaleX = this.W / Renderer.RW;
    const scaleY = this.H / Renderer.RH;

    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);
    Renderer.render(this);
    const cam = Renderer.cam(this);

    // Projected overlays use the same wall z-buffer as world sprites.
    this.drawTracers(cam, scaleX, scaleY);
    this.drawParticles(cam, scaleX, scaleY);
    this.drawEffectOverlays(cam, scaleX, scaleY);
    this.drawEnemyBars(cam, scaleX, scaleY);
    this.drawTexts(cam, scaleX, scaleY);

    ctx.restore();

    if (this.state === 'playing' || this.state === 'paused' || this.state === 'upgrade') {
      this.drawWeapon();
      if (this.state === 'playing' && Input.locked) this.drawCrosshair();
    }

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(${this.flashColor},${this.flash * 0.35})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    const hpRatio = clamp(this.player.hp / this.player.maxHp, 0, 1);
    const bloodAlpha = Math.max(this.player.hurtFlash * 0.85, hpRatio < 0.45 ? (0.45 - hpRatio) * 0.55 : 0);
    if (bloodAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = bloodAlpha;
      ctx.drawImage(Sprites.bloodOverlay(), 0, 0, this.W, this.H);
      ctx.restore();
    }
    this.drawFilmGrain();

    // Heavy vignette: the flashlight is the only reliable light source.
    const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.28, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(0.65, 'rgba(0,0,0,0.18)');
    vg.addColorStop(1, 'rgba(0,0,0,0.82)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.W, this.H);
  },

  drawFilmGrain() {
    this.grainFrame = (this.grainFrame + 1) & 3;
    ctx.save();
    ctx.globalAlpha = 0.035;
    for (let i = 0; i < 90; i++) {
      const x = hash01(i, this.grainFrame * 97 + 11) * this.W;
      const y = hash01(i, this.grainFrame * 89 + 23) * this.H;
      ctx.fillStyle = i & 1 ? '#ffffff' : '#000000';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    ctx.restore();
  },

  drawTracers(cam, scaleX, scaleY) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const all = this.bullets.concat(this.enemyBullets);
    for (const b of all) {
      const p1 = Renderer.project(cam, b.px, b.py, 35);
      const p2 = Renderer.project(cam, b.x, b.y, 35);
      const visibility = Math.min(Renderer.visibility(p1), Renderer.visibility(p2));
      if (visibility <= 0.01) continue;
      ctx.strokeStyle = b.color || '#a61e2d';
      ctx.lineWidth = Math.max(1, 2 * p2.scale * scaleX);
      ctx.globalAlpha = 0.65 * visibility;
      ctx.beginPath();
      ctx.moveTo(p1.sx * scaleX, p1.sy * scaleY);
      ctx.lineTo(p2.sx * scaleX, p2.sy * scaleY);
      ctx.stroke();
    }
    ctx.restore();
  },

  drawParticles(cam, scaleX, scaleY) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (const pt of this.particles) {
      const pr = Renderer.project(cam, pt.x, pt.y, pt.z);
      const visibility = Renderer.visibility(pr);
      if (visibility <= 0.01) continue;
      const a = Math.max(0, pt.life / pt.maxLife) * visibility;
      const r = Math.max(0.5, pt.size * pr.scale * scaleX * 1.6);
      if (pr.sx * scaleX < -r || pr.sx * scaleX > this.W + r) continue;
      ctx.globalAlpha = a * 0.85;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pr.sx * scaleX, pr.sy * scaleY, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  },

  drawEffectOverlays(cam, scaleX, scaleY) {
    for (const e of this.effects) {
      if (e instanceof LightningArc) {
        const p1 = Renderer.project(cam, e.x1, e.y1, 40);
        const p2 = Renderer.project(cam, e.x2, e.y2, 40);
        const visibility = Math.min(Renderer.visibility(p1), Renderer.visibility(p2));
        if (visibility <= 0.01) continue;
        ctx.save();
        ctx.globalAlpha = (e.life / e.maxLife) * visibility;
        ctx.strokeStyle = '#aef4ff';
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 16;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(p1.sx * scaleX, p1.sy * scaleY);
        for (const j of e.jitter) {
          ctx.lineTo(
            lerp(p1.sx, p2.sx, j.t) * scaleX + j.ox * p1.scale * scaleX * 0.2,
            lerp(p1.sy, p2.sy, j.t) * scaleY + j.oy * p1.scale * scaleY * 0.2
          );
        }
        ctx.lineTo(p2.sx * scaleX, p2.sy * scaleY);
        ctx.stroke();
        ctx.restore();
      } else if (e instanceof ArtilleryStrike) {
        const pr = Renderer.project(cam, e.x, e.y, 0);
        const visibility = Renderer.visibility(pr);
        if (visibility <= 0.01) continue;
        const t = 1 - e.timer / e.delay;
        const r = e.radius * pr.scale * scaleX;
        ctx.save();
        ctx.translate(pr.sx * scaleX, pr.sy * scaleY);
        ctx.scale(1, 0.35);
        ctx.strokeStyle = `rgba(190,157,85,${(0.4 + t * 0.6) * visibility})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(190,157,85,${(0.08 + t * 0.18) * visibility})`;
        ctx.beginPath(); ctx.arc(0, 0, r * t, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }
  },

  drawEnemyBars(cam, scaleX, scaleY) {
    for (const e of this.enemies) {
      if (e.isBoss || e.hp >= e.maxHp || e.spawnAnim > 0) continue;
      const pr = Renderer.project(cam, e.x, e.y, ENEMY_TYPES[e.type].height + 12);
      const visibility = Renderer.visibility(pr);
      if (visibility <= 0.01) continue;
      const w = e.r * 2 * pr.scale * scaleX;
      if (w < 4) continue;
      const x = pr.sx * scaleX - w / 2, y = pr.sy * scaleY;
      ctx.globalAlpha = visibility * 0.75;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x, y, w, 4);
      ctx.fillStyle = '#8f2828';
      ctx.fillRect(x, y, w * Math.max(0, e.hp / e.maxHp), 4);
      ctx.globalAlpha = 1;
    }
    // boss bar
    const boss = this.enemies.find(e => e.isBoss && e.spawnAnim <= 0);
    if (boss) {
      const w = Math.min(500, this.W * 0.5);
      const bx = (this.W - w) / 2;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(bx, 70, w, 14);
      ctx.fillStyle = '#8f1d28';
      ctx.shadowColor = '#8f1d28';
      ctx.shadowBlur = 10;
      ctx.fillRect(bx, 70, w * Math.max(0, boss.hp / boss.maxHp), 14);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.strokeRect(bx, 70, w, 14);
    }
  },

  drawTexts(cam, scaleX, scaleY) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      const pr = Renderer.project(cam, t.x, t.y, t.z);
      const visibility = Renderer.visibility(pr);
      if (visibility <= 0.01) continue;
      const a = Math.max(0, t.life / t.maxLife) * visibility;
      const persp = clamp(420 / pr.depth, 0.5, 2.2);
      ctx.globalAlpha = a;
      ctx.fillStyle = t.color;
      ctx.font = `bold ${t.size * persp * (this.H / 720)}px 'Courier New', monospace`;
      ctx.shadowColor = t.color;
      ctx.shadowBlur = t.isCrit ? 12 : 6;
      ctx.fillText(t.text, pr.sx * scaleX, pr.sy * scaleY);
    }
    ctx.restore();
  },

  accentColor() {
    const p = this.player;
    if (p.fusion) return '#c56b85';
    if (p.cryo > 0) return '#9bc7d0';
    if (p.volt > 0) return '#9b7eb8';
    if (p.explosive > 0) return '#c28b54';
    return '#d8c7a1';
  },

  drawWeapon() {
    const p = this.player;
    if (!p || p.dead) return;
    const u = this.H / 720;
    const accent = this.accentColor();
    const bobX = Math.sin(p.bobPhase) * 11 * p.bobAmp * u;
    const bobY = Math.abs(Math.cos(p.bobPhase)) * 9 * p.bobAmp * u;
    const recoilY = p.recoil * 34 * u;

    ctx.save();
    ctx.translate(this.W / 2 + bobX, this.H + 72 * u - bobY + recoilY);
    ctx.rotate(p.recoil * 0.035 + Math.sin(p.bobPhase * 0.5) * 0.008 * p.bobAmp);

    if (p.muzzle > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = p.muzzle * 12;
      const g = ctx.createRadialGradient(0, -338 * u, 0, 0, -338 * u, 80 * u);
      g.addColorStop(0, '#fff4d6');
      g.addColorStop(0.25, '#d99b4a');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, -338 * u, 80 * u, 0, TAU); ctx.fill();
      ctx.restore();
    }

    const metal = ctx.createLinearGradient(-70 * u, 0, 70 * u, 0);
    metal.addColorStop(0, '#101315');
    metal.addColorStop(0.42, '#3b4142');
    metal.addColorStop(0.62, '#24292b');
    metal.addColorStop(1, '#0b0e10');
    ctx.fillStyle = metal;
    ctx.strokeStyle = '#080a0b';
    ctx.lineWidth = 2 * u;
    ctx.shadowBlur = 0;

    // Suppressed barrel and hand guard.
    ctx.beginPath();
    ctx.moveTo(-13 * u, -170 * u); ctx.lineTo(-10 * u, -338 * u);
    ctx.lineTo(10 * u, -338 * u); ctx.lineTo(13 * u, -170 * u);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#111517';
    ctx.fillRect(-17 * u, -320 * u, 34 * u, 62 * u);
    ctx.strokeRect(-17 * u, -320 * u, 34 * u, 62 * u);
    ctx.strokeStyle = '#4a5051';
    ctx.lineWidth = 1 * u;
    for (let y = -312; y <= -266; y += 9) {
      ctx.beginPath(); ctx.moveTo(-16 * u, y * u); ctx.lineTo(16 * u, y * u); ctx.stroke();
    }

    // Receiver, stock, grip, and magazine.
    ctx.fillStyle = metal;
    ctx.strokeStyle = '#080a0b';
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.moveTo(-38 * u, -55 * u); ctx.lineTo(-31 * u, -185 * u);
    ctx.lineTo(31 * u, -185 * u); ctx.lineTo(40 * u, -55 * u);
    ctx.lineTo(24 * u, 12 * u); ctx.lineTo(-25 * u, 12 * u);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(24 * u, -45 * u); ctx.lineTo(50 * u, -20 * u);
    ctx.lineTo(42 * u, 20 * u); ctx.lineTo(20 * u, 2 * u);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-18 * u, -70 * u); ctx.lineTo(4 * u, -65 * u);
    ctx.lineTo(14 * u, 12 * u); ctx.lineTo(-8 * u, 16 * u);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(12 * u, -62 * u); ctx.lineTo(31 * u, -58 * u);
    ctx.lineTo(38 * u, 4 * u); ctx.lineTo(20 * u, 8 * u);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // Rail, sights, and small status light (the only colored glow).
    ctx.fillStyle = '#0a0d0e';
    ctx.fillRect(-25 * u, -194 * u, 50 * u, 12 * u);
    ctx.strokeStyle = '#596062';
    ctx.lineWidth = 1.4 * u;
    ctx.beginPath();
    ctx.moveTo(0, -338 * u); ctx.lineTo(0, -356 * u);
    ctx.moveTo(-7 * u, -348 * u); ctx.lineTo(7 * u, -348 * u);
    ctx.moveTo(-18 * u, -194 * u); ctx.lineTo(-18 * u, -208 * u);
    ctx.moveTo(18 * u, -194 * u); ctx.lineTo(18 * u, -208 * u);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 7 * u;
    ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.arc(24 * u, -150 * u, 3.5 * u, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    // Gloved hands wrapped around the weapon.
    ctx.fillStyle = '#202526';
    ctx.strokeStyle = '#0c0f10';
    ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.ellipse(-35 * u, -176 * u, 24 * u, 34 * u, -0.35, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(34 * u, -35 * u, 25 * u, 36 * u, 0.28, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#3d4445';
    ctx.lineWidth = 1.2 * u;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-52 * u, (-187 + i * 10) * u);
      ctx.lineTo(-25 * u, (-181 + i * 10) * u);
      ctx.stroke();
    }
    ctx.restore();
  },

  drawCrosshair() {
    const p = this.player;
    const cx = this.W / 2, cy = this.H / 2;
    const gap = 8 + p.recoil * 12 + p.spread * 160;
    const len = 7;
    const accent = this.accentColor();
    ctx.save();
    ctx.strokeStyle = this.hitMarker > 0 ? (this.hitMarkerCrit ? '#ffd700' : '#ffffff') : accent;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
    ctx.moveTo(cx, cy - gap - len); ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(cx, cy, 1.6, 0, TAU); ctx.fill();

    // hit marker X
    if (this.hitMarker > 0) {
      const h = 9, a = this.hitMarker / 0.12;
      ctx.globalAlpha = a;
      ctx.strokeStyle = this.hitMarkerCrit ? '#ffd700' : '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - h, cy - h); ctx.lineTo(cx - h * 0.4, cy - h * 0.4);
      ctx.moveTo(cx + h, cy - h); ctx.lineTo(cx + h * 0.4, cy - h * 0.4);
      ctx.moveTo(cx - h, cy + h); ctx.lineTo(cx - h * 0.4, cy + h * 0.4);
      ctx.moveTo(cx + h, cy + h); ctx.lineTo(cx + h * 0.4, cy + h * 0.4);
      ctx.stroke();
    }
    ctx.restore();
  },
};

/* ==================== BOOT ==================== */
Game.init();
