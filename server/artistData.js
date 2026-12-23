import { parse } from '@babel/parser';
import { assembleLens } from './lensAssemble.js';

export function resolveArtistData(text, state) {
  if (typeof text !== 'string' || !text.trim()) return text;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  const at = (path) => String(path).split('.').filter(Boolean).reduce((v, k) => (v == null ? undefined : v[k]), state && typeof state === 'object' ? state : undefined);
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const keys = Object.keys(v);
      if (keys.length === 1 && keys[0] === '$state') return at(v.$state) ?? null;
      return Object.fromEntries(keys.map((k) => [k, walk(v[k])]));
    }
    return v;
  };
  return JSON.stringify(walk(data));
}

export function artistDataMap(structure, out) {
  const map = {};
  for (const n of [...(structure?.entities || []), ...(structure?.behaviors || [])]) if (n.artist_data) map[n.id] = n.artist_data;
  for (const n of [...(out.updates || []), ...(out.additions || [])]) {
    if (n.artist_data == null) continue;
    if (n.artist_data === '') delete map[n.id];
    else map[n.id] = n.artist_data;
  }
  for (const id of out.removals || []) delete map[id];
  return map;
}

export function artistDataDeclaration(map, comment = true) {
  const lines = Object.entries(map).map(([id, text]) => {
    let json;
    try {
      json = JSON.stringify(JSON.parse(text));
    } catch {
      json = JSON.stringify(text);
    }
    return `  ${JSON.stringify(id)}: ${json},`;
  });
  const decl = `const ARTIST_DATA = {\n${lines.join('\n')}\n};`;
  return comment ? `// Hand-made data from lenses, by node id (artist_data).\n${decl}` : decl;
}

export function withArtistData(code, map) {
  const uses = /\bARTIST_DATA\b/.test(code);
  if (!uses && !Object.keys(map).length) return code;
  const declared = parse(code, { sourceType: 'script', allowReturnOutsideFunction: true }).program.body.some(
    (n) => n.type === 'VariableDeclaration' && n.declarations.some((d) => d.id?.name === 'ARTIST_DATA')
  );
  return declared ? assembleLens(code, [{ target: 'ARTIST_DATA', code: artistDataDeclaration(map, false) }]) : `${artistDataDeclaration(map)}\n\n${code}`;
}

export function finishApply(out, vars) {
  let state = vars.state;
  if (typeof state === 'string') {
    try {
      state = JSON.parse(state);
    } catch {
      state = null;
    }
  }
  if (!state || typeof state !== 'object') state = null;
  const fix = (n) => (n.artist_data ? { ...n, artist_data: resolveArtistData(n.artist_data, state) } : n);
  const next = { ...out, updates: (out.updates || []).map(fix), additions: (out.additions || []).map(fix) };
  const code = assembleLens(vars.code, next.edits, next.added_code);
  return { ...next, code: withArtistData(code, artistDataMap(vars.structure, next)) };
}
