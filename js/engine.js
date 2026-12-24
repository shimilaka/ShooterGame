'use strict';
/* ==================================================================
   NEON ROGUE — FPS engine: grid map, raycasting renderer, sprites
   World space is measured in "world px"; one map cell = CELL px.
   Gameplay lives in 2D world space; this module projects it into a
   first-person view with raycast walls, textured floor/ceiling casting,
   and depth-tested billboard sprites.
   ================================================================== */

const CELL = 80;
const MAP_W = 32, MAP_H = 32;
const WORLD_W = MAP_W * CELL, WORLD_H = MAP_H * CELL;
const WALL_H = 120;              // tall, claustrophobic facility walls
const CAM_H = 72;                // eye height
const FOG_DIST = 1600;
const FLASHLIGHT_RANGE = 1250;
const PLANE_LEN = 0.8;           // ~77 degree horizontal FOV
const NEAR_CLIP = 18;

function hash01(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

const NOISE = new Float32Array(256 * 256);
for (let y = 0; y < 256; y++) {
  for (let x = 0; x < 256; x++) NOISE[x + y * 256] = hash01(x, y);
}

/* ==================== MAP ==================== */
const Map = {
  grid: [],
  spawnCells: [],
  reachable: null,
  decals: Object.create(null),
  decalOrder: [],
  flow: null,
  flowTimer: 0,
  flowPlayerCell: -1,

  generate() {
    this.grid = [];
    for (let y = 0; y < MAP_H; y++) {
      const row = [];
      for (let x = 0; x < MAP_W; x++) {
        row.push((x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) ? 1 : 0);
      }
      this.grid.push(row);
    }
    const cx = MAP_W / 2, cy = MAP_H / 2;
    for (let i = 0; i < 42; i++) {
      const w = randInt(1, 3), h = randInt(1, 3);
      const x = randInt(2, MAP_W - 3 - w), y = randInt(2, MAP_H - 3 - h);
      if (Math.abs(x + w / 2 - cx) < 5 && Math.abs(y + h / 2 - cy) < 5) continue;
      const type = chance(0.18) ? 2 : 1;
      for (let yy = y; yy < y + h; yy++)
        for (let xx = x; xx < x + w; xx++) this.grid[yy][xx] = type;
    }
    this.decals = Object.create(null);
    this.decalOrder = [];
    this.rebuildReachability();
  },

  rebuildReachability() {
    const size = MAP_W * MAP_H;
    this.reachable = new Uint8Array(size);
    const startX = Math.floor(MAP_W / 2), startY = Math.floor(MAP_H / 2);
    const start = startY * MAP_W + startX;
    const queue = [start];
    this.reachable[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      const idx = queue[head];
      const x = idx % MAP_W, y = Math.floor(idx / MAP_W);
      const neighbors = [x > 0 ? idx - 1 : -1, x < MAP_W - 1 ? idx + 1 : -1,
        y > 0 ? idx - MAP_W : -1, y < MAP_H - 1 ? idx + MAP_W : -1];
      for (const ni of neighbors) {
        if (ni < 0 || this.reachable[ni]) continue;
        const nx = ni % MAP_W, ny = Math.floor(ni / MAP_W);
        if (this.grid[ny][nx] > 0) continue;
        this.reachable[ni] = 1;
        queue.push(ni);
      }
    }
    // Seal isolated pockets so nothing can spawn in an unreachable room.
    for (let y = 1; y < MAP_H - 1; y++) {
      for (let x = 1; x < MAP_W - 1; x++) {
        const idx = y * MAP_W + x;
        if (this.grid[y][x] === 0 && !this.reachable[idx]) this.grid[y][x] = 1;
      }
    }
    this.spawnCells = [];
    for (let y = 1; y < MAP_H - 1; y++) {
      for (let x = 1; x < MAP_W - 1; x++) {
        if (!this.reachable[y * MAP_W + x] || this.grid[y][x] > 0) continue;
        const wx = (x + 0.5) * CELL, wy = (y + 0.5) * CELL;
        if (!this.collides(wx, wy, 22)) this.spawnCells.push({ x: wx, y: wy, cx: x, cy: y });
      }
    }
    this.flow = null;
    this.flowPlayerCell = -1;
  },

  cellAt(cx, cy) {
    if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return 1;
    return this.grid[cy][cx];
  },

  at(x, y) { return this.cellAt(Math.floor(x / CELL), Math.floor(y / CELL)); },
  isWall(x, y) { return this.at(x, y) > 0; },

  collides(x, y, r) {
    return this.isWall(x - r, y - r) || this.isWall(x + r, y - r) ||
           this.isWall(x - r, y + r) || this.isWall(x + r, y + r);
  },

  // Substepped, axis-separated movement: no tunneling and smooth wall sliding.
  moveEntity(e, dx, dy) {
    const ox = e.x, oy = e.y;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (CELL * 0.2)));
    dx /= steps; dy /= steps;
    const r = Math.max(6, (e.r || 12) * 0.5);
    for (let i = 0; i < steps; i++) {
      if (dx !== 0 && !this.collides(e.x + dx, e.y, r)) e.x += dx;
      if (dy !== 0 && !this.collides(e.x, e.y + dy, r)) e.y += dy;
    }
    e.x = clamp(e.x, CELL, WORLD_W - CELL);
    e.y = clamp(e.y, CELL, WORLD_H - CELL);
    return dist(ox, oy, e.x, e.y);
  },

  hasLOS(x1, y1, x2, y2) {
    const d = dist(x1, y1, x2, y2);
    const steps = Math.ceil(d / (CELL * 0.12));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isWall(lerp(x1, x2, t), lerp(y1, y2, t))) return false;
    }
    return true;
  },

  // Returns null when no valid spot exists; callers must delay rather than teleport.
  randomEmptySpot(minDistFrom, minDist, filter) {
    if (!this.spawnCells.length) return null;
    for (let tries = 0; tries < 140; tries++) {
      const cell = pick(this.spawnCells);
      const x = cell.x + rand(-CELL * 0.16, CELL * 0.16);
      const y = cell.y + rand(-CELL * 0.16, CELL * 0.16);
      if (this.collides(x, y, 20)) continue;
      if (minDistFrom && dist(x, y, minDistFrom.x, minDistFrom.y) < minDist) continue;
      if (filter && !filter(x, y)) continue;
      return { x, y };
    }
    return null;
  },

  nearbyEmptySpot(x, y, radius) {
    if (!this.collides(x, y, 16)) return { x, y };
    for (let i = 0; i < 40; i++) {
      const a = rand(0, TAU), r = rand(radius * 0.25, radius);
      const nx = x + Math.cos(a) * r, ny = y + Math.sin(a) * r;
      if (!this.collides(nx, ny, 16)) return { x: nx, y: ny };
    }
    return null;
  },

  addDecal(x, y, r) {
    const decal = { x, y, r, keys: [], seed: hash01(Math.floor(x / CELL), Math.floor(y / CELL)) };
    const minX = Math.floor((x - r) / CELL), maxX = Math.floor((x + r) / CELL);
    const minY = Math.floor((y - r) / CELL), maxY = Math.floor((y + r) / CELL);
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const key = cx + ',' + cy;
        if (!this.decals[key]) this.decals[key] = [];
        this.decals[key].push(decal);
        decal.keys.push(key);
      }
    }
    this.decalOrder.push(decal);
    if (this.decalOrder.length > 70) {
      const old = this.decalOrder.shift();
      for (const key of old.keys) {
        const arr = this.decals[key];
        const at = arr.indexOf(old);
        if (at >= 0) arr.splice(at, 1);
      }
    }
  },

  updateFlow(player, dt) {
    const px = clamp(Math.floor(player.x / CELL), 0, MAP_W - 1);
    const py = clamp(Math.floor(player.y / CELL), 0, MAP_H - 1);
    const playerCell = py * MAP_W + px;
    this.flowTimer -= dt;
    if (this.flow && this.flowTimer > 0 && this.flowPlayerCell === playerCell) return;
    const size = MAP_W * MAP_H;
    if (!this.flow) this.flow = new Int16Array(size);
    this.flow.fill(-1);
    if (this.grid[py][px] > 0) return;
    const queue = [playerCell];
    this.flow[playerCell] = 0;
    for (let head = 0; head < queue.length; head++) {
      const idx = queue[head];
      const x = idx % MAP_W, y = Math.floor(idx / MAP_W);
      const nextDistance = this.flow[idx] + 1;
      const neighbors = [x > 0 ? idx - 1 : -1, x < MAP_W - 1 ? idx + 1 : -1,
        y > 0 ? idx - MAP_W : -1, y < MAP_H - 1 ? idx + MAP_W : -1];
      for (const ni of neighbors) {
        if (ni < 0 || this.flow[ni] >= 0) continue;
        const nx = ni % MAP_W, ny = Math.floor(ni / MAP_W);
        if (this.grid[ny][nx] > 0) continue;
        this.flow[ni] = nextDistance;
        queue.push(ni);
      }
    }
    this.flowPlayerCell = playerCell;
    this.flowTimer = 0.35;
  },

  flowDirection(x, y) {
    if (!this.flow) return null;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return null;
    const idx = cy * MAP_W + cx;
    let best = this.flow[idx];
    if (best < 0) return null;
    let bestIdx = -1;
    const neighbors = [cx > 0 ? idx - 1 : -1, cx < MAP_W - 1 ? idx + 1 : -1,
      cy > 0 ? idx - MAP_W : -1, cy < MAP_H - 1 ? idx + MAP_W : -1];
    for (const ni of neighbors) {
      if (ni < 0) continue;
      const value = this.flow[ni];
      if (value >= 0 && value < best) { best = value; bestIdx = ni; }
    }
    if (bestIdx < 0) return null;
    const tx = (bestIdx % MAP_W + 0.5) * CELL;
    const ty = (Math.floor(bestIdx / MAP_W) + 0.5) * CELL;
    return angleTo(x, y, tx, ty);
  },
};

