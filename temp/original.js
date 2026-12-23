const STEP = 1 / 60;
const MEMORY_SECONDS = 0.5;
const MEMORY_STEPS = Math.round(MEMORY_SECONDS / STEP);
const HISTORY_SIZE = MEMORY_STEPS + 1;
const FADE_LEVELS = 18;
const EDGE = 48;

let braid;
let waterGround;
let flowTime = 0;
let accumulator = 0;

function setup() {
  createCanvas(800, 800);
  pixelDensity(1);
  waterGround = drawingContext.createRadialGradient(382, 389, 30, 400, 400, 575);
  waterGround.addColorStop(0, '#0c2134');
  waterGround.addColorStop(0.53, '#081626');
  waterGround.addColorStop(1, '#030914');
  braid = new Braid();
  flowTime = -MEMORY_SECONDS;
  for (let i = 0; i < MEMORY_STEPS; i++) stepWater();
}

function draw() {
  accumulator += Math.min(deltaTime / 1000, 0.1);
  while (accumulator >= STEP) {
    stepWater();
    accumulator -= STEP;
  }

  const ctx = drawingContext;
  ctx.fillStyle = waterGround;
  ctx.fillRect(0, 0, width, height);
  waterMemory(ctx, braid.grains);
  braid.paint(ctx);
}

function stepWater() {
  flowTime += STEP;
  bankBend(braid, flowTime);
}

// [grain] 물빛 알갱이
class Grain {
  constructor(lane, x) {
    this.lane = lane;
    this.x = x;
    this.offset = constrain(randomGaussian(0, 11.5), -30, 30);
    this.speed = random(31, 79);
    const size = pow(random(), 2.15);
    this.diameter = 0.65 + size * 2.8;
    this.light = random(0.48, 1);
    this.core = `rgba(${Math.round(79 + 99 * size)}, ${Math.round(195 + 53 * size)}, ${Math.round(195 + 44 * size)}, ${this.light})`;
    this.halo = `rgba(74, 224, 211, ${0.065 * this.light})`;
    this.y = laneHeight(lane, x, -MEMORY_SECONDS) + this.offset;
    this.hx = new Float32Array(HISTORY_SIZE);
    this.hy = new Float32Array(HISTORY_SIZE);
    this.head = -1;
    this.count = 0;
    rememberPosition(this, true);
  }

  paint(ctx) {
    if (this.x < -5 || this.x > width + 5) return;
    if (this.diameter > 2.4) {
      ctx.fillStyle = this.halo;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.diameter * 1.36, 0, TWO_PI);
      ctx.fill();
    }
    ctx.fillStyle = this.core;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.diameter * 0.5, 0, TWO_PI);
    ctx.fill();
  }
}

// [braid] 겹물길
class Braid {
  constructor() {
    this.grains = [];
    const laneCounts = [119, 140, 129, 111];
    for (let lane = 0; lane < laneCounts.length; lane++) {
      const n = laneCounts[lane];
      for (let i = 0; i < n; i++) {
        const u = (i + random()) / n;
        this.grains.push(new Grain(lane, -EDGE + u * (width + 2 * EDGE)));
      }
    }
  }

  paint(ctx) {
    for (const grain of this.grains) grain.paint(ctx);
  }
}

// [bank_bend] 함께 휘는 물살
function laneHeight(lane, x, t) {
  const u = x / width;
  const main = 77 * sin(TWO_PI * (0.87 * u) - 0.29 * t + lane * 0.27);
  const ripple = 23 * sin(TWO_PI * (1.57 * u) + 0.19 * t + lane * 0.17 + 1.2);
  const breath = 17 * sin(TWO_PI * (0.38 * u) - 0.137 * t - lane * 0.32);
  return 400 + (lane - 1.5) * 55 + main + ripple + breath;
}

function bankBend(braid, t) {
  for (const grain of braid.grains) {
    grain.x += grain.speed * STEP;
    const wrapped = grain.x > width + EDGE;
    if (wrapped) grain.x -= width + 2 * EDGE;
    grain.y = laneHeight(grain.lane, grain.x, t) + grain.offset;
    rememberPosition(grain, wrapped);
  }
}

// [water_memory] 물의 잔상
function rememberPosition(grain, reset) {
  if (reset) {
    grain.head = -1;
    grain.count = 0;
  }
  grain.head = (grain.head + 1) % HISTORY_SIZE;
  grain.hx[grain.head] = grain.x;
  grain.hy[grain.head] = grain.y;
  grain.count = Math.min(grain.count + 1, HISTORY_SIZE);
}

function waterMemory(ctx, grains) {
  const paths = Array.from({ length: FADE_LEVELS }, () => new Path2D());
  for (const grain of grains) {
    if (grain.x < -3 || grain.x > width + EDGE) continue;
    let newer = grain.head;
    let traveled = 0;
    for (let age = 1; age < grain.count; age++) {
      const older = (newer + HISTORY_SIZE - 1) % HISTORY_SIZE;
      const x0 = grain.hx[newer], y0 = grain.hy[newer];
      const x1 = grain.hx[older], y1 = grain.hy[older];
      const dx = x1 - x0, dy = y1 - y0;
      const segment = Math.sqrt(dx * dx + dy * dy);
      const distance = traveled + segment * 0.5;
      traveled += segment;
      const remaining = 1 - (age - 0.5) / MEMORY_STEPS;
      const opacity = grain.light * remaining * Math.sqrt(remaining) / (1 + distance / 25);
      const level = Math.min(FADE_LEVELS - 1, Math.floor(opacity * FADE_LEVELS));
      if (level > 0) {
        paths[level].moveTo(x0, y0);
        paths[level].lineTo(x1, y1);
      }
      newer = older;
    }
  }

  ctx.lineWidth = 0.85;
  ctx.lineCap = 'butt';
  for (let i = 1; i < FADE_LEVELS; i++) {
    ctx.strokeStyle = `rgba(68, 207, 197, ${0.45 * i / (FADE_LEVELS - 1)})`;
    ctx.stroke(paths[i]);
  }
}