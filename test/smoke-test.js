/* FPS smoke test: stub browser APIs, load game scripts, verify engine math + full frames. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let failures = 0;
function assert(cond, msg) {
  if (cond) console.log('  ✓ ' + msg);
  else { failures++; console.error('  ✗ FAIL: ' + msg); }
}

// ---- DOM / canvas stubs ----
function makeCtx2d(canvasRef) {
  const base = {
    canvas: canvasRef,
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    measureText: () => ({ width: 10 }),
  };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop, value) { target[prop] = value; return true; }
  });
}

function makeCanvas() {
  const c = {
    width: 300, height: 150,
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    requestPointerLock() {
      documentStub.pointerLockElement = this;
      documentStub._fire('pointerlockchange');
    },
  };
  c.getContext = () => (c._ctx = c._ctx || makeCtx2d(c));
  return c;
}

function makeElement(id) {
  return {
    id, children: [], style: {}, _html: '', _text: '',
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); }, remove(c) { this._set.delete(c); },
      toggle(c, f) { if (f === undefined) { this._set.has(c) ? this._set.delete(c) : this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    appendChild(c) { this.children.push(c); },
    set innerHTML(v) { this._html = v; if (v === '') this.children = []; },
    get innerHTML() { return this._html; },
    set textContent(v) { this._text = v; },
    get textContent() { return this._text; },
    click() { (this.listeners.click || []).forEach(f => f()); },
  };
}

const elements = {};
const documentStub = {
  pointerLockElement: null,
  listeners: {},
  getElementById(id) { if (!elements[id]) elements[id] = makeElement(id); return elements[id]; },
  createElement(tag) { return tag === 'canvas' ? makeCanvas() : makeElement(tag + Math.random()); },
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
  _fire(ev, obj) { (this.listeners[ev] || []).forEach(f => f(obj || {})); },
  exitPointerLock() { this.pointerLockElement = null; this._fire('pointerlockchange'); },
};

const canvasEl = makeCanvas();
canvasEl.width = 1280; canvasEl.height = 720;
elements['game'] = canvasEl;

// ---- AudioContext stub ----
class FakeParam { setValueAtTime() {} linearRampToValueAtTime() {} exponentialRampToValueAtTime() {} constructor() { this.value = 0; } }
class FakeNode {
  constructor() { this.gain = new FakeParam(); this.frequency = new FakeParam(); this.Q = new FakeParam(); }
  connect() {} start() {} stop() {}
}
class FakeAudioContext {
  constructor() { this.currentTime = 0; this.sampleRate = 44100; this.state = 'running'; this.destination = new FakeNode(); }
  createGain() { return new FakeNode(); }
  createOscillator() { return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createBufferSource() { return new FakeNode(); }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  resume() {}
}

let rafCallbacks = [];
let timers = [];
const windowStub = {
  innerWidth: 1280, innerHeight: 720,
  AudioContext: FakeAudioContext, webkitAudioContext: FakeAudioContext,
  listeners: {},
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
};

const sandbox = {
  console, document: documentStub, window: windowStub,
  requestAnimationFrame: (fn) => { rafCallbacks.push(fn); return 1; },
  setTimeout: (fn) => { timers.push(fn); return timers.length; },
  clearTimeout: () => {},
  Math, JSON, Object, Array, Set, Map: global.Map, Promise, Float32Array, Uint8ClampedArray,
};
vm.createContext(sandbox);

for (const f of ['js/audio.js', 'js/upgrades.js', 'js/engine.js', 'js/entities.js', 'js/game.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
}
console.log('✓ All scripts loaded');

const G = vm.runInContext('Game', sandbox);
const Input = vm.runInContext('Input', sandbox);
const MapMod = vm.runInContext('Map', sandbox);
const Renderer = vm.runInContext('Renderer', sandbox);
const Enemy = vm.runInContext('Enemy', sandbox);
const Bullet = vm.runInContext('Bullet', sandbox);
const UPGRADES = vm.runInContext('UPGRADES', sandbox);
const Player = vm.runInContext('Player', sandbox);
const CELL = vm.runInContext('CELL', sandbox);

function stepFrames(n, dtMs = 16) {
  for (let i = 0; i < n; i++) {
    const cbs = rafCallbacks; rafCallbacks = [];
    sandbox.__t = (sandbox.__t || 0) + dtMs;
    cbs.forEach(cb => cb(sandbox.__t));
  }
}
function flushTimers() {
  const t = timers; timers = [];
  t.forEach(fn => fn());
}

// ---- deterministic map for math tests ----
function blankMap() {
  const g = [];
  for (let y = 0; y < 32; y++) {
    const row = [];
    for (let x = 0; x < 32; x++) row.push((x === 0 || y === 0 || x === 31 || y === 31) ? 1 : 0);
    g.push(row);
  }
  MapMod.grid = g;
  MapMod.decals = Object.create(null);
  MapMod.decalOrder = [];
  MapMod.rebuildReachability();
}

console.log('\n--- Map & collision ---');
blankMap();
assert(MapMod.isWall(40, 40), 'border cell is wall');
assert(!MapMod.isWall(400, 400), 'interior cell is empty');
const e = { x: 200, y: 160, r: 18 };
MapMod.grid[2][1] = 1; // wall cell spanning x[80,160), y[160,240)
MapMod.moveEntity(e, -50, 0);
assert(e.x > 160 && e.x < 200 && !MapMod.collides(e.x, e.y, 9), 'substepped movement stops at wall without penetration');
const stoppedX = e.x;
MapMod.moveEntity(e, -50, 50);
assert(e.x === stoppedX && e.y > 160, 'diagonal move slides along wall (x blocked, y moves)');
MapMod.grid[2][1] = 0;

console.log('\n--- LOS ---');
assert(MapMod.hasLOS(160, 160, 600, 160), 'clear line has LOS');
MapMod.grid[2][5] = 1; // wall between
assert(!MapMod.hasLOS(160, 160, 600, 160), 'wall blocks LOS');
MapMod.grid[2][5] = 0;

console.log('\n--- Projection math ---');
blankMap();
const fakePlayer = { x: 400, y: 400, angle: 0, pitch: 0 };
G.player = fakePlayer;
const cam = Renderer.cam(G);
const ahead = Renderer.project(cam, 600, 400, 0);
assert(!ahead.behind && Math.abs(ahead.depth - 200) < 0.001, 'point 200px ahead has depth 200');
assert(Math.abs(ahead.sx - Renderer.RW / 2) < 0.001, 'point directly ahead projects to horizontal center');
const right = Renderer.project(cam, 600, 500, 0);
assert(right.sx > Renderer.RW / 2, 'point to the right projects right of center');
const behind = Renderer.project(cam, 200, 400, 0);
assert(behind.behind, 'point behind camera is culled');
const floorY = Renderer.project(cam, 600, 400, 0);
assert(floorY.sy > cam.horizon, 'floor point (z=0) projects below horizon');
const highY = Renderer.project(cam, 600, 400, 80);
assert(highY.sy < floorY.sy, 'higher z projects higher on screen');

console.log('\n--- Wall raycast ---');
G.player = { x: 160, y: 400, angle: Math.PI, pitch: 0 }; // face -x; border wall face at x=80 -> 80px away
Renderer.render(G);
const centerCol = Math.floor(Renderer.RW / 2);
assert(Math.abs(Renderer.zBuffer[centerCol] - 80) < 2, `center ray hits wall at ~80px (got ${Renderer.zBuffer[centerCol].toFixed(1)})`);
// check some framebuffer pixels were written (alpha=255)
let written = 0;
for (let i = 3; i < Renderer.buf.length; i += 4) if (Renderer.buf[i] === 255) written++;
assert(written > Renderer.RW * Renderer.RH * 0.9, 'framebuffer fully written (' + written + ' px)');

console.log('\n--- Bullet ricochet ---');
blankMap();
MapMod.grid[2][1] = 1;
const shooter = new Player(400, 400);
const b = new Bullet(200, 200, Math.PI, shooter, 1); // moving -x toward wall at x[80,160)
b.ricochet = 1;
b.speed = 900;
b.update(0.05, G); // step 45 -> nx=155 inside wall cell
assert(!b.dead && b.ricochet === 0, 'ricochet consumes charge, bullet survives');
assert(Math.abs(b.angle - 0) < 0.001, 'ricochet flips x direction (angle PI -> 0)');
const b2 = new Bullet(200, 200, Math.PI, shooter, 1);
b2.ricochet = 0; b2.speed = 900;
b2.update(0.05, G);
assert(b2.dead, 'bullet without ricochet dies on wall');

console.log('\n--- Menu backdrop renders ---');
G.state = 'menu';
G.player = new Player(1280, 1280);
stepFrames(5);
assert(true, 'menu frames rendered without errors');

console.log('\n--- Full run ---');
const realRender = G.render.bind(G);
let renderFrame = 0;
G.render = function () { if (renderFrame++ % 8 === 0) realRender(); };
documentStub.getElementById('start-btn').click();
assert(G.state === 'playing', 'run started');
assert(Input.locked === true, 'pointer lock acquired on start');
stepFrames(30);

// mouse look: the first event after pointer lock is ignored, then deltas apply clamped
documentStub._fire('mousemove', { movementX: 100, movementY: 50 });
const angleBefore = G.player.angle;
stepFrames(1);
assert(G.player.angle === angleBefore, 'initial pointer-lock delta is ignored');
documentStub._fire('mousemove', { movementX: 100, movementY: 50 });
stepFrames(1);
assert(G.player.angle > angleBefore, 'mouse dx rotates yaw');
assert(G.player.pitch !== 0, 'mouse dy changes pitch');
const clampedAngle = G.player.angle;
documentStub._fire('mousemove', { movementX: 10000, movementY: 0 });
stepFrames(1);
assert(G.player.angle - clampedAngle <= 200 * 0.0023 + 0.0001, 'extreme mouse deltas are clamped');

// move + shoot
Input.keys['KeyW'] = true;
Input.mouse.down = true;
stepFrames(120);
Input.keys['KeyW'] = false;
assert(G.bullets.length >= 0 && G.particles.length >= 0, 'movement + shooting frames OK');
console.log(`  enemies=${G.enemies.length} bullets=${G.bullets.length} particles=${G.particles.length}`);

// deterministic combat: fresh state, open map, staggered enemies in the line of fire
blankMap();
G.state = 'playing';
Input.locked = true;
Input.mouse.down = true;
Input.consumeDelta();
G.player = new Player(1280, 1280);
G.player.angle = 0; G.player.pitch = 0;
G.player.maxHp = 10000; G.player.hp = 10000; // survive the melee for the test
G.enemies = []; G.bullets = []; G.enemyBullets = []; G.spawners = [];
G.spawnQueue = []; G.waveActive = false;
const combatPositions = {
  grunt: [300, 0], runner: [320, 60], tank: [340, -60],
  shooter: [360, 100], bomber: [360, -100], boss: [450, 0],
};
for (const type of Object.keys(combatPositions)) {
  const pos = combatPositions[type];
  G.enemies.push(new Enemy(1280 + pos[0], 1280 + pos[1], type, 1));
}
stepFrames(240);
console.log(`  after combat: enemies=${G.enemies.length} kills=${G.kills} score=${Math.floor(G.score)} enemyBullets=${G.enemyBullets.length}`);
assert(G.kills > 0, 'player killed at least one enemy');

// dash
Input.keys['Space'] = true;
stepFrames(3);
Input.keys['Space'] = false;
stepFrames(20);
assert(G.player.dashCharges < G.player.maxDashes || G.player.dashRecharge > 0, 'dash consumed a charge');

// all upgrades
for (const u of UPGRADES) {
  u.apply(G.player, G);
  G.player.recalcStats();
  if (u.id === 'orbit') G.syncDrones();
}
stepFrames(240);
console.log(`  all upgrades active: bullets=${G.bullets.length} effects=${G.effects.length} drones=${G.drones.length}`);
assert(G.drones.length === G.player.drones, 'drones synced');
assert(true, '240 frames with every upgrade active ran clean');

// sprites collect
const sprites = G.collectSprites();
assert(sprites.every(s => s.img && typeof s.x === 'number' && typeof s.h === 'number'), 'all sprite descriptors valid');

console.log('\n--- Wave clear -> upgrade -> next wave ---');
G.enemies = []; G.spawnQueue = []; G.spawners = []; G.waveActive = true;
stepFrames(2);
flushTimers(); // endWave's setTimeout -> showUpgrades
assert(G.state === 'upgrade', 'wave clear opens upgrade screen');
const cards = documentStub.getElementById('cards').children;
assert(cards.length === 3, 'three upgrade cards offered');
const waveBefore = G.wave;
cards[0].click();
assert(G.state === 'playing' && G.wave === waveBefore + 1, 'card pick resumes and advances wave');
assert(Input.locked === true, 'pointer lock re-acquired after upgrade');

console.log('\n--- Pause / resume ---');
documentStub.exitPointerLock();
assert(G.state === 'paused', 'pointer lock exit pauses');
documentStub.getElementById('resume-btn').click();
assert(G.state === 'playing' && Input.locked, 'resume re-locks and unpauses');

console.log('\n--- Death -> game over -> restart ---');
G.player.invuln = 0; G.player.phoenix = 0;
G.player.takeDamage(99999, G);
flushTimers();
assert(G.state === 'gameover', 'death leads to game over');
documentStub.getElementById('restart-btn').click();
assert(G.state === 'playing' && G.wave === 1, 'restart begins a fresh run');
stepFrames(30);

console.log('\n--- Boss wave ---');
G.wave = 4;
G.nextWave();
assert(G.spawnQueue.some(s => s.type === 'boss'), 'wave 5 queue contains a boss');

console.log('\n--- Maxed-out upgrades edge case ---');
UPGRADES.forEach(u => { G.upgradeStacks[u.id] = u.maxStacks; });
G.enemies = []; G.spawnQueue = []; G.spawners = []; G.waveActive = true;
stepFrames(2);
flushTimers();
assert(G.state === 'playing', 'maxed pool skips upgrade screen (no softlock)');

console.log('\n--- Warping / popping regressions ---');
const SpawnPortal = vm.runInContext('SpawnPortal', sandbox);
const ENEMY_TYPES = vm.runInContext('ENEMY_TYPES', sandbox);
const turnToward = vm.runInContext('turnToward', sandbox);
const dist = vm.runInContext('dist', sandbox);
const angleTo = vm.runInContext('angleTo', sandbox);

blankMap();
MapMod.generate();
assert(MapMod.spawnCells.length > 100, 'generated map has usable spawn cells');
let allReachable = true;
for (let y = 1; y < 31; y++) {
  for (let x = 1; x < 31; x++) {
    if (MapMod.grid[y][x] === 0 && !MapMod.reachable[y * 32 + x]) allReachable = false;
  }
}
assert(allReachable, 'no open cell is isolated from the player');
assert(MapMod.randomEmptySpot({ x: 1280, y: 1280 }, 1e9) === null, 'impossible spawn search returns null instead of teleporting');

blankMap();
MapMod.grid[2][2] = 1;
MapMod.rebuildReachability();
const tunnelingEntity = { x: 300, y: 200, r: 18 };
MapMod.moveEntity(tunnelingEntity, -200, 0);
assert(tunnelingEntity.x > 240 && !MapMod.collides(tunnelingEntity.x, tunnelingEntity.y, 9), 'large entity step cannot tunnel through a wall');
const fastBullet = new Bullet(300, 200, Math.PI, new Player(400, 400), 1);
fastBullet.speed = 4000;
fastBullet.update(0.05, G);
assert(fastBullet.dead, 'high-speed bullet cannot tunnel through a wall');

blankMap();
MapMod.grid[2][5] = 1;
MapMod.rebuildReachability();
MapMod.updateFlow({ x: 160, y: 160 }, 1);
assert(MapMod.flow[2 * 32 + 7] >= 0, 'flow field reaches cells behind obstacles');
assert(MapMod.flowDirection(600, 160) !== null, 'flow field provides a path around obstacles');
assert(Math.abs(turnToward(0, Math.PI / 2, 0.1) - 0.1) < 0.0001, 'turn smoothing limits abrupt angle snaps');

blankMap();
G.player = new Player(1280, 1280);
G.player.angle = 0;
G.enemies = []; G.spawners = [];
const portal = new SpawnPortal(1580, 1280, 'grunt', 1, 0.2);
G.spawners.push(portal);
G.updateSpawners(0.1);
assert(G.enemies.length === 0, 'spawn rift telegraphs before creating an enemy');
G.updateSpawners(0.2);
assert(G.enemies.length === 1, 'rift materializes exactly one enemy');
const materializing = G.enemies[0];
assert(materializing.x === 1580 && materializing.y === 1280 && materializing.spawnAnim > 0, 'materialization keeps the same position and fades in');
const materializingHp = materializing.hp;
materializing.takeDamage(10, G, false);
assert(materializing.hp === materializingHp, 'materializing enemies cannot be damaged early');

let spawnPositionsValid = true;
for (let i = 0; i < 12; i++) {
  G.spawners = [];
  if (!G.spawnEnemy('grunt')) { spawnPositionsValid = false; break; }
  const spot = G.spawners[0];
  const d = dist(spot.x, spot.y, G.player.x, G.player.y);
  const a = angleTo(G.player.x, G.player.y, spot.x, spot.y);
  const delta = Math.abs(Math.atan2(Math.sin(a - G.player.angle), Math.cos(a - G.player.angle)));
  if (d < 520 || (d < 950 && delta < 0.85 && Map.hasLOS(G.player.x, G.player.y, spot.x, spot.y))) spawnPositionsValid = false;
}
assert(spawnPositionsValid, 'game spawns stay distant and out of the player’s clear view');

G.player = { x: 400, y: 400, angle: 0, pitch: 0, viewBob: 0 };
const fadeCam = Renderer.cam(G);
const nearProjection = Renderer.project(fadeCam, 410, 400, 0);
const farProjection = Renderer.project(fadeCam, 600, 400, 0);
const fadeSprite = { h: 70 };
assert(Renderer.spriteAlpha(fadeSprite, nearProjection) < Renderer.spriteAlpha(fadeSprite, farProjection), 'near-plane sprite fade prevents giant popping quads');
Renderer.zBuffer.fill(50);
assert(Renderer.visibility(farProjection) === 0, 'overlays are hidden behind walls');
Renderer.zBuffer.fill(500);
assert(Renderer.visibility(farProjection) === 1, 'overlays fade in when visible');

Renderer.resize(2);
assert(Math.abs(Renderer.RW / Renderer.RH - 2) < 0.01, 'resize preserves 2:1 aspect ratio');
Renderer.resize(3.5);
assert(Math.abs(Renderer.RW / Renderer.RH - 3.5) < 0.01, 'ultrawide resize preserves aspect ratio');
Renderer.resize(16 / 9);

blankMap();
G.player = { x: 400, y: 400, angle: 0, pitch: 0, viewBob: 0 };
G.flashlight = 1;
G.enemies = []; G.bullets = []; G.enemyBullets = []; G.pickups = []; G.effects = []; G.spawners = []; G.drones = [];
Renderer.render(G);
const firstFrame = Renderer.buf.slice();
Renderer.render(G);
let stableFrame = true;
for (let i = 0; i < firstFrame.length; i++) {
  if (firstFrame[i] !== Renderer.buf[i]) { stableFrame = false; break; }
}
assert(stableFrame, 'world textures are stable between identical frames (no shimmer)');

blankMap();
MapMod.addDecal(160, 160, 30);
assert(MapMod.decalOrder[0].keys.length >= 2, 'blood decals span cell boundaries without clipping');
const animatedEnemy = new Enemy(500, 500, 'grunt', 1);
animatedEnemy.walkFrame = 1;
const animatedSprite = animatedEnemy.sprite();
assert(animatedSprite.anchor === 0.96 && animatedSprite.h === ENEMY_TYPES.grunt.height && animatedSprite.img, 'creature sprites use floor anchoring and animation frames');

blankMap();
G.player = new Player(1280, 1280);
const sepA = new Enemy(500, 500, 'grunt', 1);
const sepB = new Enemy(510, 500, 'grunt', 1);
sepA.update = () => {}; sepB.update = () => {};
G.enemies = [sepA, sepB];
G.updateEnemies(0.016);
assert(Math.abs(sepA.x - 500) <= 140 * 0.016 + 0.001 && Math.abs(sepB.x - 510) <= 140 * 0.016 + 0.001, 'separation cannot snap overlapping enemies');

console.log(failures === 0 ? '\n✅ ALL FPS SMOKE TESTS PASSED' : `\n❌ ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