/* ==================== PROCEDURAL SPRITES ==================== */
const Sprites = {
  cache: {},

  _canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  },

  orb(color, size) {
    const key = 'orb_' + color + '_' + size;
    if (this.cache[key]) return this.cache[key];
    const c = this._canvas(size, size);
    const g = c.getContext('2d');
    const r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.25, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    this.cache[key] = c;
    return c;
  },

  _creature(type, frame) {
    const key = 'creature_' + type + '_' + frame;
    if (this.cache[key]) return this.cache[key];
    const def = ENEMY_TYPES[type];
    const boss = !!def.isBoss;
    const W = boss ? 256 : 128, H = boss ? 512 : 256;
    const c = this._canvas(W, H);
    const g = c.getContext('2d');
    const u = H / 256;
    const cx = W / 2;
    const floor = H * 0.96;
    const step = frame === 1 ? 1 : frame === 2 ? -1 : 0;
    const skin = type === 'shooter' ? '#7f8b70' : type === 'bomber' ? '#9a7658' : '#9b9388';
    const cloth = type === 'tank' ? '#34383a' : type === 'boss' ? '#17191c' : '#292b2c';
    const blood = '#4a1015';

    g.lineCap = 'round';
    g.lineJoin = 'round';

    // Legs, planted at the bottom of the texture for correct floor anchoring.
    g.strokeStyle = cloth;
    g.lineWidth = (type === 'tank' || boss ? 22 : 15) * u;
    g.beginPath();
    g.moveTo(cx - W * 0.09, H * 0.58);
    g.lineTo(cx - W * 0.12 + step * W * 0.05, H * 0.78);
    g.lineTo(cx - W * 0.15 + step * W * 0.07, floor);
    g.moveTo(cx + W * 0.09, H * 0.58);
    g.lineTo(cx + W * 0.12 - step * W * 0.05, H * 0.78);
    g.lineTo(cx + W * 0.15 - step * W * 0.07, floor);
    g.stroke();

    // Arms, too long and slightly asymmetric.
    g.strokeStyle = skin;
    g.lineWidth = (type === 'runner' ? 10 : type === 'tank' || boss ? 20 : 13) * u;
    const armDrop = type === 'runner' ? 0.78 : boss ? 0.75 : 0.66;
    g.beginPath();
    g.moveTo(cx - W * 0.18, H * 0.32);
    g.lineTo(cx - W * 0.29, H * 0.48);
    g.lineTo(cx - W * (0.27 + step * 0.025), H * armDrop);
    g.moveTo(cx + W * 0.18, H * 0.32);
    g.lineTo(cx + W * 0.30, H * 0.47);
    g.lineTo(cx + W * (0.29 - step * 0.025), H * (armDrop - 0.03));
    g.stroke();

    // Torso and ragged clothing.
    const torso = g.createLinearGradient(cx - W * 0.25, 0, cx + W * 0.25, 0);
    torso.addColorStop(0, '#17191a');
    torso.addColorStop(0.45, cloth);
    torso.addColorStop(1, '#101214');
    g.fillStyle = torso;
    g.strokeStyle = '#0b0d0e';
    g.lineWidth = 2 * u;
    g.beginPath();
    const shoulder = type === 'tank' || boss ? 0.34 : type === 'bomber' ? 0.30 : 0.22;
    g.moveTo(cx - W * shoulder, H * 0.29);
    g.quadraticCurveTo(cx, H * 0.23, cx + W * shoulder, H * 0.29);
    g.lineTo(cx + W * 0.17, H * 0.62);
    g.lineTo(cx + W * 0.07, H * 0.59);
    g.lineTo(cx, H * 0.64);
    g.lineTo(cx - W * 0.08, H * 0.59);
    g.lineTo(cx - W * 0.17, H * 0.62);
    g.closePath();
    g.fill(); g.stroke();

    if (type === 'bomber') {
      const swell = g.createRadialGradient(cx - W * 0.06, H * 0.43, 2, cx, H * 0.44, W * 0.31);
      swell.addColorStop(0, '#b18a64');
      swell.addColorStop(0.55, skin);
      swell.addColorStop(1, '#3d2d25');
      g.fillStyle = swell;
      g.beginPath(); g.ellipse(cx, H * 0.44, W * 0.29, H * 0.20, 0, 0, TAU); g.fill();
      g.fillStyle = '#5e1c18';
      for (let i = 0; i < 9; i++) {
        const px = cx + (hash01(i, 3) - 0.5) * W * 0.42;
        const py = H * (0.32 + hash01(i, 7) * 0.22);
        g.beginPath(); g.arc(px, py, (2 + hash01(i, 9) * 4) * u, 0, TAU); g.fill();
      }
    }

    if (type === 'tank' || boss) {
      g.fillStyle = '#3d4244';
      g.strokeStyle = '#14181a';
      g.lineWidth = 2 * u;
      g.beginPath();
      g.moveTo(cx - W * 0.31, H * 0.30); g.lineTo(cx + W * 0.31, H * 0.30);
      g.lineTo(cx + W * 0.25, H * 0.43); g.lineTo(cx - W * 0.25, H * 0.43);
      g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = '#687073';
      g.beginPath();
      for (let i = -2; i <= 2; i++) {
        g.moveTo(cx + i * W * 0.09, H * 0.31);
        g.lineTo(cx + i * W * 0.08, H * 0.41);
      }
      g.stroke();
    }

    // Head, sunken eyes, and a dark mouth.
    const headY = H * (type === 'runner' ? 0.30 : boss ? 0.15 : 0.18);
    const headRX = W * (type === 'tank' ? 0.11 : 0.13);
    const headRY = H * (boss ? 0.075 : 0.085);
    const headGrad = g.createRadialGradient(cx - headRX * 0.3, headY - headRY * 0.3, 1, cx, headY, headRX * 1.3);
    headGrad.addColorStop(0, '#c2b9aa');
    headGrad.addColorStop(0.55, skin);
    headGrad.addColorStop(1, '#3b3834');
    g.fillStyle = headGrad;
    g.beginPath(); g.ellipse(cx + step * W * 0.008, headY, headRX, headRY, step * 0.05, 0, TAU); g.fill();
    g.fillStyle = '#160f0f';
    g.beginPath(); g.ellipse(cx, headY + headRY * 0.42, headRX * 0.48, headRY * (type === 'shooter' ? 0.55 : 0.25), 0, 0, TAU); g.fill();
    const eyeColor = type === 'shooter' ? '#b7d89a' : type === 'boss' ? '#e2c9b0' : '#d8d2bd';
    g.fillStyle = eyeColor;
    g.shadowColor = eyeColor;
    g.shadowBlur = 4 * u;
    const eyeY = headY - headRY * 0.12;
    g.beginPath(); g.arc(cx - headRX * 0.38, eyeY, 1.8 * u, 0, TAU); g.fill();
    g.beginPath(); g.arc(cx + headRX * 0.38, eyeY, 1.8 * u, 0, TAU); g.fill();
    if (boss) {
      g.beginPath(); g.arc(cx - headRX * 0.18, eyeY - headRY * 0.35, 1.5 * u, 0, TAU); g.fill();
      g.beginPath(); g.arc(cx + headRX * 0.18, eyeY - headRY * 0.35, 1.5 * u, 0, TAU); g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = '#4b5153';
      g.lineWidth = 5 * u;
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(cx + i * W * 0.045, headY - headRY * 0.75);
        g.lineTo(cx + i * W * 0.055, headY - headRY * (1.25 + Math.abs(i) * 0.12));
        g.stroke();
      }
    }
    g.shadowBlur = 0;

    // Deterministic dried blood and grime.
    g.fillStyle = blood;
    for (let i = 0; i < 12; i++) {
      const px = cx + (hash01(i, 21) - 0.5) * W * 0.42;
      const py = H * (0.28 + hash01(i, 37) * 0.36);
      g.globalAlpha = 0.25 + hash01(i, 41) * 0.45;
      g.beginPath(); g.ellipse(px, py, (2 + hash01(i, 43) * 6) * u, (5 + hash01(i, 47) * 13) * u, 0.2, 0, TAU); g.fill();
    }
    g.globalAlpha = 1;
    this.cache[key] = c;
    return c;
  },

  enemy(type, flash, tint, frame) {
    frame = frame || 0;
    const key = 'enemy_' + type + '_' + frame + (flash ? '_flash' : '') + (tint ? '_' + tint : '');
    if (this.cache[key]) return this.cache[key];
    const base = this._creature(type, frame);
    if (!flash && !tint) return base;
    const c = this._canvas(base.width, base.height);
    const g = c.getContext('2d');
    g.drawImage(base, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = flash ? 'rgba(255,245,235,0.72)' : 'rgba(125,249,255,0.38)';
    g.fillRect(0, 0, c.width, c.height);
    this.cache[key] = c;
    return c;
  },

  portal() {
    const key = 'portal';
    if (this.cache[key]) return this.cache[key];
    const c = this._canvas(128, 256);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 128, 4, 64, 128, 110);
    grad.addColorStop(0, 'rgba(0,0,0,0.95)');
    grad.addColorStop(0.35, 'rgba(70,5,12,0.85)');
    grad.addColorStop(0.7, 'rgba(130,20,25,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 256);
    g.strokeStyle = 'rgba(170,45,45,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const x = 34 + hash01(i, 61) * 60;
      g.beginPath();
      g.moveTo(x, 30 + hash01(i, 63) * 40);
      g.lineTo(x + (hash01(i, 67) - 0.5) * 22, 128);
      g.lineTo(x + (hash01(i, 69) - 0.5) * 28, 226);
      g.stroke();
    }
    this.cache[key] = c;
    return c;
  },

  pickup(type) {
    const key = 'pickup_' + type;
    if (this.cache[key]) return this.cache[key];
    const c = this._canvas(64, 64);
    const g = c.getContext('2d');
    g.translate(32, 32);
    if (type === 'health') {
      g.fillStyle = '#b7b2a4';
      g.strokeStyle = '#3b3b38';
      g.lineWidth = 2;
      g.fillRect(-20, -15, 40, 30); g.strokeRect(-20, -15, 40, 30);
      g.fillStyle = '#5c1718';
      g.fillRect(-4, -10, 8, 20); g.fillRect(-10, -4, 20, 8);
      g.strokeStyle = '#77736a';
      g.beginPath(); g.moveTo(-8, -15); g.lineTo(-8, -20); g.lineTo(8, -20); g.lineTo(8, -15); g.stroke();
    } else {
      g.fillStyle = '#8f8264';
      g.strokeStyle = '#2d2a24';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -20); g.lineTo(15, 0); g.lineTo(0, 20); g.lineTo(-15, 0); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = '#2d2a24';
      g.font = 'bold 16px monospace'; g.textAlign = 'center'; g.fillText('$', 0, 6);
    }
    this.cache[key] = c;
    return c;
  },

  blackHole() {
    const key = 'blackhole';
    if (this.cache[key]) return this.cache[key];
    const c = this._canvas(128, 128);
    const g = c.getContext('2d');
    const r = 64;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.35, 'rgba(0,0,0,1)');
    grad.addColorStop(0.55, 'rgba(76,20,92,0.9)');
    grad.addColorStop(0.75, 'rgba(76,20,92,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    this.cache[key] = c;
    return c;
  },

  prewarm() {
    for (const type of Object.keys(ENEMY_TYPES)) {
      for (let frame = 0; frame < 3; frame++) this.enemy(type, false, null, frame);
    }
    this.portal();
    this.pickup('health');
    this.pickup('score');
    this.blackHole();
    this.bloodOverlay();
  },

  bloodOverlay() {
    const key = 'bloodOverlay';
    if (this.cache[key]) return this.cache[key];
    const c = this._canvas(512, 512);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(256, 256, 150, 256, 256, 360);
    grad.addColorStop(0, 'rgba(80,0,0,0)');
    grad.addColorStop(0.75, 'rgba(90,0,0,0.18)');
    grad.addColorStop(1, 'rgba(110,0,0,0.72)');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
    g.fillStyle = 'rgba(95,0,0,0.55)';
    for (let i = 0; i < 22; i++) {
      const x = hash01(i, 71) * 512, y = hash01(i, 73) * 512;
      const r = 2 + hash01(i, 79) * 9;
      g.beginPath(); g.ellipse(x, y, r * 0.55, r * 1.8, hash01(i, 83) * TAU, 0, TAU); g.fill();
    }
    this.cache[key] = c;
    return c;
  },
};

