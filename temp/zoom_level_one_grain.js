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

const BL_NODE = 'bank_bend';
const BL_GRID = 47, BL_PITCH = 20, BL_ORIGIN = -60;
const BL_PAINT = 68, BL_WIPE = 46, BL_SPACING = 8;
const BL_BASE_COLOR = '#a0e1e6', BL_WET_COLOR = '#ffc67e', BL_GHOST_COLOR = '#c2b0f5';
const blFieldX = new Float32Array(BL_GRID * BL_GRID);
const blFieldY = new Float32Array(BL_GRID * BL_GRID);
let blWet = 0;
let blPointer = null, blDrag = null, blFocused = false;
let blBearing = { x: 0.35, y: -Math.sqrt(1 - 0.35 * 0.35) };

const ZP_SCALE = 35;
const zpPace = new Map();
let zpPoint = null, zpDrag = null, zpSelected = null;

// [bank_bend] 함께 휘는 물살
function zpStep(g, t, factor = zpPace.get(g.zpId) ?? 1) {
  const step = blMotion(g, g.x, g.y, t);
  if (factor === 1) return step;
  return { dx: step.dx * factor, y: g.y + (step.y - g.y) * factor };
}

function zpVisible(g) {
  return g.x >= 0 && g.x <= width && g.y >= 0 && g.y <= height;
}

function zpPick(p) {
  if (p.x < 0 || p.x > width || p.y < 0 || p.y > height) return null;
  if (zpSelected && zpVisible(zpSelected)) {
    const v = zpStep(zpSelected, flowTime + STEP);
    if (Math.hypot(p.x - zpSelected.x - v.dx * ZP_SCALE, p.y - zpSelected.y - (v.y - zpSelected.y) * ZP_SCALE) < 8) return zpSelected;
  }
  let best = null, distance = 18 ** 2;
  for (const g of braid.grains) {
    if (!zpVisible(g)) continue;
    const d = (p.x - g.x) ** 2 + (p.y - g.y) ** 2;
    if (d < distance) { distance = d; best = g; }
  }
  return best;
}

function blRound(n) { return Math.round(n * 1000) / 1000; }

function blSnapshot() {
  const turn_field = [];
  for (let i = 0; i < blFieldX.length; i++) {
    if (blFieldX[i] || blFieldY[i]) turn_field.push([i, blRound(blFieldX[i]), blRound(blFieldY[i])]);
  }
  return { turn_rule: turn_field.length ? 'local_brush' : 'original', turn_field };
}

function blTool() { return window.lensV3?.tool || 'inspect'; }

function blFocus(yes) {
  if (yes === blFocused) return;
  blFocused = yes;
  window.lensV3?.focus(yes ? [BL_NODE] : []);
}

