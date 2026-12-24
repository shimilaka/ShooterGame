'use strict';
/* ==================================================================
   NEON ROGUE — Entities: Player, Bullets, Enemies, Particles, Effects
   ================================================================== */

class Player {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.r = 14;
    this.kx = 0; this.ky = 0;
    this.angle = 0;
    this.dead = false;
    this.invuln = 0;
    this.hurtFlash = 0;

    // base stats
    this.baseMaxHp = 100;
    this.baseSpeed = 260;
    this.baseFireRate = 5; // shots per second
    this.baseDamage = 12;
    this.baseBulletSpeed = 780;

    // upgrade-accumulated fields (init once)
    this.maxHp = this.baseMaxHp;
    this.hp = this.maxHp;
    this.speedMult = 1;
    this.fireRateMult = 1;
    this.damageMult = 1;
    this.bulletSpeedMult = 1;
    this.bulletRangeMult = 1;
    this.extraProjectiles = 0;
    this.spread = 0.06;
    this.pierce = 0;
    this.critChance = 0.05;
    this.regen = 0;
    this.lifesteal = 0;
    this.explosive = 0;
    this.cryo = 0;
    this.volt = 0;
    this.shatter = 0;
    this.overcharge = 0;
    this.ricochet = 0;
    this.drones = 0;
    this.blinkStrike = 0;
    this.artillery = 0;
    this.phoenix = 0;
    this.berserker = false;
    this.singularity = false;
    this.fusion = false;
    this.timeFracture = false;
    this.hpDrainPerShot = 0;
    this.pickupRadiusMult = 1;
    this.scoreMult = 1;

    // dash
    this.maxDashes = 2;
    this.dashCharges = 2;
    this.dashRecharge = 0;
    this.dashCdMult = 1;
    this.dashTime = 0;
    this.dashAngle = 0;
    this.bulletTime = 0;
    this.bulletTimeTimer = 0;
    this._dashLatch = false;

