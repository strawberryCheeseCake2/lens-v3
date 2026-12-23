import fs from 'node:fs';
import path from 'node:path';

const cache = new Map();

function summarize(file, entry) {
  const vars = entry.input_vars || {};
  return {
    file,
    task: entry.task,
    timestamp: entry.timestamp,
    duration_ms: entry.duration_ms,
    ok: !entry.error && entry.output != null,
    error: entry.error || null,
    cancelled: !!entry.cancelled,
    prompt: typeof vars.prompt === 'string' ? vars.prompt.slice(0, 300) : '',
    title: entry.output?.title || null,
    label: entry.app_meta?.label || null,
    restorable: !!entry.app_state?.plan?.canvas,
  };
}

export function listLogs(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const out = [];
  for (const file of files) {
    const full = path.join(dir, file);
    const { mtimeMs } = fs.statSync(full);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) {
      out.push(hit.summary);
      continue;
    }
    let summary;
    try {
      summary = summarize(file, JSON.parse(fs.readFileSync(full, 'utf8')));
    } catch (e) {
      summary = { file, task: '?', timestamp: null, ok: false, error: `unreadable: ${e.message}` };
    }
    cache.set(file, { mtimeMs, summary });
    out.push(summary);
  }
  return out.sort((a, b) => (b.timestamp || b.file).localeCompare(a.timestamp || a.file));
}

function logPath(dir, file) {
  if (!/^[\w.-]+\.json$/.test(file) || file.includes('..')) {
    const err = new Error('bad log name');
    err.status = 404;
    throw err;
  }
  return path.join(dir, file);
}

export function readLog(dir, file) {
  const { system, user, raw_response, ...entry } = JSON.parse(fs.readFileSync(logPath(dir, file), 'utf8'));
  return { file, ...entry };
}

export function deleteLog(dir, file) {
  fs.unlinkSync(logPath(dir, file));
  cache.delete(file);
  return { file, deleted: true };
}
