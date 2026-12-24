'use strict';
/* ==================================================================
   NEON ROGUE — FPS engine: grid map, raycasting renderer, sprites
   World space is measured in "world px"; one map cell = CELL px.
   All gameplay logic lives in 2D world space; the renderer projects
   it to a pseudo-3D first-person view (raycast walls + floor casting
   + depth-sorted billboard sprites with a z-buffer).
   ================================================================== */

const CELL = 80;                 // world px per map cell
const MAP_W = 32, MAP_H = 32;    // map dimensions in cells
const WORLD_W = MAP_W * CELL, WORLD_H = MAP_H * CELL;
const CAM_H = 40;                // camera height (world px, half a cell)
const WALL_H = 80;               // wall height (world px, one cell)
const FOG_DIST = 1500;           // distance fog falloff (world px)
const PLANE_LEN = 0.8;           // camera plane length -> ~77 deg horizontal FOV

/* ==================== MAP ==================== */
const Map = {
  grid: [],

  generate() {
    this.grid = [];
    for (let y = 0; y < MAP_H; y++) {
      const row = [];
      for (let x = 0; x < MAP_W; x++) {
        row.push((x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1) ? 1 : 0);
      }
      this.grid.push(row);
    }
    // scattered pillars / blocks, keeping the center spawn area clear
    const cx = MAP_W / 2, cy = MAP_H / 2;
    for (let i = 0; i < 42; i++) {
      const w = randInt(1, 3), h = randInt(1, 3);
      const x = randInt(2, MAP_W - 3 - w), y = randInt(2, MAP_H - 3 - h);
      if (Math.abs(x + w / 2 - cx) < 5 && Math.abs(y + h / 2 - cy) < 5) continue;
      const type = chance(0.18) ? 2 : 1;
      for (let yy = y; yy < y + h; yy++)
        for (let xx = x; xx < x + w; xx++) this.grid[yy][xx] = type;
    }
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

  // axis-separated movement so entities slide along walls
  moveEntity(e, dx, dy) {
    const r = Math.max(6, e.r * 0.5);
    if (dx !== 0 && !this.collides(e.x + dx, e.y, r)) e.x += dx;
    if (dy !== 0 && !this.collides(e.x, e.y + dy, r)) e.y += dy;
    e.x = clamp(e.x, CELL, WORLD_W - CELL);
    e.y = clamp(e.y, CELL, WORLD_H - CELL);
  },

  hasLOS(x1, y1, x2, y2) {
    const d = dist(x1, y1, x2, y2);
    const steps = Math.ceil(d / (CELL * 0.2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.isWall(lerp(x1, x2, t), lerp(y1, y2, t))) return false;
    }
    return true;
  },

  randomEmptySpot(minDistFrom, minDist) {
    for (let tries = 0; tries < 80; tries++) {
      const x = rand(CELL * 1.5, WORLD_W - CELL * 1.5);
      const y = rand(CELL * 1.5, WORLD_H - CELL * 1.5);
      if (this.collides(x, y, 24)) continue;
      if (minDistFrom && dist(x, y, minDistFrom.x, minDistFrom.y) < minDist) continue;
      return { x, y };
    }
    return { x: WORLD_W / 2, y: CELL * 2 };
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

  enemy(type, flash, tint) {
    const key = 'enemy_' + type + (flash ? '_flash' : '') + (tint ? '_' + tint : '');
    if (this.cache[key]) return this.cache[key];
    const def = ENEMY_TYPES[type];
    const S = def.isBoss ? 256 : 128;
    const c = this._canvas(S, S);
    const g = c.getContext('2d');
    const r = S * 0.36;
    const col = flash ? '#ffffff' : (tint || def.color);
    g.translate(S / 2, S / 2);
    g.shadowColor = col;
    g.shadowBlur = S * 0.12;
    g.fillStyle = col;
    g.strokeStyle = flash ? '#ffffff' : 'rgba(255,255,255,0.9)';
    g.lineWidth = S * 0.012;
    g.beginPath();
    switch (def.shape) {
      case 'square':
        g.rotate(Math.PI / 4);
        g.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
        break;
      case 'triangle':
        g.moveTo(r, r * 0.6); g.lineTo(-r * 0.8, -r * 0.7); g.lineTo(r * 0.8, -r * 0.7);
        g.closePath();
        break;
      case 'hex':
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          const x = Math.cos(a) * r, y = Math.sin(a) * r;
          i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.closePath();
        break;
      case 'diamond':
        g.moveTo(0, -r); g.lineTo(r * 0.75, 0); g.lineTo(0, r); g.lineTo(-r * 0.75, 0);
        g.closePath();
        break;
      case 'boss':
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          const rr = i % 2 === 0 ? r : r * 0.72;
          const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
          i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.closePath();
        break;
      default:
        g.arc(0, 0, r, 0, TAU);
    }
    g.fill();
    g.stroke();
    // core
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.beginPath(); g.arc(0, 0, r * 0.45, 0, TAU); g.fill();
    g.fillStyle = flash ? '#fff' : col;
    g.beginPath(); g.arc(0, 0, r * 0.22, 0, TAU); g.fill();
    // eyes (front-facing hint)
    if (!flash) {
      g.fillStyle = '#fff';
      g.shadowColor = col; g.shadowBlur = S * 0.08;
      const ey = def.shape === 'triangle' ? -r * 0.1 : 0;
      g.beginPath(); g.arc(-r * 0.18, ey, S * 0.018, 0, TAU); g.fill();
      g.beginPath(); g.arc(r * 0.18, ey, S * 0.018, 0, TAU); g.fill();
    }
    this.cache[key] = c;
    return c;
  },

  pickup(type) {
    const key = 'pickup_' + type;
    if (this.cache[key]) return this.cache[key];
    const S = 64;
    const c = this._canvas(S, S);
    const g = c.getContext('2d');
    const col = type === 'health' ? '#39ff88' : '#ffd700';
    g.translate(S / 2, S / 2);
    g.shadowColor = col; g.shadowBlur = 18;
    g.fillStyle = col;
    if (type === 'health') {
      g.fillRect(-4, -18, 8, 36);
      g.fillRect(-18, -4, 36, 8);
    } else {
      g.beginPath();
      g.moveTo(0, -20); g.lineTo(14, 0); g.lineTo(0, 20); g.lineTo(-14, 0);
      g.closePath(); g.fill();
    }
    this.cache[key] = c;
    return c;
  },

  blackHole() {
    const key = 'blackhole';
    if (this.cache[key]) return this.cache[key];
    const S = 128;
    const c = this._canvas(S, S);
    const g = c.getContext('2d');
    const r = S / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.35, 'rgba(0,0,0,1)');
    grad.addColorStop(0.55, 'rgba(176,38,255,0.9)');
    grad.addColorStop(0.75, 'rgba(176,38,255,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    this.cache[key] = c;
    return c;
  },
};

/* ==================== RENDERER ==================== */
const Renderer = {
  canvas: null, rctx: null,
  RW: 480, RH: 270,
  img: null, buf: null,
  zBuffer: new Float32Array(480),
  horizon: 135,

  init() {
    this.canvas = document.createElement('canvas');
    this.rctx = this.canvas.getContext('2d');
    this.resize(window.innerWidth / Math.max(1, window.innerHeight));
  },

  resize(aspect) {
    this.RH = 270;
    this.RW = clamp(Math.round(this.RH * aspect), 320, 640);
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
      x: p.x, y: p.y,
      dirX, dirY,
      planeX: -dirY * PLANE_LEN, planeY: dirX * PLANE_LEN,
      horizon: this.RH / 2 + p.pitch,
    };
  },

  // project a world point (x, y, z=height) to low-res screen coords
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
      depth: ty,
      scale,
    };
  },

  render(game) {
    const cam = this.cam(game);
    this.horizon = cam.horizon;
    this._ceiling(cam);
    this._floor(cam);
    this._walls(game, cam);
    this.rctx.putImageData(this.img, 0, 0);
    this._sprites(game, cam);

    // upscale to main canvas
    const ctx = game.ctx;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, this.RW, this.RH, 0, 0, game.W, game.H);
  },

  _ceiling(cam) {
    const { buf, RW, RH } = this;
    const horizon = clamp(Math.floor(cam.horizon), 0, RH);
    for (let y = 0; y < horizon; y++) {
      const t = horizon > 0 ? y / horizon : 0;
      const r = lerp(14, 3, t), g = lerp(10, 3, t), b = lerp(30, 10, t);
      let i = y * RW * 4;
      for (let x = 0; x < RW; x++) {
        buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
        i += 4;
      }
    }
  },

  _floor(cam) {
    const { buf, RW, RH } = this;
    const horizon = cam.horizon;
    const rayDirX0 = cam.dirX - cam.planeX, rayDirY0 = cam.dirY - cam.planeY;
    const rayDirX1 = cam.dirX + cam.planeX, rayDirY1 = cam.dirY + cam.planeY;
    const yStart = clamp(Math.floor(horizon) + 1, 0, RH);
    for (let y = yStart; y < RH; y++) {
      const p = y - horizon;
      if (p <= 0) continue;
      const rowDist = (CAM_H * RH) / p;
      const stepX = (rowDist * (rayDirX1 - rayDirX0)) / RW;
      const stepY = (rowDist * (rayDirY1 - rayDirY0)) / RW;
      let wx = cam.x + rowDist * rayDirX0;
      let wy = cam.y + rowDist * rayDirY0;
      let fog = clamp(1 - rowDist / FOG_DIST, 0, 1);
      fog *= fog;
      let i = (y * RW) * 4;
      for (let x = 0; x < RW; x++) {
        const cellX = Math.floor(wx / CELL), cellY = Math.floor(wy / CELL);
        const fx = wx / CELL - cellX, fy = wy / CELL - cellY;
        const checker = ((cellX + cellY) & 1) ? 20 : 11;
        let r = checker * 0.45, g = checker * 0.62, b = checker * 1.15;
        const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
        if (edge < 0.035) { g += 95; b += 120; } // neon grid lines
        buf[i] = r * fog; buf[i + 1] = g * fog; buf[i + 2] = b * fog; buf[i + 3] = 255;
        i += 4;
        wx += stepX; wy += stepY;
      }
    }
  },

  _walls(game, cam) {
    const { buf, RW, RH, zBuffer } = this;
    const horizon = cam.horizon;
    for (let x = 0; x < RW; x++) {
      const cameraX = (2 * x) / RW - 1;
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

      const lineHeight = RH / Math.max(0.0001, perpCells);
      const drawStart = Math.floor(horizon - lineHeight / 2);
      const drawEnd = Math.floor(horizon + lineHeight / 2);

      let wallX = side === 0
        ? cam.y / CELL + perpCells * rayDirY
        : cam.x / CELL + perpCells * rayDirX;
      wallX -= Math.floor(wallX);

      let fog = clamp(1 - perpPx / FOG_DIST, 0, 1);
      fog *= fog;
      const sideShade = side === 1 ? 0.62 : 1;
      let br = type === 2 ? 66 : 36, bg = type === 2 ? 26 : 40, bb = type === 2 ? 92 : 74;
      const panel = Math.floor(wallX * 4) % 2 === 0 ? 1 : 0.82;
      const seam = (wallX * 4) % 1 < 0.07;
      br *= panel * sideShade; bg *= panel * sideShade; bb *= panel * sideShade;
      if (seam) { bg += 40; bb += 55; }

      const y0 = Math.max(0, drawStart), y1 = Math.min(RH - 1, drawEnd);
      for (let y = y0; y <= y1; y++) {
        const rel = (y - drawStart) / Math.max(1, lineHeight);
        const vShade = 0.72 + 0.28 * (1 - rel);
        let r = br * vShade * fog, g = bg * vShade * fog, b = bb * vShade * fog;
        if (rel < 0.035 || rel > 0.965) { g += 150 * fog; b += 170 * fog; } // neon trim
        const i = (y * RW + x) * 4;
        buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
      }
    }
  },

  _sprites(game, cam) {
    const list = game.collectSprites();
    // project + sort far -> near
    const projected = [];
    for (const s of list) {
      const pr = this.project(cam, s.x, s.y, s.z || 0);
      if (pr.behind) continue;
      pr.src = s;
      projected.push(pr);
    }
    projected.sort((a, b) => b.depth - a.depth);

    const { RW, RH, zBuffer, rctx } = this;
    for (const pr of projected) {
      const s = pr.src;
      const worldH = s.h;
      const screenH = worldH * pr.scale;
      if (screenH < 1) continue;
      const sprite = s.img;
      const screenW = screenH * (sprite.width / sprite.height);
      const cx = pr.sx;
      const bottomY = s.centered ? pr.sy + screenH / 2 : pr.sy;
      const topY = s.centered ? pr.sy - screenH / 2 : pr.sy - screenH;
      const startX = Math.floor(cx - screenW / 2);
      const endX = Math.ceil(cx + screenW / 2);
      if (endX < 0 || startX >= RW) continue;

      rctx.save();
      if (s.additive) rctx.globalCompositeOperation = 'lighter';
      if (s.alpha !== undefined) rctx.globalAlpha = clamp(s.alpha, 0, 1);
      const x0 = Math.max(0, startX), x1 = Math.min(RW - 1, endX);
      for (let stripe = x0; stripe <= x1; stripe++) {
        if (pr.depth >= zBuffer[stripe]) continue;
        const texX = Math.floor(((stripe - startX) / screenW) * sprite.width);
        if (texX < 0 || texX >= sprite.width) continue;
        rctx.drawImage(sprite, texX, 0, 1, sprite.height,
          stripe, topY, 1, screenH);
      }
      rctx.restore();
    }
  },
};
