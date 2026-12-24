'use strict';
/* ==================================================================
   NEON ROGUE — Entities (FPS world space)
   Positions live in 2D world px on the grid map; the renderer
   projects them into first-person view. Rendering is descriptor-
   based: game.collectSprites() reads each entity's sprite info.
   ================================================================== */

class Player {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.r = 18;                  // collision radius (world px)
    this.kx = 0; this.ky = 0;
    this.angle = 0;               // yaw
    this.pitch = 0;               // vertical look offset (low-res screen px)
    this.dead = false;
    this.invuln = 0;
    this.hurtFlash = 0;

    // base stats (world px / second)
    this.baseMaxHp = 100;
    this.baseSpeed = 300;
    this.baseFireRate = 5;
    this.baseDamage = 12;
    this.baseBulletSpeed = 900;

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

    // view / weapon feel
    this.recoil = 0;
    this.bobPhase = 0;
    this.bobAmp = 0;
    this.viewBob = 0;
    this.lastStep = 0;
    this.muzzle = 0;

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
    this.recoil = Math.max(0, this.recoil - dt * 6);
    this.muzzle = Math.max(0, this.muzzle - dt);

    // movement relative to yaw
    let f = 0, s = 0;
    if (Input.keys['KeyW'] || Input.keys['ArrowUp']) f += 1;
    if (Input.keys['KeyS'] || Input.keys['ArrowDown']) f -= 1;
    if (Input.keys['KeyD'] || Input.keys['ArrowRight']) s += 1;
    if (Input.keys['KeyA'] || Input.keys['ArrowLeft']) s -= 1;
    const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
    const rx = Math.cos(this.angle + Math.PI / 2), ry = Math.sin(this.angle + Math.PI / 2);
    let mx = fx * f + rx * s, my = fy * f + ry * s;
    const ml = Math.hypot(mx, my);
    if (ml > 0) { mx /= ml; my /= ml; }

    // weapon bob follows movement
    const moving = ml > 0 && this.dashTime <= 0;
    this.bobAmp = lerp(this.bobAmp, moving ? 1 : 0, 1 - Math.pow(0.001, dt));
    if (moving) this.bobPhase += dt * 8;
    this.viewBob = Math.sin(this.bobPhase * 2) * 1.4 * this.bobAmp + Math.sin(game.time * 1.4) * 0.35;
    const step = Math.floor(this.bobPhase / Math.PI);
    if (moving && step !== this.lastStep) {
      this.lastStep = step;
      Audio.footstep(step & 1);
    }

    if (this.dashTime > 0) {
      this.dashTime -= dt;
      const dashSpeed = 1400;
      Map.moveEntity(this, Math.cos(this.dashAngle) * dashSpeed * dt, Math.sin(this.dashAngle) * dashSpeed * dt);
      this.invuln = Math.max(this.invuln, 0.1);
      game.particles.push(new Particle(this.x, this.y, rand(-20, 20), rand(-20, 20), '#77776f', rand(2, 4), 0.35, 0.9, 30));
    } else {
      Map.moveEntity(this, (mx * this.speed + this.kx) * dt, (my * this.speed + this.ky) * dt);
    }
    this.kx *= Math.pow(0.001, dt);
    this.ky *= Math.pow(0.001, dt);