    this.fireCd = 0;
    this.recalcStats();
  }

  recalcStats() {
    let dmg = this.baseDamage * this.damageMult;
    if (this.berserker) {
      const missing = 1 - this.hp / this.maxHp;
      dmg *= 1 + missing * 0.8;
    }
    this.damage = dmg;
    this.fireRate = this.baseFireRate * this.fireRateMult;
    this.speed = this.baseSpeed * this.speedMult;
    this.bulletSpeed = this.baseBulletSpeed * this.bulletSpeedMult;
  }

  update(dt, game) {
    if (this.dead) return;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);

    // aim
    this.angle = angleTo(this.x, this.y, Input.mouse.x, Input.mouse.y);

    // movement
    let mx = 0, my = 0;
    if (Input.keys['KeyW'] || Input.keys['ArrowUp']) my -= 1;
    if (Input.keys['KeyS'] || Input.keys['ArrowDown']) my += 1;
    if (Input.keys['KeyA'] || Input.keys['ArrowLeft']) mx -= 1;
    if (Input.keys['KeyD'] || Input.keys['ArrowRight']) mx += 1;
    const ml = Math.hypot(mx, my);
    if (ml > 0) { mx /= ml; my /= ml; }

    // dash
    if (this.dashTime > 0) {
      this.dashTime -= dt;
      const dashSpeed = 1150;
      this.x += Math.cos(this.dashAngle) * dashSpeed * dt;
      this.y += Math.sin(this.dashAngle) * dashSpeed * dt;
      this.invuln = Math.max(this.invuln, 0.1);
      game.particles.push(new Particle(this.x, this.y, rand(-20, 20), rand(-20, 20), '#00f0ff', rand(2, 4), 0.35, 0.9));
    } else {
      this.x += (mx * this.speed + this.kx) * dt;
      this.y += (my * this.speed + this.ky) * dt;
    }
    this.kx *= Math.pow(0.001, dt);
    this.ky *= Math.pow(0.001, dt);

    // dash recharge
    if (this.dashCharges < this.maxDashes) {
      this.dashRecharge += dt;
      if (this.dashRecharge >= 1.6 * this.dashCdMult) {
        this.dashRecharge = 0;
        this.dashCharges++;
      }
    }
    if (Input.keys['Space'] && !this._dashLatch && this.dashCharges > 0 && this.dashTime <= 0) {
      this._dashLatch = true;
      this.dashCharges--;
      this.dashTime = 0.16;
      this.dashAngle = (mx !== 0 || my !== 0) ? Math.atan2(my, mx) : this.angle;
      Audio.dash();
      game.shake = Math.max(game.shake, 3);
      if (this.blinkStrike > 0) {
        game.explodeAt(this.x, this.y, 70 + this.blinkStrike * 25, this.damage * (1 + this.blinkStrike), '#00f0ff', false);
      }
      if (this.bulletTime > 0) {
        this.bulletTimeTimer = 2;
      }
    }
    if (!Input.keys['Space']) this._dashLatch = false;

    // bounds
    this.x = clamp(this.x, this.r + 12, game.W - this.r - 12);
    this.y = clamp(this.y, this.r + 12, game.H - this.r - 12);

    // shooting
    this.fireCd -= dt;
    if (Input.mouse.down && this.fireCd <= 0) {
      this.fireCd = 1 / this.fireRate;
      this.shoot(game);
    }

    // berserker damage scales with missing HP
    if (this.berserker) this.recalcStats();
  }

  shoot(game) {
    const count = 1 + this.extraProjectiles;
    const spread = this.spread;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
      const a = this.angle + t * spread + rand(-0.02, 0.02);
      const b = new Bullet(
        this.x + Math.cos(this.angle) * (this.r + 6),
        this.y + Math.sin(this.angle) * (this.r + 6),
        a, this, 1
      );
      game.bullets.push(b);
    }
    if (this.hpDrainPerShot > 0) {
      this.hp -= this.hpDrainPerShot;
      if (this.hp <= 0) this.takeDamage(9999, game);
    }
    for (let i = 0; i < 4; i++) {
      const a = this.angle + rand(-0.3, 0.3);
      game.particles.push(new Particle(
        this.x + Math.cos(this.angle) * this.r, this.y + Math.sin(this.angle) * this.r,
        Math.cos(a) * rand(80, 200), Math.sin(a) * rand(80, 200),
        '#ffe66d', rand(1, 2.5), 0.15, 0.9
      ));
    }
    game.shake = Math.max(game.shake, 1.5);
    Audio.shoot();
  }

  takeDamage(amount, game) {
    if (this.dead || this.invuln > 0) return;
    this.hp -= amount;
    this.invuln = 0.6;
    this.hurtFlash = 1;
    game.shake = Math.max(game.shake, 8);
    game.flash = 0.4; game.flashColor = '255,40,60';
    game.combo = 0;
    Audio.hurt();
    game.texts.push(new FloatText(this.x, this.y - 20, `-${Math.ceil(amount)}`, '#ff3355', 18));
    for (let i = 0; i < 14; i++) {
      const a = rand(0, TAU);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(60, 240), Math.sin(a) * rand(60, 240), '#ff3355', rand(1, 3), rand(0.3, 0.6), 0.92));
    }
    if (this.hp <= 0) {
      if (this.phoenix > 0) {
        this.phoenix--;
        this.hp = this.maxHp * 0.6;
        this.invuln = 2.5;
        game.explodeAt(this.x, this.y, 200, this.damage * 4, '#ff8c00', false);
        game.announce('PHOENIX RISING', '#ff8c00', 1.2);
        game.flash = 0.8; game.flashColor = '255,140,0';
        Audio.bossDie();
      } else {
        this.hp = 0;
        this.dead = true;
        for (let i = 0; i < 60; i++) {
          const a = rand(0, TAU), sp = rand(50, 400);
          game.particles.push(new Particle(this.x, this.y, Math.cos(a) * sp, Math.sin(a) * sp, pick(['#00f0ff', '#fff', '#ff3355']), rand(1, 4), rand(0.5, 1.2), 0.94));
        }
        setTimeout(() => game.gameOver(), 800);
      }
    }
  }

  render(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.invuln > 0 && Math.floor(this.invuln * 20) % 2 === 0) ctx.globalAlpha = 0.5;

    const glowColor = this.hurtFlash > 0 ? '#ff3355' : '#00f0ff';
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 24;

    ctx.rotate(this.angle);
    ctx.fillStyle = this.hurtFlash > 0 ? '#ff8899' : '#00aaff';
    ctx.beginPath();
    ctx.moveTo(this.r + 6, 0);
    ctx.lineTo(-this.r * 0.7, -this.r * 0.75);
    ctx.lineTo(-this.r * 0.35, 0);
    ctx.lineTo(-this.r * 0.7, this.r * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, TAU);
    ctx.fill();
    ctx.restore();

    // dash recharge ring
    if (this.dashCharges < this.maxDashes) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0,240,255,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.r + 8, -Math.PI / 2, -Math.PI / 2 + TAU * (this.dashRecharge / (1.6 * this.dashCdMult)));
      ctx.stroke();
      ctx.restore();
    }
  }
}

