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

// [bank_bend] 방향 붓의 미리보기 — 벡터 격자와 띠 복귀
const CL_CELL = 20, CL_N = 41, CL_BRUSH = 82, CL_RUB = 51;
const clX = new Float32Array(CL_N * CL_N), clY = new Float32Array(CL_N * CL_N);
let clPoint = null, clStroke = null, clFocus = false;
let clHeading = [0, -1];

function currentLensField(x, y) {
  if (x < 0 || x > 800 || y < 0 || y > 800) return [0, 0];
  const gx = x / CL_CELL, gy = y / CL_CELL;
  const i = Math.min(CL_N - 2, Math.floor(gx)), j = Math.min(CL_N - 2, Math.floor(gy));
  const u = gx - i, v = gy - j, k = j * CL_N + i;
  const sample = a => (1-v)*((1-u)*a[k]+u*a[k+1])+v*((1-u)*a[k+CL_N]+u*a[k+CL_N+1]);
  return [sample(clX), sample(clY)];
}

function currentLensVelocity(g, t) {
  const bx = g.speed * STEP;
  const home = laneHeight(g.lane, g.x, t - STEP) + g.offset;
  const by = laneHeight(g.lane, g.x + bx, t) + g.offset - home;
  const gap = home - g.y;
  const [fx, fy] = currentLensField(g.x, g.y);
  const weight = Math.min(1, Math.hypot(fx, fy));
  const restore = Math.abs(gap) < 0.025 ? gap : Math.max(-1.6, Math.min(1.6, gap * STEP * 1.35));
  if (!weight) return {bx, by, x: bx, y: by + restore, weight, returning: Math.abs(gap) >= 0.025};
  const a = Math.atan2(by, bx), b = Math.atan2(fy, fx);
  const turn = Math.atan2(Math.sin(b-a), Math.cos(b-a));
  const angle = a + turn * weight, speed = Math.hypot(bx, by);
  return {bx, by, x: speed * Math.cos(angle), y: speed * Math.sin(angle) + restore * (1-weight), weight, returning: Math.abs(gap) >= 0.025};
}

function currentLensStamp(x, y, heading, rubbing) {
  const r = rubbing ? CL_RUB : CL_BRUSH;
  for (let j = Math.max(0, Math.ceil((y-r)/CL_CELL)); j <= Math.min(CL_N-1, Math.floor((y+r)/CL_CELL)); j++) {
    for (let i = Math.max(0, Math.ceil((x-r)/CL_CELL)); i <= Math.min(CL_N-1, Math.floor((x+r)/CL_CELL)); i++) {
      const s = 1 - Math.hypot(i*CL_CELL-x,j*CL_CELL-y)/r;
      if (s <= 0) continue;
      const k = j*CL_N+i, a = (rubbing ? 0.48 : 0.72)*s*s*(3-2*s);
      clX[k] = clX[k]*(1-a) + (rubbing ? 0 : heading[0]*a);
      clY[k] = clY[k]*(1-a) + (rubbing ? 0 : heading[1]*a);
      if (Math.hypot(clX[k],clY[k]) < 0.002) clX[k] = clY[k] = 0;
    }
  }
}