    // dash recharge + trigger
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
      if (this.bulletTime > 0) this.bulletTimeTimer = 2;
    }
    if (!Input.keys['Space']) this._dashLatch = false;

    // shooting
    this.fireCd -= dt;
    if (Input.mouse.down && this.fireCd <= 0 && !game.inputLocked()) {
      this.fireCd = 1 / this.fireRate;
      this.shoot(game);
    }

    if (this.berserker) this.recalcStats();
  }

  shoot(game) {
    const count = 1 + this.extraProjectiles;
    const spread = this.spread;
    const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
      const a = this.angle + t * spread + rand(-0.02, 0.02);
      const b = new Bullet(this.x + fx * 26, this.y + fy * 26, a, this, 1);
      game.bullets.push(b);
    }
    if (this.hpDrainPerShot > 0) {
      this.hp -= this.hpDrainPerShot;
      if (this.hp <= 0) this.takeDamage(9999, game);
    }
    for (let i = 0; i < 4; i++) {
      const a = this.angle + rand(-0.3, 0.3);
      game.particles.push(new Particle(
        this.x + fx * 30, this.y + fy * 30,
        Math.cos(a) * rand(80, 200), Math.sin(a) * rand(80, 200),
        i === 0 ? '#ffd28a' : '#66645e', rand(1, 2.5), i === 0 ? 0.1 : 0.35, 0.9, 35
      ));
    }
    this.recoil = Math.min(1, this.recoil + 0.45);
    this.muzzle = 0.05;
    game.shake = Math.max(game.shake, 1.2);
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
    for (let i = 0; i < 14; i++) {
      const a = rand(0, TAU);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(60, 240), Math.sin(a) * rand(60, 240), '#6f0d16', rand(1, 3), rand(0.3, 0.6), 0.92, 30));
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
          game.particles.push(new Particle(this.x, this.y, Math.cos(a) * sp, Math.sin(a) * sp, pick(['#6f0d16', '#2b2927', '#8b8578']), rand(1, 4), rand(0.5, 1.2), 0.94, 30));
        }
        setTimeout(() => game.gameOver(), 800);
      }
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
    this.range = 1100 * player.bulletRangeMult;
    this.traveled = 0;
    this.dead = false;
    this.hitSet = new Set();
    this.color = '#ffd28a';
  }

  update(dt, game) {
    this.px = this.x; this.py = this.y;
    const step = this.speed * dt;
    const subSteps = Math.max(1, Math.ceil(step / (CELL * 0.2)));
    const subStep = step / subSteps;
    for (let i = 0; i < subSteps; i++) {
      const nx = this.x + Math.cos(this.angle) * subStep;
      const ny = this.y + Math.sin(this.angle) * subStep;
      if (Map.isWall(nx, ny)) {
        if (this.ricochet > 0) {
          this.ricochet--;
          const hitX = Map.isWall(nx, this.y);
          const hitY = Map.isWall(this.x, ny);
          if (hitX && hitY) this.angle += Math.PI;
          else if (hitX) this.angle = Math.PI - this.angle;
          else this.angle = -this.angle;
          Audio.hit();
          continue;
        }
        this.dead = true;
        this.spawnImpact(game);
        return;
      }
      this.x = nx; this.y = ny;
      for (const e of game.enemies) {
        if (e.dead || e.spawnAnim > 0 || this.hitSet.has(e)) continue;
        if (dist2(this.x, this.y, e.x, e.y) < (this.r + e.r) ** 2) {
          this.hitEnemy(e, game);
          this.hitSet.add(e);
          if (this.pierce > 0) { this.pierce--; break; }
          this.dead = true;
          this.spawnImpact(game);
          return;
        }
      }
    }
    this.traveled += step;
    if (this.traveled > this.range) this.dead = true;
  }

  hitEnemy(e, game) {
    const crit = chance(this.critChance);
    let dmg = this.damage * (crit ? 2 : 1);
    if (e.slowTimer > 0 && game.player.shatter > 0) dmg *= 1 + game.player.shatter;
    e.takeDamage(dmg, game, crit);
    game.hitMarker = 0.12;
    game.hitMarkerCrit = crit;
    if (crit) Audio.crit(); else Audio.hit();

    if (this.lifesteal > 0 && game.player.hp < game.player.maxHp) {
      game.player.hp = Math.min(game.player.maxHp, game.player.hp + dmg * this.lifesteal);
    }
    if (this.cryo > 0) {
      e.slowTimer = Math.max(e.slowTimer, 2);
      e.slowFactor = Math.max(e.slowFactor, 0.35 + this.cryo * 0.1);
      for (let i = 0; i < 4; i++) {
        const a = rand(0, TAU);
        game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(30, 90), Math.sin(a) * rand(30, 90), '#7df9ff', rand(1, 2.5), 0.4, 0.9, 35));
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
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(60, 200), Math.sin(a) * rand(60, 200), crit ? '#a53a3a' : '#6f0d16', rand(1, 2.5), 0.25, 0.9, 35));
    }
  }

  spawnImpact(game) {
    for (let i = 0; i < 4; i++) {
      const a = rand(0, TAU);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(30, 100), Math.sin(a) * rand(30, 100), this.color, rand(1, 2), 0.2, 0.9, 35));
    }
  }

  sprite() {
    return { x: this.x, y: this.y, z: 35, h: 10, centered: true, additive: true,
      img: Sprites.orb(this.color, 32) };
  }
}