function blInstall(canvas) {
  const lens = window.lensV3;
  if (!lens) return;
  window.lensV3?.setTools([
    { id: 'inspect', name: '한 점 따라보기', hint: '알갱이를 가리켜 방금 걸음과 다음 걸음을 비교하세요.', node_ids: [BL_NODE] },
    { id: 'pace', name: '한 점의 걸음 늘이기', hint: '알갱이를 눌러 나아가는 쪽으로 밀거나 반대로 당기세요.', node_ids: [BL_NODE] }
  ]);
  if (window.lensV3) window.lensV3.capture = () => ({ ...blSnapshot(), grain_pace: Object.fromEntries(zpPace) });
  canvas.style.touchAction = 'none';
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * width / r.width, y: (e.clientY - r.top) * height / r.height };
  }
  function stop() {
    const id = zpDrag?.id;
    zpDrag = null;
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }
  function clear() { stop(); zpPoint = null; blFocus(false); }
  function pull(p) {
    const d = zpDrag;
    const stretch = ((p.x - d.x) * d.ux + (p.y - d.y) * d.uy) / d.length;
    const factor = blRound(Math.max(0.15, Math.min(3, d.factor + stretch)));
    if (factor === 1) zpPace.delete(d.g.zpId);
    else zpPace.set(d.g.zpId, factor);
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || zpDrag || !window.lensV3?.overlay) return;
    zpPoint = point(e);
    if (blTool() !== 'pace') return;
    const g = zpPick(zpPoint);
    if (!g) return;
    const v = zpStep(g, flowTime + STEP, 1);
    const dy = v.y - g.y;
    const len = Math.hypot(v.dx, dy);
    if (len < 0.0001) return;
    e.preventDefault();
    zpSelected = g;
    zpDrag = { ...zpPoint, id: e.pointerId, g, ux: v.dx / len, uy: dy / len, length: Math.max(16, len * ZP_SCALE), factor: zpPace.get(g.zpId) ?? 1 };
    canvas.setPointerCapture(e.pointerId);
    blFocus(true);
  });
  canvas.addEventListener('pointermove', e => {
    if (zpDrag && e.pointerId !== zpDrag.id) return;
    zpPoint = point(e);
    if (zpDrag && window.lensV3?.overlay && blTool() === 'pace') pull(zpPoint);
  });
  canvas.addEventListener('pointerup', e => {
    if (e.pointerId === zpDrag?.id) {
      if (window.lensV3?.overlay && blTool() === 'pace') pull(point(e));
      stop();
    }
    if (e.pointerType !== 'mouse') zpPoint = null;
  });
  canvas.addEventListener('pointercancel', e => { if (e.pointerId === zpDrag?.id) clear(); });
  canvas.addEventListener('lostpointercapture', e => { if (e.pointerId === zpDrag?.id) clear(); });
  canvas.addEventListener('pointerleave', () => { if (!zpDrag) { zpPoint = null; blFocus(false); } });
  window.addEventListener('lensv3:tool', clear);
  window.addEventListener('lensv3:overlay', clear);
}

function blDab(i, x, y, dab) {
  let vx = blFieldX[i], vy = blFieldY[i];
  if (!dab) return [vx, vy];
  const erase = dab.mode === 'erase';
  const r = erase ? BL_WIPE : BL_PAINT;
  const q = 1 - ((x - dab.x) ** 2 + (y - dab.y) ** 2) / (r * r);
  if (q <= 0) return [vx, vy];
  const a = q * q * (erase ? 0.40 : 0.66);
  vx = vx * (1 - a) + (erase ? 0 : a * dab.vx);
  vy = vy * (1 - a) + (erase ? 0 : a * dab.vy);
  return Math.hypot(vx, vy) < 0.0015 ? [0, 0] : [vx, vy];
}

function blStamp(x, y, mode, vx, vy) {
  const dab = { x, y, mode, vx, vy };
  const r = mode === 'erase' ? BL_WIPE : BL_PAINT;
  const minX = Math.max(0, Math.ceil((x - r - BL_ORIGIN) / BL_PITCH));
  const maxX = Math.min(BL_GRID - 1, Math.floor((x + r - BL_ORIGIN) / BL_PITCH));
  const minY = Math.max(0, Math.ceil((y - r - BL_ORIGIN) / BL_PITCH));
  const maxY = Math.min(BL_GRID - 1, Math.floor((y + r - BL_ORIGIN) / BL_PITCH));
  for (let row = minY; row <= maxY; row++) {
    for (let col = minX; col <= maxX; col++) {
      const i = row * BL_GRID + col;
      const had = !!(blFieldX[i] || blFieldY[i]);
      const [nx, ny] = blDab(i, BL_ORIGIN + col * BL_PITCH, BL_ORIGIN + row * BL_PITCH, dab);
      blFieldX[i] = nx;
      blFieldY[i] = ny;
      blWet += Number(!!(nx || ny)) - Number(had);
    }
  }
}