function currentLensSetup(elt) {
  const api = window.lensV3;
  if (!api) return;
  api.setTools([
    {id:'inspect', name:'지나가는 물살', hint:'물결을 가리켜 실제 이동과 원래 물살을 비교해 보세요.', node_ids:['bank_bend']},
    {id:'paint', name:'방향 칠하기', hint:'알갱이를 보내고 싶은 방향으로 화면을 쓸어 보세요.', node_ids:['bank_bend']},
    {id:'rub', name:'물살 닦아내기', hint:'칠한 물살의 일부를 문질러 그 자리의 힘을 줄여 보세요.', node_ids:['bank_bend']}
  ]);
  api.capture = () => {
    const cells = [];
    for (let k=0;k<clX.length;k++) if (clX[k] || clY[k]) cells.push([k,+clX[k].toFixed(3),+clY[k].toFixed(3)]);
    return {local_current: {rule:cells.length?'direction_field':'original', spacing:CL_CELL, cells}};
  };
  const tool = () => window.lensV3?.tool || 'inspect';
  const on = () => window.lensV3?.overlay;
  const point = e => { const b = elt.getBoundingClientRect(); return {x:(e.clientX-b.left)*width/b.width,y:(e.clientY-b.top)*height/b.height}; };
  const inside = p => p && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  const clear = () => { clStroke = null; clFocus = false; window.lensV3?.focus([]); };
  window.addEventListener('lensv3:tool', clear);
  window.addEventListener('lensv3:overlay', clear);
  elt.style.touchAction = 'none';
  elt.addEventListener('pointerdown', e => {
    if (!on() || e.button !== 0 || clStroke) return;
    clPoint = point(e);
    if (tool() === 'inspect' || !inside(clPoint)) return;
    e.preventDefault();
    elt.setPointerCapture(e.pointerId);
    clStroke = {...clPoint,id:e.pointerId};
    if (tool() === 'rub') currentLensStamp(clPoint.x,clPoint.y,clHeading,true);
  });
  const move = e => {
    if (!on()) return;
    if (clStroke && e.pointerId !== clStroke.id) return;
    clPoint = point(e);
    if (!clStroke || !inside(clPoint)) return;
    const dx = clPoint.x-clStroke.x, dy = clPoint.y-clStroke.y, d = Math.hypot(dx,dy);
    if (d < 4) return;
    const heading = [dx/d,dy/d], rubbing = tool() === 'rub';
    if (!rubbing) clHeading = heading;
    const n = Math.ceil(d/9);
    for (let i=1;i<=n;i++) currentLensStamp(clStroke.x+dx*i/n,clStroke.y+dy*i/n,heading,rubbing);
    clStroke = {...clPoint,id:e.pointerId};
  };
  elt.addEventListener('pointermove', move);
  elt.addEventListener('pointerup', e => { if (clStroke?.id === e.pointerId) { move(e); clStroke = null; } });
  elt.addEventListener('lostpointercapture', e => { if (clStroke?.id === e.pointerId) clStroke = null; });
  elt.addEventListener('pointerleave', () => { if (!clStroke) clPoint = null; });
}

function currentLensArrow(ctx,x,y,dx,dy,color,dashed=false) {
  const d=Math.hypot(dx,dy);
  if(d<0.7) return;
  const u=dx/d,v=dy/d,h=Math.min(5,d*0.45), ex=x+dx,ey=y+dy;
  ctx.strokeStyle=color;
  ctx.setLineDash(dashed?[4,3]:[]);
  ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(ex,ey); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(ex-u*h-v*h*.55,ey-v*h+u*h*.55); ctx.lineTo(ex,ey); ctx.lineTo(ex-u*h+v*h*.55,ey-v*h-u*h*.55); ctx.stroke();
}