class EnemyBullet {
  constructor(x, y, angle, speed, damage, color) {
    this.x = x; this.y = y;
    this.px = x; this.py = y;
    this.angle = angle;
    this.speed = speed;
    this.damage = damage;
    this.color = color || '#a61e2d';
    this.r = 7;
    this.dead = false;
    this.life = 6;
  }
  update(dt, game) {
    this.px = this.x; this.py = this.y;
    const step = this.speed * dt;
    const subSteps = Math.max(1, Math.ceil(step / (CELL * 0.2)));
    const subStep = step / subSteps;
    for (let i = 0; i < subSteps; i++) {
      const nx = this.x + Math.cos(this.angle) * subStep;
      const ny = this.y + Math.sin(this.angle) * subStep;
      if (Map.isWall(nx, ny)) { this.dead = true; return; }
      this.x = nx; this.y = ny;
    }
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
  sprite() {
    return { x: this.x, y: this.y, z: 35, h: 14, centered: true, additive: true,
      img: Sprites.orb(this.color, 32) };
  }
}

/* ==================== ENEMIES ==================== */
const ENEMY_TYPES = {
  grunt:   { r: 16, hp: 30,  speed: 120, color: '#9b9388', height: 72, score: 10, contactDamage: 10, shape: 'husk' },
  runner:  { r: 11, hp: 18,  speed: 260, color: '#9c8f82', height: 48, score: 14, contactDamage: 8,  shape: 'crawler' },
  tank:    { r: 26, hp: 130, speed: 75,  color: '#8b7d70', height: 94, score: 30, contactDamage: 18, shape: 'brute' },
  shooter: { r: 15, hp: 45,  speed: 95,  color: '#7f8b70', height: 78, score: 22, contactDamage: 10, shape: 'spitter', ranged: true },
  bomber:  { r: 14, hp: 25,  speed: 180, color: '#9a7658', height: 66, score: 18, contactDamage: 12, shape: 'bloater', explodes: true },
  boss:    { r: 52, hp: 900, speed: 60,  color: '#b9a7a0', height: 190, score: 300, contactDamage: 25, shape: 'warden', ranged: true, isBoss: true },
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
    this.moveAngle = 0;
    this.wobble = rand(0, TAU);
    this.spawnAnim = 0;
    this.spawnDuration = 0.65;
    this.walkPhase = rand(0, TAU);
    this.walkFrame = 0;
    this.patternTimer = 2;
    this.pattern = 0;
    this.avoidTimer = 0;
    this.avoidDir = 1;
  }

  update(dt, game) {
    if (this.dead) return;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this.spawnAnim = Math.max(0, this.spawnAnim - dt);
    if (this.slowTimer > 0) this.slowTimer -= dt;
    if (this.freezeTimer > 0) { this.freezeTimer -= dt; return; }
    if (this.spawnAnim > 0) return;

    const p = game.player;
    if (!p || p.dead) return;

    const slowMult = this.slowTimer > 0 ? (1 - this.slowFactor) : 1;
    const spd = this.speed * slowMult;
    const a = angleTo(this.x, this.y, p.x, p.y);
    this.angle = a;
    const los = Map.hasLOS(this.x, this.y, p.x, p.y);
    const flowAngle = los ? a : Map.flowDirection(this.x, this.y);
    const desiredAngle = flowAngle === null || flowAngle === undefined ? a : flowAngle;
    this.moveAngle = turnToward(this.moveAngle, desiredAngle, dt * 5);

    let dx = 0, dy = 0;
    if (this.isBoss) {
      this.updateBoss(dt, game, a, spd, los, this.moveAngle);
      return;
    } else if (this.ranged) {
      const d = dist(this.x, this.y, p.x, p.y);
      const ideal = 300;
      let mv = 0;
      if (d > ideal + 40 || !los) mv = 1;
      else if (d < ideal - 40) mv = -1;
      dx = Math.cos(this.moveAngle) * spd * mv;
      dy = Math.sin(this.moveAngle) * spd * mv;
      const strafe = los ? Math.sin(game.time * 1.4 + this.wobble) * spd * 0.35 : 0;
      dx += Math.cos(a + Math.PI / 2) * strafe;
      dy += Math.sin(a + Math.PI / 2) * strafe;
      this.shootCd -= dt * slowMult;
      if (this.shootCd <= 0 && d < 700 && los) {
        this.shootCd = rand(1.4, 2.2);
        game.enemyBullets.push(new EnemyBullet(this.x, this.y, a, 340, 10 + game.wave, '#9fbd78'));
        Audio.enemyShoot();
      }
    } else {
      this.wobble += dt * 3;
      const wob = Math.sin(this.wobble) * 0.12;
      dx = Math.cos(this.moveAngle + wob) * spd;
      dy = Math.sin(this.moveAngle + wob) * spd;
    }

    if (this.avoidTimer > 0) {
      this.avoidTimer -= dt;
      dx = Math.cos(this.moveAngle + Math.PI / 2 * this.avoidDir) * spd;
      dy = Math.sin(this.moveAngle + Math.PI / 2 * this.avoidDir) * spd;
    }
    const wantMove = Math.hypot(dx, dy) * dt;
    const moved = Map.moveEntity(this, (dx + this.kx) * dt, (dy + this.ky) * dt);
    if (moved > 0.001) {
      this.walkPhase += moved * 0.12;
      this.walkFrame = 1 + (Math.floor(this.walkPhase) & 1);
    } else {
      this.walkFrame = 0;
    }
    if (wantMove > 0.01 && moved < wantMove * 0.2 && this.avoidTimer <= 0) {
      this.avoidTimer = rand(0.25, 0.55);
      this.avoidDir = chance(0.5) ? 1 : -1;
    }

    this.kx *= Math.pow(0.002, dt);
    this.ky *= Math.pow(0.002, dt);
  }

