
export const COLORS = [
  { value: '#e5484d', name: 'red' },
  { value: '#0b7de0', name: 'blue' },
  { value: '#f5a623', name: 'yellow' },
  { value: '#1d1d1f', name: 'black' },
];
const colorName = (c) => COLORS.find((x) => x.value === c)?.name || c;

export function fitRect(W, H, w, h) {
  const s = Math.min(W / w, H / h);
  const cw = Math.floor(w * s);
  const ch = Math.floor(h * s);
  return { s: cw / w, x: (W - cw) / 2, y: (H - ch) / 2 };
}

export function drawMarks(ctx, marks, { label = false } = {}) {
  marks.forEach((m, i) => {
    ctx.save();
    ctx.strokeStyle = m.color;
    ctx.fillStyle = m.color;
    let at;
    if (m.kind === 'pen' && m.points.length) {
      ctx.lineWidth = m.w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(m.points[0][0], m.points[0][1]);
      for (const [x, y] of m.points.slice(1)) ctx.lineTo(x, y);
      if (m.points.length === 1) ctx.lineTo(m.points[0][0] + 0.01, m.points[0][1]);
      ctx.stroke();
      at = m.points[0];
    } else if (m.kind === 'text') {
      ctx.font = `600 ${m.size}px system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = m.size / 7;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.strokeText(m.text, m.x, m.y);
      ctx.fillText(m.text, m.x, m.y);
      at = [m.x, m.y];
    }
    if (label && at) {
      const r = Math.max(7, (m.w || m.size / 3 || 3) * 2.2);
      ctx.beginPath();
      ctx.arc(at[0] - r, at[1] - r, r, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, r / 5);
      ctx.strokeStyle = m.color;
      ctx.stroke();
      ctx.fillStyle = m.color;
      ctx.font = `700 ${Math.round(r * 1.3)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), at[0] - r, at[1] - r + 0.5);
    }
    ctx.restore();
  });
}

const r0 = (v) => Math.round(v);

export function describeMarks(marks, [w, h], hasFrame, on = 'the artwork') {
  const lines = [
    `The artist drew ${marks.length} mark(s) on ${on} (${w} × ${h} px, origin top-left, y down).`,
    hasFrame
      ? `Attached: image 1 is the current frame of ${on}; image 2 is the same frame with the marks, each numbered at its start.`
      : 'Attached: one image with the marks, numbered at their start, on a blank background (the frame could not be captured).',
  ];
  marks.forEach((m, i) => {
    const n = `${i + 1}. (${colorName(m.color)})`;
    if (m.kind === 'text') return lines.push(`${n} note at (${r0(m.x)}, ${r0(m.y)}): "${m.text}"`);
    const xs = m.points.map((p) => p[0]);
    const ys = m.points.map((p) => p[1]);
    const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const diag = Math.hypot(box[1] - box[0], box[3] - box[2]);
    const [sx, sy] = m.points[0];
    const [ex, ey] = m.points[m.points.length - 1];
    const span = `x ${r0(box[0])}–${r0(box[1])}, y ${r0(box[2])}–${r0(box[3])}`;
    if (diag < Math.max(w, h) * 0.015) lines.push(`${n} dot at (${r0(sx)}, ${r0(sy)})`);
    else if (Math.hypot(ex - sx, ey - sy) < diag * 0.25) lines.push(`${n} closed loop enclosing ${span} (center ${r0((box[0] + box[1]) / 2)}, ${r0((box[2] + box[3]) / 2)})`);
    else lines.push(`${n} stroke from (${r0(sx)}, ${r0(sy)}) to (${r0(ex)}, ${r0(ey)}), covering ${span}`);
  });
  return lines.join('\n');
}

const loadImage = (url) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not read the frame image'));
    img.src = url;
  });

export async function buildAnnotation(snap, marks, size, on = 'the artwork') {
  const [w, h] = size;
  const k = Math.min(1, 1024 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const ctx = canvas.getContext('2d');
  let frame = null;
  try {
    if (snap?.error || !snap?.url) throw new Error(snap?.error || 'no frame');
    const img = await loadImage(snap.url);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    frame = canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    ctx.fillStyle = '#f4f3ef';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (!marks.length) return frame ? { size: [w, h], marks, notes: `Attached: the current frame of ${on}.`, images: [frame] } : null;
  ctx.save();
  ctx.scale(k, k);
  drawMarks(ctx, marks, { label: true });
  ctx.restore();
  const marked = canvas.toDataURL('image/jpeg', 0.85);
  return { size: [w, h], marks, notes: describeMarks(marks, size, !!frame, on), images: frame ? [frame, marked] : [marked] };
}