/* ==================== BULLETS ==================== */
class Bullet {
  constructor(x, y, angle, player, damageMult) {
    this.x = x; this.y = y;
    this.px = x; this.py = y;
    this.angle = angle;
    this.speed = player.bulletSpeed;
    this.r = 4;
    this.damage = player.damage * damageMult;
    this.pierce = player.pierce;
    this.critChance = player.critChance;
    this.ricochet = player.ricochet;
    this.explosive = player.explosive;
    this.cryo = player.cryo;
    this.volt = player.volt;
    this.singularity = player.singularity;
    this.lifesteal = player.lifesteal;
    this.range = 900 * player.bulletRangeMult;
    this.traveled = 0;
    this.dead = false;
    this.hitSet = new Set();
    this.color = '#ffe66d';
    this.trail = [];
  }

  update(dt, game) {
    this.px = this.x; this.py = this.y;
    const step = this.speed * dt;
    this.x += Math.cos(this.angle) * step;
    this.y += Math.sin(this.angle) * step;
    this.traveled += step;

    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 6) this.trail.shift();

    // wall bounce / die
    const m = 12;
    let bounced = false;
    if (this.x < m) { this.x = m; this.angle = Math.PI - this.angle; bounced = true; }
    else if (this.x > game.W - m) { this.x = game.W - m; this.angle = Math.PI - this.angle; bounced = true; }
    if (this.y < m) { this.y = m; this.angle = -this.angle; bounced = true; }
    else if (this.y > game.H - m) { this.y = game.H - m; this.angle = -this.angle; bounced = true; }
    if (bounced) {
      if (this.ricochet > 0) { this.ricochet--; Audio.hit(); }
      else { this.dead = true; this.spawnImpact(game); return; }
    }

    if (this.traveled > this.range) { this.dead = true; return; }

