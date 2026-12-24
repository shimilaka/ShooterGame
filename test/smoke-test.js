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
}

console.log('\n--- Map & collision ---');
blankMap();
assert(MapMod.isWall(40, 40), 'border cell is wall');
assert(!MapMod.isWall(400, 400), 'interior cell is empty');
const e = { x: 200, y: 160, r: 18 };
MapMod.grid[2][1] = 1; // wall cell spanning x[80,160), y[160,240)
MapMod.moveEntity(e, -50, 0);
assert(e.x === 200, 'movement into wall is blocked (x unchanged)');
MapMod.moveEntity(e, -50, 50);
assert(e.x === 200 && e.y === 210, 'diagonal move slides along wall (x blocked, y moves)');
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
documentStub.getElementById('start-btn').click();
assert(G.state === 'playing', 'run started');
assert(Input.locked === true, 'pointer lock acquired on start');
stepFrames(30);

// mouse look
documentStub._fire('mousemove', { movementX: 100, movementY: 50 });
const angleBefore = G.player.angle;
stepFrames(1);
assert(G.player.angle > angleBefore, 'mouse dx rotates yaw');
assert(G.player.pitch !== 0, 'mouse dy changes pitch');

// move + shoot
Input.keys['KeyW'] = true;
Input.mouse.down = true;
stepFrames(120);
Input.keys['KeyW'] = false;
assert(G.bullets.length >= 0 && G.particles.length >= 0, 'movement + shooting frames OK');
console.log(`  enemies=${G.enemies.length} bullets=${G.bullets.length} particles=${G.particles.length}`);

// deterministic combat: open map, enemies directly ahead in the line of fire
blankMap();
G.player.x = 1280; G.player.y = 1280; G.player.angle = 0; G.player.pitch = 0;
G.player.maxHp = 10000; G.player.hp = 10000; // survive the melee for the test
G.enemies = [];
for (const type of ['grunt', 'runner', 'tank', 'shooter', 'bomber', 'boss']) {
  G.enemies.push(new Enemy(1280 + 300, 1280 + randOffset(type), type, 1));
}
function randOffset(type) { return { grunt: 0, runner: 40, tank: -40, shooter: 80, bomber: -80, boss: 0 }[type]; }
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
G.enemies = []; G.spawnQueue = []; G.waveActive = true;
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
G.enemies = []; G.spawnQueue = []; G.waveActive = true;
stepFrames(2);
flushTimers();
assert(G.state === 'playing', 'maxed pool skips upgrade screen (no softlock)');

console.log(failures === 0 ? '\n✅ ALL FPS SMOKE TESTS PASSED' : `\n❌ ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