function currentLensDraw(ctx) {
  const tool = window.lensV3?.tool || 'inspect';
  const p = clPoint && clPoint.x>=0 && clPoint.x<=800 && clPoint.y>=0 && clPoint.y<=800 ? clPoint : null;
  const focus = Boolean(p && tool !== 'inspect');
  if (focus !== clFocus) { window.lensV3?.focus(focus ? ['bank_bend'] : []); clFocus = focus; }
  ctx.save();
  ctx.lineWidth=1.25;
  if (tool === 'inspect') {
    const c=p || {x:400,y:400}, r=108;
    ctx.strokeStyle='#8ac8c955'; ctx.beginPath(); ctx.arc(c.x,c.y,r,0,TWO_PI); ctx.stroke();
    const near=braid.grains.filter(g=>g.currentMove && Math.hypot(g.x-c.x,g.y-c.y)<r).sort((a,b)=>Math.hypot(a.x-c.x,a.y-c.y)-Math.hypot(b.x-c.x,b.y-c.y));
    const seen=[];
    for(const g of near) {
      if(seen.some(h=>Math.hypot(g.x-h.x,g.y-h.y)<22)) continue;
      seen.push(g);
      const m=g.currentMove;
      ctx.fillStyle='#a5fff3'; ctx.beginPath(); ctx.arc(g.x,g.y,2.2,0,TWO_PI); ctx.fill();
      if(m.affected) currentLensArrow(ctx,m.x,m.y,m.bx*19,m.by*19,'#d3deebbd',true);
      currentLensArrow(ctx,m.x,m.y,m.dx*19,m.dy*19,'#79ffdf');
      if(seen.length>=15) break;
    }
  } else {
    const rub=tool==='rub', r=rub?CL_RUB:CL_BRUSH;
    for(let y=10;y<800;y+=26) for(let x=10;x<800;x+=26) {
      const [fx,fy]=currentLensField(x,y), w=Math.hypot(fx,fy);
      if(w<0.025) continue;
      ctx.fillStyle=`rgba(242,186,105,${0.04+w*.13})`;
      ctx.beginPath(); ctx.arc(x,y,6+6*w,0,TWO_PI); ctx.fill();
      currentLensArrow(ctx,x,y,fx*26,fy*26,`rgba(255,197,116,${0.25+w*.7})`);
    }
    const c=p || {x:400,y:400};
    ctx.setLineDash([5,5]); ctx.strokeStyle=rub?'#f5aee5':'#ffcf88';
    ctx.beginPath(); ctx.arc(c.x,c.y,r,0,TWO_PI); ctx.stroke();
    ctx.globalAlpha=0.45; ctx.beginPath(); ctx.arc(c.x,c.y,r*.51,0,TWO_PI); ctx.stroke(); ctx.globalAlpha=1;
    ctx.setLineDash([]);
    if (!rub) currentLensArrow(ctx,c.x,c.y,clHeading[0]*37,clHeading[1]*37,'#ffcf88',true);
  }
  ctx.fillStyle='rgba(4,15,28,.89)'; ctx.fillRect(18,18,472,58);
  ctx.font='13px sans-serif'; ctx.fillStyle='#b7f2ee'; ctx.fillText('함께 휘는 물살  ·  bank_bend',30,40);
  ctx.fillStyle='#dce7ef';
  ctx.fillText(tool==='inspect'?'민트: 실제 이동   /   흰 점선: 붓질 없는 물살 (같은 출발점)':tool==='rub'?'금빛: 칠한 방향의 힘   /   분홍 점선: 닦이는 범위':'금빛: 칠한 방향의 힘   /   점선: 붓이 닿을 범위',30,61);
  ctx.restore();
}

function setup() {
  const canvas = createCanvas(800, 800);
  pixelDensity(1);
  waterGround = drawingContext.createRadialGradient(382, 389, 30, 400, 400, 575);
  waterGround.addColorStop(0, '#0c2134');
  waterGround.addColorStop(0.53, '#081626');
  waterGround.addColorStop(1, '#030914');
  braid = new Braid();
  flowTime = -MEMORY_SECONDS;
  for (let i = 0; i < MEMORY_STEPS; i++) stepWater();
  currentLensSetup(canvas.elt);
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
  if (window.lensV3?.overlay) currentLensDraw(ctx);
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
    const x = grain.x, y = grain.y;
    const v = currentLensVelocity(grain, t);
    grain.x += v.x;
    grain.y += v.y;
    const span = width + 2 * EDGE;
    let wrapped = false;
    if (grain.x > width + EDGE) { grain.x -= span; wrapped = true; }
    if (grain.x < -EDGE) { grain.x += span; wrapped = true; }
    if (wrapped) grain.y = laneHeight(grain.lane, grain.x, t) + grain.offset;
    grain.currentMove = wrapped ? null : {x, y, bx: v.bx, by: v.by, dx: grain.x - x, dy: grain.y - y, affected: v.weight > 0 || v.returning};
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