function blStroke(p) {
  const d = blDrag;
  const dx = p.x - d.x, dy = p.y - d.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return;
  const ux = dx / len, uy = dy / len;
  let s = BL_SPACING - d.carry;
  for (; s <= len; s += BL_SPACING) {
    const x = d.x + ux * s, y = d.y + uy * s;
    const tx = x - d.lastX, ty = y - d.lastY;
    const mag = Math.hypot(tx, ty);
    const vx = mag > 0.01 ? tx / mag : ux, vy = mag > 0.01 ? ty / mag : uy;
    if (d.mode === 'paint') blBearing = { x: vx, y: vy };
    blStamp(x, y, d.mode, vx, vy);
    d.lastX = x;
    d.lastY = y;
  }
  d.carry = Math.max(0, len - (s - BL_SPACING));
  d.x = p.x;
  d.y = p.y;
}

function blSample(x, y, dab) {
  const gx = (x - BL_ORIGIN) / BL_PITCH, gy = (y - BL_ORIGIN) / BL_PITCH;
  const c = Math.floor(gx), r = Math.floor(gy);
  if (c < 0 || r < 0 || c >= BL_GRID - 1 || r >= BL_GRID - 1) return [0, 0];
  const u = gx - c, v = gy - r;
  const i = r * BL_GRID + c;
  let ax, ay, bx, by, cx, cy, ex, ey;
  if (dab) {
    const x0 = BL_ORIGIN + c * BL_PITCH, y0 = BL_ORIGIN + r * BL_PITCH;
    [ax, ay] = blDab(i, x0, y0, dab);
    [bx, by] = blDab(i + 1, x0 + BL_PITCH, y0, dab);
    [cx, cy] = blDab(i + BL_GRID, x0, y0 + BL_PITCH, dab);
    [ex, ey] = blDab(i + BL_GRID + 1, x0 + BL_PITCH, y0 + BL_PITCH, dab);
  } else {
    ax = blFieldX[i]; ay = blFieldY[i]; bx = blFieldX[i + 1]; by = blFieldY[i + 1];
    cx = blFieldX[i + BL_GRID]; cy = blFieldY[i + BL_GRID]; ex = blFieldX[i + BL_GRID + 1]; ey = blFieldY[i + BL_GRID + 1];
  }
  return [((1 - u) * ax + u * bx) * (1 - v) + ((1 - u) * cx + u * ex) * v,
          ((1 - u) * ay + u * by) * (1 - v) + ((1 - u) * cy + u * ey) * v];
}

function blOriginal(g, x, t) {
  const dx = g.speed * STEP;
  const from = laneHeight(g.lane, x, t - STEP) + g.offset;
  const to = laneHeight(g.lane, x + dx, t) + g.offset;
  return { dx, dy: to - from, from, to };
}

function blMotion(g, x, y, t, dab) {
  const base = blOriginal(g, x, t);
  const [fx, fy] = blWet || dab ? blSample(x, y, dab) : [0, 0];
  const strength = Math.min(1, Math.hypot(fx, fy));
  const offset = y - base.from;
  const home = (1 - Math.exp(-STEP / 1.15)) * (1 - strength) ** 2;
  if (strength === 0) return { dx: base.dx, y: base.to + offset * (1 - home) };
  const theta = Math.atan2(base.dy, base.dx);
  const diff = Math.atan2(fy, fx) - theta;
  const turn = theta + Math.atan2(Math.sin(diff), Math.cos(diff)) * strength;
  const length = Math.hypot(base.dx, base.dy);
  return { dx: length * Math.cos(turn), y: y + length * Math.sin(turn) - offset * home };
}

