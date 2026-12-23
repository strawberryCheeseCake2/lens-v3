import { removeFromPreset } from './structure.js';

const MAX_SVG = 8000;

export function svgDataUrl(value) {
  if (typeof value !== 'string') return '';
  let svg = value.trim();
  if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>$/i.test(svg) || svg.length > MAX_SVG) return '';
  if (/<script|<foreignObject|\son\w+\s*=|(?:href|src)\s*=\s*(?!["']?#)/i.test(svg)) return '';
  if (!/\sxmlns=/.test(svg.slice(0, svg.indexOf('>')))) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function cardIds(card, knownIds) {
  return new Set([...knownIds, ...(card?.new_nodes || []).map((n) => n.id)]);
}

function knownTools(tools, known) {
  return (tools || []).map((t) => ({ ...t, node_ids: known(t.node_ids) }));
}

export function zoomLevel(result, knownIds) {
  const known = (ids) => [...new Set((ids || []).filter((id) => knownIds.has(id)))];
  const list = (result.options || []).map((o) => ({
    name: o.name || 'Option',
    summary: o.summary || '',
    ...(o.mechanism ? { mechanism: o.mechanism } : {}),
    node_ids: known(o.node_ids),
    inspect: o.inspect || null,
    tools: knownTools(o.tools, known),
    thumbnail: o.thumbnail || '',
  }));
  const suggested = Math.min(Math.max(0, Math.round(Number(result.start) || 0)), Math.max(0, list.length - 1));
  return { list, suggested, ...(result.comparison ? { comparison: result.comparison } : {}) };
}

export function newZoom(result, { id, query, base, from, origin = null, knownIds, annotation = null }) {
  return {
    id: id || Math.random().toString(36).slice(2),
    query,
    origin,
    from: from ?? null,
    annotation,
    options: { '': zoomLevel(result, knownIds) },
    current: null,
    base,
    built: {},
  };
}

export const zoomParent = (key) => key.split('.').slice(0, -1).join('.');
export function zoomOption(z, key) {
  if (!z || key == null || key === '') return null;
  return z.options[zoomParent(key)]?.list[Number(key.split('.').pop())] || null;
}
export function zoomKeys(key) {
  if (!key) return [];
  const parts = key.split('.');
  return parts.map((_, i) => parts.slice(0, i + 1).join('.'));
}

export const isTargetShown = (z) => !!z && zoomKeys(z.current).length === 1;

const ZOOM_HISTORY = 8;
export function stashZoom(b) {
  const { zoom, ...rest } = b;
  if (!zoom) return b;
  return { ...rest, zoomHistory: [zoom, ...(b.zoomHistory || []).filter((z) => z.id !== zoom.id)].slice(0, ZOOM_HISTORY) };
}
export function revisitZoom(b, id) {
  const z = (b.zoomHistory || []).find((x) => x.id === id);
  if (!z) return b;
  const s = stashZoom(b);
  return { ...s, zoom: z, zoomHistory: s.zoomHistory.filter((x) => x.id !== id) };
}
export function forgetZoom(b, id) {
  return { ...b, zoomHistory: (b.zoomHistory || []).filter((x) => x.id !== id) };
}
export function updateZoom(b, id, fn) {
  if (b.zoom?.id === id) return { ...b, zoom: fn(b.zoom) };
  if (b.zoomHistory?.some((z) => z.id === id)) return { ...b, zoomHistory: b.zoomHistory.map((z) => (z.id === id ? fn(z) : z)) };
  return b;
}

export function commitZoom(b, zoomId, program) {
  const z = b.zoom;
  if (!z || z.id !== zoomId) return b;
  const keep = ({ prev: _q, editOptions: _f, ...p }) => p;
  const s = stashZoom(b);
  const origin = z.origin && s.zoomHistory.find((h) => h.id === z.origin.zoomId);
  if (origin) {
    const key = z.origin.key;
    const old = origin.built[key];
    const updated = { ...origin, current: key, built: { ...origin.built, [key]: { ...program, ...(old ? { prev: keep(old) } : {}) } } };
    return { ...s, zoom: updated, zoomHistory: s.zoomHistory.filter((h) => h.id !== origin.id) };
  }
  return { ...program, ...(s.code ? { prev: keep(s) } : {}), zoomHistory: s.zoomHistory };
}

export function shownProgram(built) {
  if (!built) return null;
  const z = built.zoom;
  if (!z) return built;
  if (z.current == null) return z.source === 'artwork' ? null : { code: z.base.code, explanation: '', base: true };
  return z.built[z.current] || null;
}

export function newEditOptions(result, vars) {
  const options = (result.options || []).map((o) => ({ name: o.name || 'Option', summary: o.summary || '', change: o.change || '', thumbnail: o.thumbnail || '' }));
  const start = Math.min(Math.max(0, Math.round(Number(result.start) || 0)), Math.max(0, options.length - 1));
  return { id: Math.random().toString(36).slice(2), vars, options, suggested: start, picked: null };
}

export function shownCardForLLM(card, built) {
  const z = built?.zoom;
  if (!z || z.current == null) return cardForLLM(card);
  const choices = zoomKeys(z.current).map((k) => zoomOption(z, k)?.name);
  return { ...cardForLLM(card), zoom: { query: z.query, choices, option: zoomOption(z, z.current) } };
}

export function updateBuilt(session, index, fn) {
  const b = session?.built?.[index];
  if (!b) return session;
  return { ...session, built: { ...session.built, [index]: fn(b) } };
}

export function newInspectionSession(presetId, concern, result, { code, knownIds, annotation = null, id }) {
  const zoom = {
    ...newZoom(result, { id, query: concern, base: { code, state: null }, knownIds, annotation }),
    source: 'artwork',
  };
  const card = { title: concern, summary: '', node_ids: [], tools: [] };
  return { presetId, concern, annotation, cards: [card], built: { 0: { zoom } }, active: 0 };
}

export function lensForArtwork(session, code) {
  if (!session || !code) return null;
  if (session.saved) return session;
  const root = Object.values(session.built || {})
    .flatMap((built) => [built.zoom, ...(built.zoomHistory || [])])
    .find((zoom) => zoom?.source === 'artwork');
  return root && root.base?.code !== code ? null : session;
}

export function cardForLLM(card) {
  const { thumbnail, ...rest } = card;
  return rest;
}

export function applyLensResult(plan, result, saved = null) {
  const used = new Set([...plan.palette.entities, ...plan.palette.behaviors].map((m) => m.id));
  const typeOf = new Map([...plan.palette.entities.map((e) => [e.id, 'entity']), ...plan.palette.behaviors.map((b) => [b.id, 'behavior'])]);

  const idMap = {};
  const additions = [];
  for (const a of result.additions || []) {
    const base = String(a.id || a.type).trim().replace(/\W+/g, '_') || a.type;
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}_${i}`;
    used.add(id);
    idMap[a.id] = id;
    typeOf.set(id, a.type);
    const common = { id, name: a.name || id, description: a.description || '', thumbnail_code: '' };
    if (a.artist_data) common.artist_data = a.artist_data;
    additions.push(
      a.type === 'entity'
        ? { type: 'entity', item: { ...common, kind: a.kind || 'primitive', appearance: a.appearance || '' } }
        : { type: 'behavior', item: { ...common, tags: a.tags || [], mechanism: a.mechanism || '' } }
    );
  }
  const resolveId = (id) => idMap[id] || id;

  const patches = new Map();
  for (const u of result.updates || []) {
    const type = typeOf.get(u.id);
    if (!type || idMap[u.id]) continue;
    const patch = {};
    const take = (k) => {
      if (u[k] != null) patch[k] = u[k];
    };
    ['name', 'description', 'artist_data'].forEach(take);
    if (type === 'entity') ['appearance', 'kind'].forEach(take);
    else ['mechanism', 'tags'].forEach(take);
    if (Object.keys(patch).length) patches.set(u.id, { type, patch: { ...(patches.get(u.id)?.patch || {}), ...patch } });
  }

  const forkOf = {};
  const forks = [];
  const current = plan.canvas;
  for (const [id, { type, patch }] of patches) {
    const base = findPaletteItem(plan, type, id);
    const entry = current?.[type === 'entity' ? 'entities' : 'behaviors'].find((x) => x.id === id);
    if (!base || !entry) continue;
    const root = base.forked_from || id;
    let fid = `${root}_fork`;
    let n = 1;
    for (let i = 2; used.has(fid); i++) (fid = `${root}_fork${i}`), (n = i);
    used.add(fid);
    const item = { ...base, ...patch, id: fid, forked_from: root };
    item.name = `${String(item.name || root).replace(/\s*\(\d+\)$/, '')} (${n})`;
    if (item.artist_data === '') delete item.artist_data;
    delete item.lenses;
    forkOf[id] = fid;
    forks.push({ type, item, inherited: lensesOf(base) });
  }
  const lens = saved ? mapSavedLens(saved, forkOf) : null;
  for (const f of forks) {
    const lenses = [...(lens ? [lens] : []), ...f.inherited.map((l) => mapSavedLens(l, forkOf))];
    delete f.inherited;
    if (lenses.length) f.item.lenses = lenses;
  }
  const forkId = (id) => forkOf[id] || id;

  let palette = {
    ...plan.palette,
    entities: [...plan.palette.entities, ...[...forks, ...additions].filter((a) => a.type === 'entity').map((a) => a.item)],
    behaviors: [...plan.palette.behaviors, ...[...forks, ...additions].filter((a) => a.type === 'behavior').map((a) => a.item)],
  };
  let next = {
    ...current,
    entities: [...current.entities, ...additions.filter((a) => a.type === 'entity' && !current.entities.some((e) => e.id === a.item.id)).map((a) => ({ id: a.item.id, members: [] }))],
    behaviors: [...current.behaviors, ...additions.filter((a) => a.type === 'behavior').map((a) => ({ id: a.item.id, targets: [] }))],
  };
  next = {
    ...next,
    entities: next.entities.map((e) => ({ ...e, id: forkId(e.id), members: e.members.map(forkId) })),
    behaviors: next.behaviors.map((b) => ({ ...b, id: forkId(b.id), targets: b.targets.map(forkId) })),
  };
  const removals = (result.removals || []).map((x) => forkId(resolveId(x))).filter((id) => !additions.some((a) => a.item.id === id));
  if (removals.length) next = removeFromPreset(next, removals);

  const inPreset = new Set(next.entities.map((e) => e.id));
  const linkOf = new Map((result.links || []).map((l) => [forkId(resolveId(l.id)), [...new Set((l.linked || []).map((x) => forkId(resolveId(x))))]]));
  next = {
    ...next,
    entities: next.entities.map((e) => (linkOf.has(e.id) ? { ...e, members: linkOf.get(e.id).filter((m) => inPreset.has(m) && m !== e.id) } : e)),
    behaviors: next.behaviors.map((b) => (linkOf.has(b.id) ? { ...b, targets: linkOf.get(b.id).filter((t) => inPreset.has(t)) } : b)),
  };

  const grouped = new Set(next.entities.filter((e) => e.members.length).map((e) => e.id));
  palette = { ...palette, entities: palette.entities.map((e) => (grouped.has(e.id) && e.kind !== 'collection' ? { ...e, kind: 'collection' } : e)) };

  const changed = [...[...patches.keys()].map(forkId), ...additions.map((a) => a.item.id)];
  return { plan: { ...plan, palette, canvas: next }, changed, idMap, forkOf };
}

export function savedLensOf(session, index, state) {
  const card = session?.cards?.[index];
  const built = session?.built?.[index];
  if (!card || !shownProgram(built)) return null;
  const strip = ({ prev, editOptions, ...p }) => p;
  const stripZoom = (z) => ({ ...z, built: Object.fromEntries(Object.entries(z.built || {}).map(([k, p]) => [k, strip(p)])) });
  const prog = strip(built);
  if (prog.zoom) prog.zoom = stripZoom(prog.zoom);
  if (prog.zoomHistory) prog.zoomHistory = prog.zoomHistory.map(stripZoom);
  const z = built.zoom;
  const shown = z && z.current != null ? zoomKeys(z.current).map((k) => zoomOption(z, k)?.name).filter(Boolean).join(' › ') : '';
  return { concern: session.concern || '', card, program: prog, shown, state: state ?? null, saved_at: new Date().toISOString() };
}

export function lensesOf(item) {
  return item?.lenses || [];
}

export function withoutLens(item, index) {
  const lenses = lensesOf(item).filter((_, i) => i !== index);
  return { lenses: lenses.length ? lenses : undefined };
}

function mapSavedLens(saved, map) {
  const m = (ids) => (ids || []).map((id) => map[id] || id);
  const mapCard = (c) => (c ? { ...c, node_ids: m(c.node_ids), tools: (c.tools || []).map((t) => ({ ...t, node_ids: m(t.node_ids) })) } : c);
  const mapProg = (p) => (p ? { ...p, code: renameNodeMarks(p.code, map) } : p);
  const mapZoom = (z) => ({
    ...z,
    base: z.base && { ...z.base, code: renameNodeMarks(z.base.code, map) },
    options: Object.fromEntries(Object.entries(z.options || {}).map(([k, o]) => [k, { ...o, list: (o.list || []).map(mapCard) }])),
    built: Object.fromEntries(Object.entries(z.built || {}).map(([k, p]) => [k, mapProg(p)])),
  });
  const program = mapProg(saved.program);
  if (program.zoom) program.zoom = mapZoom(program.zoom);
  if (program.zoomHistory) program.zoomHistory = program.zoomHistory.map(mapZoom);
  return { ...saved, card: mapCard(saved.card), program, id_map: { ...(saved.id_map || {}), ...map } };
}

export function sessionFromSaved(presetId, lens) {
  return { presetId, concern: lens.concern, annotation: null, cards: [lens.card], built: { 0: { ...lens.program } }, active: 0, saved: true, id_map: lens.id_map || {} };
}

function findPaletteItem(plan, type, id) {
  return plan.palette[type === 'entity' ? 'entities' : 'behaviors'].find((m) => m.id === id);
}

export function renameNodeMarks(code, map) {
  const ids = Object.keys(map || {}).filter((k) => map[k] && map[k] !== k);
  if (!code || !ids.length) return code;
  const to = (id) => map[id] || id;
  let out = code.replace(/\[([A-Za-z0-9_\-]+)\]/g, (m, id) => (map[id] ? `[${map[id]}]` : m));
  out = out.replace(/\bARTIST_DATA\.([A-Za-z_$][\w$]*)/g, (m, id) => `ARTIST_DATA.${to(id)}`);
  out = out.replace(/\bARTIST_DATA\[\s*(["'])([\w-]+)\1\s*\]/g, (m, q, id) => `ARTIST_DATA[${q}${to(id)}${q}]`);
  out = out.replace(/(const ARTIST_DATA = \{\n)([\s\S]*?)(\n\};)/, (m, a, body, b) => a + body.replace(/^ {2}"([\w-]+)":/gm, (x, id) => `  "${to(id)}":`) + b);
  return out;
}