  updateBoss(dt, game, a, spd, los, moveAngle) {
    const p = game.player;
    this.patternTimer -= dt;
    const d = dist(this.x, this.y, p.x, p.y);
    const ideal = 340;
    const mv = (d > ideal || !los) ? 1 : -0.6;
    const orbit = los ? 0.55 : 0.12;
    const dx = Math.cos(moveAngle) * spd * mv + Math.cos(a + Math.PI / 2) * spd * orbit;
    const dy = Math.sin(moveAngle) * spd * mv + Math.sin(a + Math.PI / 2) * spd * orbit;
    const moved = Map.moveEntity(this, (dx + this.kx) * dt, (dy + this.ky) * dt);
    if (moved > 0.001) {
      this.walkPhase += moved * 0.08;
      this.walkFrame = 1 + (Math.floor(this.walkPhase) & 1);
    }
    this.kx *= Math.pow(0.002, dt);
    this.ky *= Math.pow(0.002, dt);

    if (this.patternTimer <= 0) {
      this.pattern = (this.pattern + 1) % 3;
      this.patternTimer = 2.6;
      const w = game.wave;
      if (this.pattern === 0) {
        const n = 14 + Math.floor(w / 5) * 2;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * TAU + game.time;
          game.enemyBullets.push(new EnemyBullet(this.x, this.y, ang, 280, 12 + w));
        }
        Audio.enemyShoot();
        game.shake = Math.max(game.shake, 4);
      } else if (this.pattern === 1) {
        if (los) {
          for (let i = -2; i <= 2; i++) {
            game.enemyBullets.push(new EnemyBullet(this.x, this.y, a + i * 0.18, 400, 12 + w));
          }
          Audio.enemyShoot();
        }
      } else {
        for (let i = 0; i < 2 + Math.floor(w / 10); i++) {
          game.spawnMinion(pick(['grunt', 'runner']), this);
        }
        game.announce('THE WARDEN CALLS', '#b8a89a', 0.8);
        Audio.growl(1);
      }
    }
  }

  takeDamage(amount, game, isCrit) {
    if (this.dead || this.spawnAnim > 0) return;
    this.hp -= amount;
    this.hitFlash = 1;
    game.texts.push(new FloatText(
      this.x + rand(-8, 8), this.y + rand(-8, 8), ENEMY_TYPES[this.type].height + 14,
      Math.round(amount).toString(),
      isCrit ? '#ffd700' : '#fff',
      isCrit ? 22 : 15,
      isCrit
    ));
    if (this.hp <= 0) this.dead = true;
  }

  sprite() {
    let tint = null;
    if (this.freezeTimer > 0) tint = '#7df9ff';
    else if (this.slowTimer > 0) tint = '#66ccff';
    const flash = this.hitFlash > 0.5;
    const alpha = this.spawnAnim > 0 ? 1 - this.spawnAnim / this.spawnDuration : 1;
    return {
      x: this.x, y: this.y, z: 0,
      h: ENEMY_TYPES[this.type].height,
      centered: false,
      anchor: 0.96,
      alpha,
      img: Sprites.enemy(this.type, flash, tint, this.walkFrame),
    };
  }
}

class SpawnPortal {
  constructor(x, y, type, wave, delay) {
    this.x = x; this.y = y;
    this.type = type;
    this.wave = wave;
    this.timer = delay === undefined ? 1.1 : delay;
    this.duration = this.timer;
    this.dead = false;
    this.delayCount = 0;
    this.phase = rand(0, TAU);
    this.progress = 0;
  }