/* ==================== RENDERER ==================== */
const Renderer = {
  canvas: null, rctx: null,
  RW: 512, RH: 288,
  img: null, buf: null,
  zBuffer: new Float32Array(512),
  horizon: 144,

  init() {
    this.canvas = document.createElement('canvas');
    this.rctx = this.canvas.getContext('2d');
    this.supportsFilter = typeof this.rctx.filter === 'string';
    this.resize(window.innerWidth / Math.max(1, window.innerHeight));
  },

  resize(aspect) {
    let h = 288, w = Math.round(h * aspect);
    if (w > 720) { w = 720; h = Math.round(w / aspect); }
    if (w < 320) { w = 320; h = Math.round(w / aspect); }
    this.RW = w;
    this.RH = h;
    this.canvas.width = this.RW;
    this.canvas.height = this.RH;
    this.img = this.rctx.createImageData(this.RW, this.RH);
    this.buf = this.img.data;
    this.zBuffer = new Float32Array(this.RW);
  },

  cam(game) {
    const p = game.player;
    const dirX = Math.cos(p.angle), dirY = Math.sin(p.angle);
    return {
      x: p.x, y: p.y, dirX, dirY,
      planeX: -dirY * PLANE_LEN, planeY: dirX * PLANE_LEN,
      horizon: this.RH / 2 + p.pitch + (p.viewBob || 0),
      flicker: game.flashlight === undefined ? 1 : game.flashlight,
    };
  },

  project(cam, x, y, z) {
    const relX = x - cam.x, relY = y - cam.y;
    const invDet = 1 / (cam.planeX * cam.dirY - cam.dirX * cam.planeY);
    const tx = invDet * (cam.dirY * relX - cam.dirX * relY);
    const ty = invDet * (-cam.planeY * relX + cam.planeX * cam.dirY);
    if (ty <= 1) return { behind: true, depth: ty };
    const scale = this.RH / ty;
    return {
      behind: false,
      sx: (this.RW / 2) * (1 + tx / ty),
      sy: cam.horizon + (CAM_H - z) * scale,
      depth: ty, scale,
    };
  },

  lightAt(depth, cameraX, cam) {
    const distanceLight = clamp(1 - depth / FLASHLIGHT_RANGE, 0, 1);
    const cone = clamp(1 - Math.abs(cameraX) * 0.72, 0.12, 1);
    const flashlight = distanceLight * (0.30 + 0.70 * cone);
    const fog = 0.22 + 0.78 * clamp(1 - depth / FOG_DIST, 0, 1);
    return clamp((0.12 + 0.88 * flashlight) * cam.flicker * fog, 0, 1);
  },

  spriteAlpha(s, pr) {
    if (pr.behind) return 0;
    const h = Math.max(8, s.h || 40);
    const near = Math.max(NEAR_CLIP, h * 0.35);
    const fade = Math.max(24, h * 0.5);
    const nearFade = clamp((pr.depth - near) / fade, 0, 1);
    const farFade = clamp((FOG_DIST - pr.depth) / 160, 0, 1);
    const ownAlpha = s.alpha === undefined ? 1 : clamp(s.alpha, 0, 1);
    return nearFade * farFade * ownAlpha;
  },

  // Soft wall/distance visibility for tracers, particles, bars, and text.
  visibility(pr) {
    if (!pr || pr.behind || pr.sx < 0 || pr.sx >= this.RW) return 0;
    const wall = this.zBuffer[clamp(Math.floor(pr.sx), 0, this.RW - 1)];
    const wallFade = clamp((wall - pr.depth) / 24, 0, 1);
    const farFade = clamp((FOG_DIST - pr.depth) / 160, 0, 1);
    return wallFade * farFade;
  },

  render(game) {
    const cam = this.cam(game);
    this.horizon = cam.horizon;
    this._castPlane(cam, true);
    this._castPlane(cam, false);
    const horizonRow = clamp(Math.floor(cam.horizon), 0, this.RH - 1);
    let horizonIndex = horizonRow * this.RW * 4;
    for (let x = 0; x < this.RW; x++) {
      this.buf[horizonIndex] = 3; this.buf[horizonIndex + 1] = 3;
      this.buf[horizonIndex + 2] = 4; this.buf[horizonIndex + 3] = 255;
      horizonIndex += 4;
    }
    this._walls(cam);
    this.rctx.putImageData(this.img, 0, 0);
    this._sprites(game, cam);
    const ctx = game.ctx;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.canvas, 0, 0, this.RW, this.RH, 0, 0, game.W, game.H);
  },

  _castPlane(cam, ceiling) {
    const { buf, RW, RH } = this;
    const horizon = cam.horizon;
    const rayDirX0 = cam.dirX - cam.planeX, rayDirY0 = cam.dirY - cam.planeY;
    const rayDirX1 = cam.dirX + cam.planeX, rayDirY1 = cam.dirY + cam.planeY;
    const planeH = ceiling ? WALL_H - CAM_H : CAM_H;
    const yStart = ceiling ? 0 : clamp(Math.floor(horizon) + 1, 0, RH);
    const yEnd = ceiling ? clamp(Math.ceil(horizon) - 1, -1, RH - 1) : RH - 1;
    for (let y = yStart; y <= yEnd; y++) {
      const p = ceiling ? horizon - y : y - horizon;
      if (p <= 0) continue;
      const rowDist = (planeH * RH) / p;
      const detail = clamp(1 - rowDist / 900, 0, 1);
      const distanceLight = clamp(1 - rowDist / FLASHLIGHT_RANGE, 0, 1);
      const fog = (0.22 + 0.78 * clamp(1 - rowDist / FOG_DIST, 0, 1)) * cam.flicker;
      const lightA = (0.12 + 0.88 * distanceLight * 0.30) * fog;
      const lightB = 0.88 * distanceLight * 0.70 * fog;
      const stepX = rowDist * (rayDirX1 - rayDirX0) / RW;
      const stepY = rowDist * (rayDirY1 - rayDirY0) / RW;
      let wx = cam.x + rowDist * rayDirX0;
      let wy = cam.y + rowDist * rayDirY0;
      let i = y * RW * 4;
      for (let x = 0; x < RW; x++) {
        const cameraX = 2 * x / RW - 1;
        const cellX = Math.floor(wx / CELL), cellY = Math.floor(wy / CELL);
        const fx = wx / CELL - cellX, fy = wy / CELL - cellY;
        const texX = Math.floor(wx / 4), texY = Math.floor(wy / 4);
        const noise = NOISE[(texX & 255) + ((texY & 255) << 8)];
        let r, g, b;
        if (ceiling) {
          const base = 34 + noise * 18 * detail;
          r = base * 0.88; g = base * 0.92; b = base;
          if (fy < 0.045 || fx < 0.025) { r *= 0.42; g *= 0.46; b *= 0.5; }
        } else {
          const base = 60 + noise * 28 * detail;
          r = base; g = base * 0.96; b = base * 0.88;
          const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
          if (edge < 0.022) { r *= 0.38; g *= 0.38; b *= 0.4; }
          const stains = Map.decals[cellX + ',' + cellY];
          if (stains) {
            for (let d = 0; d < stains.length; d++) {
              const decal = stains[d];
              const dx = wx - decal.x, dy = wy - decal.y;
              const dd = Math.sqrt(dx * dx + dy * dy);
              if (dd < decal.r) {
                const amount = clamp(1 - dd / decal.r, 0, 1) * 0.82;
                r = lerp(r, 65 + noise * 20, amount);
                g = lerp(g, 8 + noise * 5, amount);
                b = lerp(b, 10 + noise * 6, amount);
              }
            }
          }
        }
        const cone = clamp(1 - Math.abs(cameraX) * 0.72, 0.12, 1);
        const light = lightA + lightB * cone;
        buf[i] = r * light; buf[i + 1] = g * light; buf[i + 2] = b * light; buf[i + 3] = 255;
        i += 4;
        wx += stepX; wy += stepY;
      }
    }
  },

  _walls(cam) {
    const { buf, RW, RH, zBuffer } = this;
    const horizon = cam.horizon;
    for (let x = 0; x < RW; x++) {
      const cameraX = 2 * x / RW - 1;
      const rayDirX = cam.dirX + cam.planeX * cameraX;
      const rayDirY = cam.dirY + cam.planeY * cameraX;
      let mapX = Math.floor(cam.x / CELL), mapY = Math.floor(cam.y / CELL);
      const deltaX = Math.abs(1 / (rayDirX || 1e-9));
      const deltaY = Math.abs(1 / (rayDirY || 1e-9));
      let stepX, stepY, sideDistX, sideDistY;
      if (rayDirX < 0) { stepX = -1; sideDistX = (cam.x / CELL - mapX) * deltaX; }
      else { stepX = 1; sideDistX = (mapX + 1 - cam.x / CELL) * deltaX; }
      if (rayDirY < 0) { stepY = -1; sideDistY = (cam.y / CELL - mapY) * deltaY; }
      else { stepY = 1; sideDistY = (mapY + 1 - cam.y / CELL) * deltaY; }
      let side = 0, type = 1, hit = false;
      for (let i = 0; i < 128 && !hit; i++) {
        if (sideDistX < sideDistY) { sideDistX += deltaX; mapX += stepX; side = 0; }
        else { sideDistY += deltaY; mapY += stepY; side = 1; }
        type = Map.cellAt(mapX, mapY);
        if (type > 0) hit = true;
      }
      const perpCells = side === 0 ? sideDistX - deltaX : sideDistY - deltaY;
      const perpPx = Math.max(0.0001, perpCells * CELL);
      zBuffer[x] = perpPx;
      const scale = RH / perpPx;
      const lineHeight = WALL_H * scale;
      const drawStart = horizon + (CAM_H - WALL_H) * scale;
      const drawEnd = horizon + CAM_H * scale;
      let wallX = side === 0 ? cam.y / CELL + perpCells * rayDirY : cam.x / CELL + perpCells * rayDirX;
      wallX -= Math.floor(wallX);
      const light = this.lightAt(perpPx, cameraX, cam);
      const sideShade = side === 1 ? 0.70 : 1;
      const seed = hash01(mapX, mapY);
      const detail = clamp(1 - perpPx / 1000, 0, 1);
      const y0 = Math.max(0, Math.floor(drawStart)), y1 = Math.min(RH - 1, Math.ceil(drawEnd));
      for (let y = y0; y <= y1; y++) {
        const rel = clamp((y - drawStart) / Math.max(1, lineHeight), 0, 1);
        const tx = Math.floor(wallX * CELL), ty = Math.floor(rel * WALL_H);
        const noise = NOISE[(tx + mapX * 19 & 255) + ((ty + mapY * 23 & 255) << 8)];
        let base = (type === 2 ? 74 : 88) + noise * 32 * detail;
        let r = base * (type === 2 ? 1.02 : 0.94);
        let g = base * (type === 2 ? 0.83 : 0.97);
        let b = base * (type === 2 ? 0.72 : 0.93);
        if ((wallX * 2) % 1 < 0.025 || Math.abs(rel - 0.52) < 0.008) { r *= 0.45; g *= 0.45; b *= 0.48; }
        if (rel > 0.72) { const grime = (rel - 0.72) * 1.8; r *= 1 - grime * 0.55; g *= 1 - grime * 0.6; b *= 1 - grime * 0.55; }
        if (seed > 0.76 && wallX > 0.18 && wallX < 0.32 && rel > 0.15) {
          const drip = (1 - rel) * 0.55;
          r = lerp(r, 54, drip); g = lerp(g, 15, drip); b = lerp(b, 16, drip);
        }
        r *= sideShade * light; g *= sideShade * light; b *= sideShade * light;
        const i = (y * RW + x) * 4;
        buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
      }
    }
  },

  _sprites(game, cam) {
    const list = game.collectSprites();
    const projected = [];
    for (const s of list) {
      const pr = this.project(cam, s.x, s.y, s.z || 0);
      if (pr.behind || pr.depth > FOG_DIST) continue;
      pr.src = s;
      pr.alpha = this.spriteAlpha(s, pr);
      if (pr.alpha <= 0.005) continue;
      projected.push(pr);
    }
    projected.sort((a, b) => b.depth - a.depth);
    const { RW, RH, zBuffer, rctx } = this;
    for (const pr of projected) {
      const s = pr.src;
      const sprite = s.img;
      const screenH = s.h * pr.scale;
      if (screenH < 0.5 || screenH > RH * 8) continue;
      const screenW = screenH * (sprite.width / sprite.height);
      const left = pr.sx - screenW / 2;
      const right = pr.sx + screenW / 2;
      if (right < 0 || left >= RW) continue;
      const anchor = s.centered ? 0.5 : (s.anchor === undefined ? 0.96 : s.anchor);
      const topY = s.centered ? pr.sy - screenH / 2 : pr.sy - screenH * anchor;
      const cameraX = 2 * pr.sx / RW - 1;
      const light = clamp(this.lightAt(pr.depth, cameraX, cam) * (s.additive ? 1.5 : 1.35), 0.03, 1);
      rctx.save();
      if (s.additive) rctx.globalCompositeOperation = 'lighter';
      rctx.globalAlpha = this.supportsFilter ? pr.alpha : pr.alpha * light;
      if (this.supportsFilter) rctx.filter = `brightness(${light.toFixed(2)})`;
      const x0 = Math.max(0, Math.floor(left)), x1 = Math.min(RW - 1, Math.ceil(right));
      for (let stripe = x0; stripe <= x1; stripe++) {
        if (pr.depth >= zBuffer[stripe]) continue;
        const texX = Math.floor(((stripe + 0.5 - left) / screenW) * sprite.width);
        if (texX < 0 || texX >= sprite.width) continue;
        rctx.drawImage(sprite, texX, 0, 1, sprite.height, stripe, topY, 1, screenH);
      }
      rctx.restore();
    }
  },
};