function blArrow(ctx, x, y, dx, dy, color, alpha = 1, dashed = false) {
  const len = Math.hypot(dx, dy);
  if (len < 1.5) return;
  const ux = dx / len, uy = dy / len, px = x + dx, py = y + dy;
  const head = Math.min(5, len * 0.34);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.25;
  ctx.setLineDash(dashed ? [2.7, 2.7] : []);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(px, py); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(px - head * ux + head * 0.65 * uy, py - head * uy - head * 0.65 * ux);
  ctx.lineTo(px, py);
  ctx.lineTo(px - head * ux - head * 0.65 * uy, py - head * uy + head * 0.65 * ux);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function blCircle(ctx, x, y, radius, color, alpha, dashed = false) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash(dashed ? [4, 5] : []);
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function blNear(x, y, radius, limit, spacing, needsHistory) {
  const picks = [];
  for (const g of braid.grains) {
    if (g.x < 0 || g.x > width || g.y < 0 || g.y > height || (needsHistory && g.count < 2)) continue;
    const d = (g.x - x) ** 2 + (g.y - y) ** 2;
    if (d < radius * radius) picks.push({ g, d });
  }
  picks.sort((a, b) => a.d - b.d);
  const out = [];
  for (const { g } of picks) {
    if (out.every(h => (h.x - g.x) ** 2 + (h.y - g.y) ** 2 >= spacing * spacing)) out.push(g);
    if (out.length === limit) break;
  }
  return out;
}

function blInspect(ctx, p) {
  blCircle(ctx, p.x, p.y, 114, BL_BASE_COLOR, 0.22, true);
  const grains = blNear(p.x, p.y, 114, 9, 32, true);
  for (const g of grains) {
    const i = (g.head + HISTORY_SIZE - 1) % HISTORY_SIZE;
    const x0 = g.hx[i], y0 = g.hy[i];
    const dx = (g.x - x0) * 18, dy = (g.y - y0) * 18;
    const base = blOriginal(g, x0, flowTime);
    const compare = blWet > 0 || Math.hypot(dx - base.dx * 18, dy - base.dy * 18) > 0.36;
    if (compare) {
      const nx = -base.dy / Math.hypot(base.dx, base.dy) * 3;
      const ny = base.dx / Math.hypot(base.dx, base.dy) * 3;
      blArrow(ctx, g.x - nx, g.y - ny, base.dx * 18, base.dy * 18, BL_BASE_COLOR, 0.83, true);
      blArrow(ctx, g.x + nx, g.y + ny, dx, dy, BL_WET_COLOR);
    } else blArrow(ctx, g.x, g.y, dx, dy, BL_BASE_COLOR);
    blCircle(ctx, g.x, g.y, 3, compare ? BL_WET_COLOR : BL_BASE_COLOR, 0.6);
  }
  return grains.length;
}

function blShowField(ctx) {
  if (!blWet) return;
  ctx.fillStyle = BL_WET_COLOR;
  for (let y = 8; y < height; y += 16) {
    for (let x = 8; x < width; x += 16) {
      const [vx, vy] = blSample(x, y);
      const m = Math.hypot(vx, vy);
      if (m < 0.02) continue;
      ctx.globalAlpha = m * 0.15;
      ctx.beginPath(); ctx.arc(x, y, 2 + 5 * m, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      if ((x - 8) % 32 === 0 && (y - 8) % 32 === 0 && m > 0.08) {
        blArrow(ctx, x, y, vx * 25, vy * 25, BL_WET_COLOR, 0.34 + m * 0.52);
      }
    }
  }
  for (let i = 0; i < braid.grains.length; i += 3) {
    const g = braid.grains[i];
    if (g.x < 0 || g.x > width) continue;
    const m = Math.hypot(...blSample(g.x, g.y));
    if (m > 0.32) blCircle(ctx, g.x, g.y, 3.6, BL_WET_COLOR, m * 0.62);
  }
}

function blGhost(ctx, p, mode, showPaths) {
  const erase = mode === 'erase';
  const r = erase ? BL_WIPE : BL_PAINT;
  const dab = { x: p.x, y: p.y, mode, vx: blBearing.x, vy: blBearing.y };
  blCircle(ctx, p.x, p.y, r, BL_GHOST_COLOR, 0.53, true);
  if (blDrag) return;
  for (let j = -2; j <= 2; j++) {
    for (let i = -2; i <= 2; i++) {
      const x = p.x + i * 23, y = p.y + j * 23;
      if (Math.hypot(i * 23, j * 23) >= r) continue;
      const [vx, vy] = blSample(x, y, dab);
      const [ox, oy] = blSample(x, y);
      const change = Math.hypot(vx - ox, vy - oy);
      if (change < 0.038) continue;
      if (erase) blCircle(ctx, x, y, 2 + change * 8, BL_GHOST_COLOR, 0.28 + change);
      else blArrow(ctx, x, y, vx * 23, vy * 23, BL_GHOST_COLOR, 0.28 + change * 0.7, true);
    }
  }
  if (!showPaths) return;
  for (const g of blNear(p.x, p.y, r, 6, 27, false)) {
    const current = blMotion(g, g.x, g.y, flowTime + STEP);
    const next = blMotion(g, g.x, g.y, flowTime + STEP, dab);
    if (Math.hypot(current.dx - next.dx, current.y - next.y) < 0.08) continue;
    blCircle(ctx, g.x, g.y, 3, BL_GHOST_COLOR, 0.7);
    blArrow(ctx, g.x, g.y, current.dx * 18, (current.y - g.y) * 18, BL_BASE_COLOR, 0.62);
    blArrow(ctx, g.x, g.y, next.dx * 18, (next.y - g.y) * 18, BL_GHOST_COLOR, 0.94, true);
  }
}

function blText(ctx, tool, seen, p) {
  ctx.fillStyle = 'rgba(5, 15, 26, 0.90)';
  ctx.fillRect(18, 18, 492, 100);
  ctx.fillStyle = BL_BASE_COLOR;
  ctx.font = '12px sans-serif';
  ctx.fillText('함께 휘는 물살  /  bank_bend', 31, 39);
  ctx.fillStyle = '#eff7fb';
  ctx.font = 'bold 17px sans-serif';
  const name = tool === 'paint' ? '방향 칠하기' : tool === 'erase' ? '물살 닦아내기' : '지나가는 물살';
  ctx.fillText(name + (tool === 'inspect' ? '  ·  관찰만' : '  ·  이 자리를 지나는 모든 띠'), 31, 63);
  ctx.font = '12px sans-serif';
  ctx.fillStyle = BL_BASE_COLOR;
  const inspecting = tool === 'inspect';
  ctx.fillText(inspecting ? (seen ? '청록: 본래 물살  /  화살표는 실제 한 걸음을 18배 확대' : '이 근처를 지나는 알갱이가 없어요. 물결 쪽을 가리켜 보세요.') : '금빛 점과 화살표: 칠한 힘과 방향  /  고리: 힘을 받는 알갱이', 31, 84);
  ctx.fillStyle = inspecting && !blWet ? BL_GHOST_COLOR : BL_WET_COLOR;
  const bottom = inspecting ? (blWet ? '금빛: 방금 움직인 방향  /  점선 청록: 같은 자리의 본래 방향' : '보라 점선: 붓질 한 번의 예시  /  아직 흐름을 바꾸지 않아요') : (tool === 'erase' && !blWet ? '닦을 붓질이 없어요. 먼저 방향을 칠해 보세요.' : '붓질 밖에서는 제 띠로 서서히 돌아가요  ·  적용 전 미리보기');
  ctx.fillText(bottom, 31, 103);
  if (!inspecting && !blDrag && (tool === 'paint' || blWet)) {
    const label = tool === 'paint' ? '점선: 한 번 칠하면' : '점선: 한 번 닦으면';
    ctx.fillStyle = BL_GHOST_COLOR;
    ctx.fillText(label, Math.max(18, Math.min(width - 140, p.x + 13)), Math.max(135, Math.min(height - 16, p.y + (tool === 'erase' ? BL_WIPE : BL_PAINT) + 18)));
  }
}

function blOverlay(ctx) {
  const editing = blTool() === 'pace';
  const hovered = zpPoint && zpPick(zpPoint);
  const g = zpDrag?.g || hovered || zpSelected;
  blFocus(editing && !!(hovered || zpDrag));
  ctx.save();
  let speed = '';
  if (g && zpVisible(g)) {
    const t = flowTime + STEP;
    const ref = zpStep(g, t, 1);
    const next = zpStep(g, t);
    const factor = zpPace.get(g.zpId) ?? 1;
    blCircle(ctx, g.x, g.y, 6, BL_WET_COLOR, 0.95);
    const wraps = g.x + next.dx > width + EDGE || g.x + next.dx < -EDGE;
    if (!wraps) {
      blArrow(ctx, g.x, g.y, next.dx * ZP_SCALE, (next.y - g.y) * ZP_SCALE, BL_WET_COLOR, 0.86);
      if (editing) blCircle(ctx, g.x + next.dx * ZP_SCALE, g.y + (next.y - g.y) * ZP_SCALE, 3, BL_WET_COLOR, 0.9);
    }
    if (g.x + ref.dx <= width + EDGE && g.x + ref.dx >= -EDGE) {
      blArrow(ctx, g.x, g.y, ref.dx * ZP_SCALE, (ref.y - g.y) * ZP_SCALE, BL_GHOST_COLOR, 0.92, true);
    }
    let recent = '직전 걸음 기록 없음';
    if (g.count >= 2) {
      const i = (g.head + HISTORY_SIZE - 1) % HISTORY_SIZE;
      const dx = g.x - g.hx[i], dy = g.y - g.hy[i];
      blArrow(ctx, g.x - dx * ZP_SCALE, g.y - dy * ZP_SCALE, dx * ZP_SCALE, dy * ZP_SCALE, BL_BASE_COLOR, 0.78);
      recent = `방금 ${(Math.hypot(dx, dy) / STEP).toFixed(0)} px/초`;
    }
    speed = `알갱이 ${g.zpId + 1}  ·  ${recent}  ·  ${wraps ? '다음 걸음: 화면 건너편으로' : `다음 ${(Math.hypot(next.dx, next.y - g.y) / STEP).toFixed(0)} px/초`}  ·  걸음 ×${factor}`;
  } else if (g) {
    speed = `알갱이 ${g.zpId + 1}  ·  잠시 화면 밖을 지나고 있어요.`;
  }
  ctx.fillStyle = 'rgba(5, 15, 26, 0.92)';
  ctx.fillRect(18, 18, 528, 102);
  ctx.fillStyle = BL_BASE_COLOR;
  ctx.font = '12px sans-serif';
  ctx.fillText('함께 휘는 물살 / bank_bend', 31, 39);
  ctx.fillStyle = '#eff7fb';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(editing ? '한 점의 걸음 늘이기 · 적용 전 미리보기' : '한 점 따라보기 · 관찰만', 31, 61);
  ctx.font = '12px sans-serif';
  ctx.fillText(speed || '물결 위의 알갱이 한 점을 가리켜 보세요.', 31, 82);
  ctx.fillStyle = BL_BASE_COLOR;
  ctx.fillText('청록: 방금  /  보라 점선: 손질 없는 다음 걸음  /  금빛: 지금의 다음 걸음 (35배 확대)', 31, 103);
  ctx.restore();
}

function setup() {
  const surface = createCanvas(800, 800);
  pixelDensity(1);
  waterGround = drawingContext.createRadialGradient(382, 389, 30, 400, 400, 575);
  waterGround.addColorStop(0, '#0c2134');
  waterGround.addColorStop(0.53, '#081626');
  waterGround.addColorStop(1, '#030914');
  braid = new Braid();
  braid.grains.forEach((g, i) => { g.zpId = i; });
  flowTime = -MEMORY_SECONDS;
  for (let i = 0; i < MEMORY_STEPS; i++) stepWater();
  blInstall(surface.elt);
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
  if (window.lensV3?.overlay) blOverlay(ctx);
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
    const step = zpStep(grain, t);
    grain.x += step.dx;
    let wrapped = false;
    if (grain.x > width + EDGE) {
      grain.x -= width + 2 * EDGE;
      wrapped = true;
    } else if (grain.x < -EDGE) {
      grain.x += width + 2 * EDGE;
      wrapped = true;
    }
    grain.y = wrapped ? laneHeight(grain.lane, grain.x, t) + grain.offset : step.y;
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