  update(dt, game) {
    this.timer -= dt;
    this.phase += dt * 5;
    this.progress = clamp(this.progress + dt / (this.duration + 1.2), 0, 1);
    if (this.timer > 0) return;
    const tooClose = game.player && dist(this.x, this.y, game.player.x, game.player.y) < 100;
    if (tooClose && this.delayCount < 3) {
      this.delayCount++;
      this.timer = 0.35;
      return;
    }
    const enemy = new Enemy(this.x, this.y, this.type, this.wave);
    enemy.spawnDuration = enemy.isBoss ? 1.1 : 0.65;
    enemy.spawnAnim = enemy.spawnDuration;
    game.enemies.push(enemy);
    this.dead = true;
    Audio.growl(enemy.isBoss ? 1 : 0.45);
  }

  sprite() {
    return {
      x: this.x, y: this.y, z: 48,
      h: 70 + this.progress * 45,
      centered: true,
      additive: true,
      alpha: 0.35 + Math.sin(this.phase) * 0.12 + this.progress * 0.35,
      img: Sprites.portal(),
    };
  }
}

/* ==================== PARTICLES & TEXT ==================== */
class Particle {
  constructor(x, y, vx, vy, color, size, life, drag, z) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color = color;
    this.size = size;
    this.life = life;
    this.maxLife = life;
    this.drag = drag === undefined ? 0.9 : drag;
    this.z = z === undefined ? 30 : z;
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
}

class FloatText {
  constructor(x, y, z, text, color, size, isCrit) {
    this.x = x; this.y = y; this.z = z;
    this.text = text;
    this.color = color;
    this.size = size || 16;
    this.life = isCrit ? 0.9 : 0.7;
    this.maxLife = this.life;
    this.vz = isCrit ? 60 : 40;
    this.dead = false;
    this.isCrit = isCrit;
  }
  update(dt) {
    this.z += this.vz * dt;
    this.vz *= Math.pow(0.94, dt * 60);
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }
}

class Pickup {
  constructor(x, y, type) {
    this.x = x; this.y = y;
    this.type = type;
    this.r = 12;
    this.life = 12;
    this.dead = false;
    this.wobble = rand(0, TAU);
    this.color = type === 'health' ? '#a61e2d' : '#8f8264';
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
      game.texts.push(new FloatText(this.x, this.y, 30, `+${heal} HP`, '#39ff88', 16));
    } else {
      const pts = 25 * game.player.scoreMult;
      game.score += pts;
      game.texts.push(new FloatText(this.x, this.y, 30, `+${Math.round(pts)}`, '#ffd700', 16));
    }
    for (let i = 0; i < 10; i++) {
      const a = rand(0, TAU);
      game.particles.push(new Particle(this.x, this.y, Math.cos(a) * rand(40, 140), Math.sin(a) * rand(40, 140), this.color, rand(1, 3), 0.4, 0.9, 20));
    }
  }
  sprite() {
    const fading = this.life < 3 ? 0.5 + Math.sin(this.life * 10) * 0.3 : 1;
    return { x: this.x, y: this.y, z: 12 + Math.sin(this.wobble) * 2, h: 26,
      centered: true, additive: false, alpha: fading, img: Sprites.pickup(this.type) };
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
  sprite() {
    const t = 1 - this.life / this.maxLife;
    return {
      x: this.x, y: this.y, z: this.radius * 0.25,
      h: this.radius * 2 * (0.3 + t * 0.7),
      centered: true, additive: true, alpha: 1 - t,
      img: Sprites.orb(this.color, 128),
    };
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
  sprite() { return null; } // drawn as a projected polyline by the game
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
      if (e.spawnAnim > 0) continue;
      const d = dist(this.x, this.y, e.x, e.y);
      if (d < this.radius && d > 1) {
        const a = angleTo(e.x, e.y, this.x, this.y);
        const pull = (1 - d / this.radius) * 500;
        Map.moveEntity(e, Math.cos(a) * pull * dt, Math.sin(a) * pull * dt);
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
      game.particles.push(new Particle(px, py, Math.cos(ia) * 200, Math.sin(ia) * 200, '#b026ff', rand(1, 2.5), 0.5, 0.98, 45));
    }
    if (this.life <= 0) {
      this.dead = true;
      game.explodeAt(this.x, this.y, this.radius * 0.8, this.damage * 1.5, '#b026ff', false);
    }
  }
  sprite() {
    return { x: this.x, y: this.y, z: 50, h: 110, centered: true,
      alpha: Math.min(1, this.life / 0.3), img: Sprites.blackHole() };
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
  sprite() { return null; } // floor marker drawn by the game
}