    // enemy collision
    for (const e of game.enemies) {
      if (e.dead || this.hitSet.has(e)) continue;
      if (dist2(this.x, this.y, e.x, e.y) < (this.r + e.r) ** 2) {
        this.hitEnemy(e, game);
        this.hitSet.add(e);
        if (this.pierce > 0) { this.pierce--; }
        else { this.dead = true; }
        if (this.dead) { this.spawnImpact(game); return; }
      }
    }
  }

  hitEnemy(e, game) {
    const crit = chance(this.critChance);
    let dmg = this.damage * (crit ? 2 : 1);
    if (e.slowTimer > 0 && game.player.shatter > 0) {
      dmg *= 1 + game.player.shatter;
    }
    e.takeDamage(dmg, game, crit);
    if (crit) Audio.crit(); else Audio.hit();

    if (this.lifesteal > 0 && game.player.hp < game.player.maxHp) {
      game.player.hp = Math.min(game.player.maxHp, game.player.hp + dmg * this.lifesteal);
    }

    if (this.cryo > 0) {
      e.slowTimer = Math.max(e.slowTimer, 2);
      e.slowFactor = Math.max(e.slowFactor, 0.35 + this.cryo * 0.1);
      for (let i = 0; i < 4; i++) {
        const a = rand(0, TAU);
        game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(30, 90), Math.sin(a) * rand(30, 90), '#7df9ff', rand(1, 2.5), 0.4, 0.9));
      }
    }

    if (this.volt > 0 && chance(0.3 + this.volt * 0.1)) {
      const jumps = 1 + game.player.overcharge * 2;
      const chainDmg = this.damage * (0.5 + game.player.overcharge * 0.6);
      game.chainLightning(e.x, e.y, chainDmg, jumps, new Set([e]));
    }

    if (this.explosive > 0) {
      const radius = 55 + this.explosive * 20;
      game.explodeAt(this.x, this.y, radius, this.damage * 0.6 * this.explosive, '#ff8c00', false);
    }

    if (this.singularity && chance(0.25)) {
      game.effects.push(new BlackHole(this.x, this.y, this.damage));
    }

    for (let i = 0; i < 6; i++) {
      const a = this.angle + Math.PI + rand(-0.8, 0.8);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(60, 200), Math.sin(a) * rand(60, 200), crit ? '#fff' : this.color, rand(1, 2.5), 0.25, 0.9));
    }
  }

  spawnImpact(game) {
    for (let i = 0; i < 4; i++) {
      const a = rand(0, TAU);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(30, 100), Math.sin(a) * rand(30, 100), this.color, rand(1, 2), 0.2, 0.9));
    }
  }

  render(ctx) {
    ctx.save();
    ctx.strokeStyle = this.color;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = this.r;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (this.trail.length > 1) {
      ctx.moveTo(this.trail[0].x, this.trail[0].y);
      for (const t of this.trail) ctx.lineTo(t.x, t.y);
    } else {
      ctx.moveTo(this.px, this.py);
      ctx.lineTo(this.x, this.y);
    }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r * 0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

class EnemyBullet {
  constructor(x, y, angle, speed, damage) {
    this.x = x; this.y = y;
    this.px = x; this.py = y;
    this.angle = angle;
    this.speed = speed;
    this.damage = damage;
    this.r = 6;
    this.dead = false;
    this.life = 6;
  }
  update(dt, game) {
    this.px = this.x; this.py = this.y;
    this.x += Math.cos(this.angle) * this.speed * dt;
    this.y += Math.sin(this.angle) * this.speed * dt;
    this.life -= dt;
    if (this.life <= 0 || this.x < 0 || this.x > game.W || this.y < 0 || this.y > game.H) this.dead = true;
  }
  render(ctx) {
    ctx.save();
    ctx.strokeStyle = '#ff3355';
    ctx.shadowColor = '#ff3355';
    ctx.shadowBlur = 14;
    ctx.lineWidth = this.r;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(this.px, this.py);
    ctx.lineTo(this.x, this.y);
    ctx.stroke();
    ctx.restore();
  }
}

/* ==================== ENEMIES ==================== */
const ENEMY_TYPES = {
  grunt:   { r: 16, hp: 30,  speed: 90,  color: '#ff5544', score: 10, contactDamage: 10, shape: 'square' },
  runner:  { r: 11, hp: 18,  speed: 200, color: '#ffaa33', score: 14, contactDamage: 8,  shape: 'triangle' },
  tank:    { r: 26, hp: 130, speed: 55,  color: '#cc22ff', score: 30, contactDamage: 18, shape: 'hex' },
  shooter: { r: 15, hp: 45,  speed: 70,  color: '#ff2bd6', score: 22, contactDamage: 10, shape: 'diamond', ranged: true },
  bomber:  { r: 14, hp: 25,  speed: 140, color: '#ff8c00', score: 18, contactDamage: 12, shape: 'circle', explodes: true },
  boss:    { r: 52, hp: 900, speed: 45,  color: '#ff1144', score: 300, contactDamage: 25, shape: 'boss', ranged: true, isBoss: true },
};

class Enemy {
  constructor(x, y, type, wave) {
    const def = ENEMY_TYPES[type];
    this.type = type;
    this.x = x; this.y = y;
    this.r = def.r;
    this.color = def.color;
    this.shape = def.shape;
    this.speed = def.speed * (1 + wave * 0.03);
    this.maxHp = def.hp * (1 + (wave - 1) * 0.35);
    this.hp = this.maxHp;
    this.contactDamage = def.contactDamage * (1 + wave * 0.08);
    this.scoreValue = def.score * (1 + wave * 0.1);
    this.ranged = !!def.ranged;
    this.isBoss = !!def.isBoss;
    this.kx = 0; this.ky = 0;
    this.dead = false;
    this.slowTimer = 0;
    this.slowFactor = 0;
    this.freezeTimer = 0;
    this.hitFlash = 0;
    this.shootCd = rand(1, 2.5);
    this.angle = 0;
    this.wobble = rand(0, TAU);
    this.spawnAnim = 0.4;
    this.patternTimer = 2;
    this.pattern = 0;
  }

  update(dt, game) {
    if (this.dead) return;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this.spawnAnim = Math.max(0, this.spawnAnim - dt);
    if (this.slowTimer > 0) this.slowTimer -= dt;
    if (this.freezeTimer > 0) { this.freezeTimer -= dt; return; }

    const p = game.player;
    if (!p || p.dead) return;

    const slowMult = this.slowTimer > 0 ? (1 - this.slowFactor) : 1;
    const spd = this.speed * slowMult;
    const a = angleTo(this.x, this.y, p.x, p.y);
    this.angle = a;

    if (this.isBoss) {
      this.updateBoss(dt, game, a, spd);
    } else if (this.ranged) {
      const d = dist(this.x, this.y, p.x, p.y);
      const ideal = 280;
      let mv = 0;
      if (d > ideal + 40) mv = 1;
      else if (d < ideal - 40) mv = -1;
      this.x += Math.cos(a) * spd * mv * dt + this.kx * dt;
      this.y += Math.sin(a) * spd * mv * dt + this.ky * dt;
      this.x += Math.cos(a + Math.PI / 2) * spd * 0.5 * Math.sin(game.time * 2 + this.wobble) * dt;
      this.y += Math.sin(a + Math.PI / 2) * spd * 0.5 * Math.sin(game.time * 2 + this.wobble) * dt;
      this.shootCd -= dt * slowMult;
      if (this.shootCd <= 0 && d < 600) {
        this.shootCd = rand(1.4, 2.2);
        game.enemyBullets.push(new EnemyBullet(this.x, this.y, a, 320, 10 + game.wave));
        Audio.enemyShoot();
      }
    } else {
      this.wobble += dt * 4;
      const wob = Math.sin(this.wobble) * 0.3;
      this.x += (Math.cos(a + wob) * spd + this.kx) * dt;
      this.y += (Math.sin(a + wob) * spd + this.ky) * dt;
    }

    this.kx *= Math.pow(0.002, dt);
    this.ky *= Math.pow(0.002, dt);

    this.x = clamp(this.x, this.r, game.W - this.r);
    this.y = clamp(this.y, this.r, game.H - this.r);
  }

  updateBoss(dt, game, a, spd) {
    const p = game.player;
    this.patternTimer -= dt;
    const d = dist(this.x, this.y, p.x, p.y);
    const ideal = 320;
    const mv = d > ideal ? 1 : -0.6;
    this.x += Math.cos(a) * spd * mv * dt + this.kx * dt;
    this.y += Math.sin(a) * spd * mv * dt + this.ky * dt;
    this.x += Math.cos(a + Math.PI / 2) * spd * 0.7 * dt;
    this.y += Math.sin(a + Math.PI / 2) * spd * 0.7 * dt;

    if (this.patternTimer <= 0) {
      this.pattern = (this.pattern + 1) % 3;
      this.patternTimer = 2.6;
      const w = game.wave;
      if (this.pattern === 0) {
        const n = 14 + Math.floor(w / 5) * 2;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * TAU + game.time;
          game.enemyBullets.push(new EnemyBullet(this.x, this.y, ang, 260, 12 + w));
        }
        Audio.enemyShoot();
        game.shake = Math.max(game.shake, 4);
      } else if (this.pattern === 1) {
        for (let i = -2; i <= 2; i++) {
          game.enemyBullets.push(new EnemyBullet(this.x, this.y, a + i * 0.18, 380, 12 + w));
        }
        Audio.enemyShoot();
      } else {
        for (let i = 0; i < 2 + Math.floor(w / 10); i++) {
          const ang = rand(0, TAU);
          game.enemies.push(new Enemy(this.x + Math.cos(ang) * 80, this.y + Math.sin(ang) * 80, pick(['grunt', 'runner']), w));
        }
        game.announce('SUMMONING', '#ff3355', 0.6);
      }
    }
  }

  takeDamage(amount, game, isCrit) {
    if (this.dead) return;
    this.hp -= amount;
    this.hitFlash = 1;
    game.texts.push(new FloatText(
      this.x + rand(-8, 8), this.y - this.r - 6,
      Math.round(amount).toString(),
      isCrit ? '#ffd700' : '#fff',
      isCrit ? 22 : 15,
      isCrit
    ));
    if (this.hp <= 0) this.dead = true;
  }

  render(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);

    const scale = this.spawnAnim > 0 ? 1 - (this.spawnAnim / 0.4) * 0.8 : 1;
    ctx.scale(scale, scale);

    let col = this.color;
    if (this.freezeTimer > 0) col = '#7df9ff';
    else if (this.slowTimer > 0) col = '#66ccff';

    ctx.shadowColor = col;
    ctx.shadowBlur = this.isBoss ? 40 : 16;
    ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : col;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;

    const r = this.r;
    ctx.beginPath();
    switch (this.shape) {
      case 'square':
        ctx.rotate(this.angle + Math.PI / 4);
        ctx.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
        break;
      case 'triangle':
        ctx.rotate(this.angle);
        ctx.moveTo(r, 0); ctx.lineTo(-r * 0.8, -r * 0.8); ctx.lineTo(-r * 0.8, r * 0.8);
        ctx.closePath();
        break;
      case 'hex':
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + this.wobble * 0.2;
          const x = Math.cos(a) * r, y = Math.sin(a) * r;
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.closePath();
        break;
      case 'diamond':
        ctx.rotate(this.angle);
        ctx.moveTo(r, 0); ctx.lineTo(0, -r * 0.7); ctx.lineTo(-r, 0); ctx.lineTo(0, r * 0.7);
        ctx.closePath();
        break;
      case 'boss': {
        this.wobble += 0.05;
        const pulses = 1 + Math.sin(this.wobble) * 0.06;
        ctx.scale(pulses, pulses);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          const rr = i % 2 === 0 ? r : r * 0.72;
          const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.closePath();
        break;
      }
      default:
        ctx.arc(0, 0, r, 0, TAU);
    }
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.45, 0, TAU);
    ctx.fill();
    ctx.fillStyle = this.hitFlash > 0 ? '#fff' : col;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, TAU);
    ctx.fill();

    ctx.restore();

    // hp bar
    if (!this.isBoss && this.hp < this.maxHp) {
      const w = this.r * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(this.x - w / 2, this.y - this.r - 12, w, 4);
      ctx.fillStyle = this.color;
      ctx.fillRect(this.x - w / 2, this.y - this.r - 12, w * (this.hp / this.maxHp), 4);
    }
    if (this.isBoss && this.hp < this.maxHp) {
      const w = Math.min(500, ctx.canvas.width * 0.5);
      const bx = (ctx.canvas.width - w) / 2;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(bx, 70, w, 14);
      ctx.fillStyle = '#ff1144';
      ctx.shadowColor = '#ff1144';
      ctx.shadowBlur = 10;
      ctx.fillRect(bx, 70, w * Math.max(0, this.hp / this.maxHp), 14);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.strokeRect(bx, 70, w, 14);
    }

    if (this.freezeTimer > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(125,249,255,0.8)';
      ctx.lineWidth = 2;
      ctx.shadowColor = '#7df9ff';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.r + 4, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/* ==================== PARTICLES & TEXT ==================== */
class Particle {
  constructor(x, y, vx, vy, color, size, life, drag) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color = color;
    this.size = size;
    this.life = life;
    this.maxLife = life;
    this.drag = drag === undefined ? 0.9 : drag;
    this.dead = false;
  }
  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    const d = Math.pow(this.drag, dt * 60);
    this.vx *= d; this.vy *= d;
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
  render(ctx) {
    const a = Math.max(0, this.life / this.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = this.color;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * a, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
}

class FloatText {
  constructor(x, y, text, color, size, isCrit) {
    this.x = x; this.y = y;
    this.text = text;
    this.color = color;
    this.size = size || 16;
    this.life = isCrit ? 0.9 : 0.7;
    this.maxLife = this.life;
    this.vy = isCrit ? -90 : -60;
    this.vx = rand(-20, 20);
    this.dead = false;
    this.isCrit = isCrit;
  }
  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy *= Math.pow(0.94, dt * 60);
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
  render(ctx) {
    const a = Math.max(0, this.life / this.maxLife);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = this.color;
    ctx.font = `bold ${this.size * (this.isCrit ? 1.2 : 1)}px 'Courier New', monospace`;
    ctx.textAlign = 'center';
    ctx.shadowColor = this.color;
    ctx.shadowBlur = this.isCrit ? 12 : 6;
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}

class Pickup {
  constructor(x, y, type) {
    this.x = x; this.y = y;
    this.type = type; // health | score
    this.r = 9;
    this.life = 12;
    this.dead = false;
    this.wobble = rand(0, TAU);
    this.color = type === 'health' ? '#39ff88' : '#ffd700';
  }
  update(dt) {
    this.life -= dt;
    this.wobble += dt * 4;
  }
  collect(game) {
    Audio.pickup();
    if (this.type === 'health') {
      const heal = 15;
      game.player.hp = Math.min(game.player.maxHp, game.player.hp + heal);
      game.texts.push(new FloatText(this.x, this.y - 10, `+${heal} HP`, '#39ff88', 16));
    } else {
      const pts = 25 * game.player.scoreMult;
      game.score += pts;
      game.texts.push(new FloatText(this.x, this.y - 10, `+${Math.round(pts)}`, '#ffd700', 16));
    }
    for (let i = 0; i < 10; i++) {
      const a = rand(0, TAU);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(40, 140), Math.sin(a) * rand(40, 140), this.color, rand(1, 3), 0.4, 0.9));
    }
  }
  render(ctx) {
    const bob = Math.sin(this.wobble) * 3;
    const fading = this.life < 3;
    ctx.save();
    if (fading) ctx.globalAlpha = 0.5 + Math.sin(this.life * 10) * 0.3;
    ctx.translate(this.x, this.y + bob);
    ctx.rotate(this.wobble * 0.5);
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 16;
    ctx.fillStyle = this.color;
    if (this.type === 'health') {
      ctx.fillRect(-2.5, -8, 5, 16);
      ctx.fillRect(-8, -2.5, 16, 5);
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -9); ctx.lineTo(7, 0); ctx.lineTo(0, 9); ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/* ==================== EFFECTS ==================== */
class Explosion {
  constructor(x, y, radius, color) {
    this.x = x; this.y = y;
    this.radius = radius;
    this.color = color || '#ff8c00';
    this.life = 0.35;
    this.maxLife = 0.35;
    this.dead = false;
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
  renderUnder(ctx) {
    const t = 1 - this.life / this.maxLife;
    const r = this.radius * (0.3 + t * 0.7);
    const a = 1 - t;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a * 0.8;
    ctx.fillStyle = this.color;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 30;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

class LightningArc {
  constructor(x1, y1, x2, y2) {
    this.x1 = x1; this.y1 = y1; this.x2 = x2; this.y2 = y2;
    this.life = 0.18;
    this.maxLife = 0.18;
    this.dead = false;
    this.jitter = [];
    const segs = 6;
    for (let i = 1; i < segs; i++) {
      this.jitter.push({ t: i / segs, ox: rand(-14, 14), oy: rand(-14, 14) });
    }
  }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
  renderOver(ctx) {
    const a = this.life / this.maxLife;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = '#aef4ff';
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(this.x1, this.y1);
    for (const j of this.jitter) {
      ctx.lineTo(lerp(this.x1, this.x2, j.t) + j.ox, lerp(this.y1, this.y2, j.t) + j.oy);
    }
    ctx.lineTo(this.x2, this.y2);
    ctx.stroke();
    ctx.restore();
  }
}

class BlackHole {
  constructor(x, y, damage) {
    this.x = x; this.y = y;
    this.damage = damage;
    this.life = 1.2;
    this.maxLife = 1.2;
    this.radius = 110;
    this.dead = false;
    this.tickTimer = 0;
    this.angle = 0;
  }
  update(dt, game) {
    this.life -= dt;
    this.angle += dt * 6;
    for (const e of game.enemies) {
      const d = dist(this.x, this.y, e.x, e.y);
      if (d < this.radius && d > 1) {
        const a = angleTo(e.x, e.y, this.x, this.y);
        const pull = (1 - d / this.radius) * 500;
        e.x += Math.cos(a) * pull * dt;
        e.y += Math.sin(a) * pull * dt;
      }
    }
    this.tickTimer -= dt;
    if (this.tickTimer <= 0) {
      this.tickTimer = 0.25;
      for (const e of game.enemies) {
        if (dist(this.x, this.y, e.x, e.y) < this.radius * 0.5) {
          e.takeDamage(this.damage * 0.3, game, false);
        }
      }
    }
    if (chance(0.6)) {
      const a = rand(0, TAU), r = rand(this.radius * 0.6, this.radius);
      const px = this.x + Math.cos(a) * r, py = this.y + Math.sin(a) * r;
      const ia = angleTo(px, py, this.x, this.y);
      game.particles.push(new Particle(px, py, Math.cos(ia) * 200, Math.sin(ia) * 200, '#b026ff', rand(1, 2.5), 0.5, 0.98));
    }
    if (this.life <= 0) {
      this.dead = true;
      game.explodeAt(this.x, this.y, this.radius * 0.8, this.damage * 1.5, '#b026ff', false);
    }
  }
  renderUnder(ctx) {
    const a = Math.min(1, this.life / 0.3);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.strokeStyle = `rgba(176,38,255,${a * 0.8})`;
    ctx.shadowColor = '#b026ff';
    ctx.shadowBlur = 24;
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, this.radius * (0.3 + i * 0.2), this.radius * (0.12 + i * 0.08), i * 0.8, 0, TAU);
      ctx.stroke();
    }
    ctx.rotate(-this.angle);
    ctx.fillStyle = `rgba(0,0,0,${a})`;
    ctx.beginPath();
    ctx.arc(0, 0, this.radius * 0.18, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

class ArtilleryStrike {
  constructor(x, y, delay, player) {
    this.x = x; this.y = y;
    this.delay = delay;
    this.timer = delay;
    this.player = player;
    this.dead = false;
    this.exploded = false;
    this.radius = 90;
  }
  update(dt, game) {
    this.timer -= dt;
    if (this.timer <= 0 && !this.exploded) {
      this.exploded = true;
      game.explodeAt(this.x, this.y, this.radius, this.player.damage * 3, '#ffd700', false);
      this.dead = true;
    }
  }
  renderUnder(ctx) {
    const t = 1 - this.timer / this.delay;
    ctx.save();
    ctx.strokeStyle = `rgba(255,215,0,${0.4 + t * 0.6})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(255,215,0,${0.1 + t * 0.2})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * t, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,215,0,${0.6 + t * 0.4})`;
    ctx.beginPath();
    ctx.moveTo(this.x - 12, this.y); ctx.lineTo(this.x + 12, this.y);
    ctx.moveTo(this.x, this.y - 12); ctx.lineTo(this.x, this.y + 12);
    ctx.stroke();
    ctx.restore();
  }
}
