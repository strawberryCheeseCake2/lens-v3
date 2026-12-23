
export const TAGS = ['temporal', 'spatial', 'stylistic', 'user-interaction'];
export const PRESET_COUNT = 2;

export const CANVAS = 'canvas';

export function emptyPlan() {
  return { title: '', concept: '', palette: { entities: [], behaviors: [] }, presets: [], canvas: canvasFrom(null) };
}

export function canvasFrom(preset) {
  return {
    id: CANVAS,
    name: 'Canvas',
    concept: preset?.concept || '',
    from: preset?.id || null,
    entities: structuredClone(preset?.entities || []),
    behaviors: structuredClone(preset?.behaviors || []),
  };
}

export function sameAssembly(a, b) {
  if (!a || !b) return false;
  const key = (x) => JSON.stringify([[...x.entities.map((e) => `${e.id}<${[...e.members].sort()}`)].sort(), [...x.behaviors.map((v) => `${v.id}>${[...v.targets].sort()}`)].sort()]);
  return key(a) === key(b);
}

function uniqueIdMaker(seen = new Set()) {
  return (id, fallback = 'node') => {
    const base = String(id || fallback).trim().replace(/\s+/g, '_') || fallback;
    let out = base;
    let i = 2;
    while (seen.has(out)) out = `${base}_${i++}`;
    seen.add(out);
    return out;
  };
}

function readDesign(raw, existing = { palette: { entities: [], behaviors: [] }, presets: [] }) {
  const uniq = uniqueIdMaker(new Set([...existing.palette.entities, ...existing.palette.behaviors].map((m) => m.id)));
  const idMap = new Map();
  const take = (m) => {
    const id = uniq(m.id);
    if (m.id != null && !idMap.has(m.id)) idMap.set(m.id, id);
    return id;
  };
  const added = {
    entities: (raw.palette?.entities || []).map((e) => ({ ...e, id: take(e) })),
    behaviors: (raw.palette?.behaviors || []).map((b) => ({ ...b, id: take(b), tags: b.tags || [] })),
  };
  const entities = [...existing.palette.entities, ...added.entities];
  const behaviors = [...existing.palette.behaviors, ...added.behaviors];
  const to = (id) => idMap.get(id) ?? id;
  const eIds = new Set(entities.map((e) => e.id));
  const bIds = new Set(behaviors.map((b) => b.id));
  const presetUniq = uniqueIdMaker(new Set(existing.presets.map((p) => p.id)));
  const offset = existing.presets.length;
  const presets = (raw.presets || []).map((p, i) => {
    const pe = dedupe((p.entities || []).map((e) => ({ ...e, id: to(e.id) })).filter((e) => eIds.has(e.id)));
    const inPreset = new Set(pe.map((e) => e.id));
    return {
      id: presetUniq(`preset_${offset + i + 1}`),
      name: p.name || `Preset ${offset + i + 1}`,
      concept: p.concept || '',
      entities: pe.map((e) => ({
        id: e.id,
        members: [...new Set((e.members || []).map(to))].filter((m) => inPreset.has(m) && m !== e.id),
      })),
      behaviors: dedupe((p.behaviors || []).map((b) => ({ ...b, id: to(b.id) })).filter((b) => bIds.has(b.id))).map((b) => ({
        id: b.id,
        targets: [...new Set((b.targets || []).map(to))].filter((t) => inPreset.has(t)),
      })),
    };
  });
  const all = [...existing.presets, ...presets];
  const collect = (e) => (all.some((p) => p.entities.some((x) => x.id === e.id && x.members.length)) ? { ...e, kind: 'collection' } : e);
  return { palette: { entities: entities.map(collect), behaviors }, presets };
}

export function normalizePlan(raw) {
  const { palette, presets } = readDesign(raw);
  if (!presets.length) presets.push(blankPreset());
  return { title: raw.title || '', concept: raw.concept || '', palette, presets, canvas: canvasFrom(presets[0]) };
}

export function addPresets(plan, raw) {
  const { palette, presets } = readDesign(raw, plan);
  return { plan: { ...plan, palette, presets: [...plan.presets, ...presets] }, added: presets };
}

export function designForMore(plan) {
  return {
    title: plan.title,
    concept: plan.concept,
    palette: { entities: plan.palette.entities.map(stripThumb), behaviors: plan.palette.behaviors.map(stripThumb) },
    presets: plan.presets,
  };
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((x) => (seen.has(x.id) ? false : seen.add(x.id)));
}

function blankPreset() {
  return { id: 'preset_1', name: 'Preset 1', concept: '', entities: [], behaviors: [] };
}

export function findMaterial(plan, id) {
  const entity = plan.palette.entities.find((e) => e.id === id);
  if (entity) return { item: entity, type: 'entity' };
  const behavior = plan.palette.behaviors.find((b) => b.id === id);
  if (behavior) return { item: behavior, type: 'behavior' };
  return null;
}

export function addPaletteMaterial(plan, type, item) {
  const key = type === 'entity' ? 'entities' : 'behaviors';
  return { ...plan, palette: { ...plan.palette, [key]: [...plan.palette[key], item] } };
}

export function revisePaletteMaterial(plan, original, type, result) {
  const key = type === 'entity' ? 'entities' : 'behaviors';
  const fields = type === 'entity' ? ['name', 'description', 'appearance'] : ['name', 'description', 'tags', 'mechanism'];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const items = plan.palette[key].map((item) => {
    if (item.id !== original.id) return item;
    const changed = fields.filter((field) => same(item[field], original[field]) && !same(item[field], result[field]));
    if (!changed.length) return item;
    const patch = Object.fromEntries(changed.map((field) => [field, result[field]]));
    return { ...item, ...patch, thumbnail_code: changed.some((field) => field !== 'name') ? null : item.thumbnail_code };
  });
  return { ...plan, palette: { ...plan.palette, [key]: items } };
}

export function presetHas(preset, id) {
  return !!preset && (preset.entities.some((e) => e.id === id) || preset.behaviors.some((b) => b.id === id));
}

export function resolvePreset(plan, preset) {
  if (!preset) return { title: plan.title, concept: plan.concept, entities: [], behaviors: [] };
  const eMap = new Map(plan.palette.entities.map((e) => [e.id, e]));
  const bMap = new Map(plan.palette.behaviors.map((b) => [b.id, b]));
  return {
    title: plan.title,
    concept: preset.concept || plan.concept,
    entities: preset.entities.filter((e) => eMap.has(e.id)).map((e) => ({ ...eMap.get(e.id), members: e.members })),
    behaviors: preset.behaviors.filter((b) => bMap.has(b.id)).map((b) => ({ ...bMap.get(b.id), targets: b.targets })),
  };
}

export function presetEntry(preset, id) {
  return preset?.entities.find((e) => e.id === id) || preset?.behaviors.find((b) => b.id === id) || null;
}

export function presetLinks(preset) {
  const links = [];
  for (const b of preset.behaviors) for (const t of b.targets) links.push(['t', b.id, t]);
  for (const e of preset.entities) for (const m of e.members) links.push(['m', m, e.id]);
  return links;
}

const stripThumb = ({ thumbnail_code, lenses, ...rest }) => rest;

export function structureForLLM(resolved) {
  return { title: resolved.title, concept: resolved.concept, entities: resolved.entities.map(stripThumb), behaviors: resolved.behaviors.map(stripThumb) };
}

export function designForLLM(plan) {
  return {
    title: plan.title,
    concept: plan.concept,
    palette: {
      entities: plan.palette.entities.map(stripThumb),
      behaviors: plan.palette.behaviors.map(stripThumb),
    },
    presets: plan.presets,
    canvas: plan.canvas,
  };
}

export function stripNode(node) {
  return stripThumb(node);
}

export function collectionMotion(graph, id) {
  const entities = new Map(graph.entities.map((entity) => [entity.id, entity]));
  if (entities.get(id)?.kind !== 'collection') return null;
  const members = new Set();
  const pending = [id];
  for (const member of pending) {
    if (members.has(member) || !entities.has(member)) continue;
    members.add(member);
    pending.push(...entities.get(member).members);
  }
  const behaviors = graph.behaviors.filter((behavior) => behavior.tags.includes('temporal') && behavior.targets.some((target) => members.has(target)));
  if (!behaviors.length) return null;
  return {
    entities: [...members].map((member) => stripThumb(entities.get(member))),
    behaviors: behaviors.map(stripThumb),
  };
}

export function allLinks(plan) {
  return [plan.canvas, ...plan.presets].filter(Boolean).flatMap(presetLinks);
}

export function addToPreset(plan, preset, id) {
  const found = findMaterial(plan, id);
  if (!found || presetHas(preset, id)) return preset;
  let next =
    found.type === 'entity'
      ? { ...preset, entities: [...preset.entities, { id, members: [] }] }
      : { ...preset, behaviors: [...preset.behaviors, { id, targets: [] }] };
  for (const [kind, from, to] of allLinks(plan)) {
    if (from !== id && to !== id) continue;
    if (!presetHas(next, from) || !presetHas(next, to)) continue;
    next = addLink(next, kind, from, to);
  }
  return next;
}

export function addLink(preset, kind, from, to) {
  if (kind === 't')
    return { ...preset, behaviors: preset.behaviors.map((b) => (b.id === from && !b.targets.includes(to) ? { ...b, targets: [...b.targets, to] } : b)) };
  return { ...preset, entities: preset.entities.map((e) => (e.id === to && !e.members.includes(from) ? { ...e, members: [...e.members, from] } : e)) };
}

export function removeLink(preset, kind, from, to) {
  if (kind === 't') return { ...preset, behaviors: preset.behaviors.map((b) => (b.id === from ? { ...b, targets: b.targets.filter((t) => t !== to) } : b)) };
  return { ...preset, entities: preset.entities.map((e) => (e.id === to ? { ...e, members: e.members.filter((m) => m !== from) } : e)) };
}

export function removeFromPreset(preset, ids) {
  const gone = new Set(ids);
  return {
    ...preset,
    entities: preset.entities.filter((e) => !gone.has(e.id)).map((e) => ({ ...e, members: e.members.filter((m) => !gone.has(m)) })),
    behaviors: preset.behaviors.filter((b) => !gone.has(b.id)).map((b) => ({ ...b, targets: b.targets.filter((t) => !gone.has(t)) })),
  };
}

export function autoLayout(graph) {
  const byId = new Map(graph.entities.map((e) => [e.id, e]));
  const depthCache = new Map();
  const depth = (id, stack = new Set()) => {
    if (depthCache.has(id)) return depthCache.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    const e = byId.get(id);
    const d = e?.members?.length ? 1 + Math.max(...e.members.map((m) => depth(m, stack))) : Number(e?.kind === 'collection');
    stack.delete(id);
    depthCache.set(id, d);
    return d;
  };
  const entityColumns = [];
  for (const e of graph.entities) (entityColumns[depth(e.id)] ||= []).push(e.id);
  const columns = [...entityColumns.filter(Boolean).reverse(), graph.behaviors.map((b) => b.id)];
  const SPACING_Y = 250;
  const SPACING_X = 330;
  const tallest = Math.max(1, ...columns.map((c) => c.length));
  const pos = {};
  columns.forEach((col, ci) => {
    const offset = ((tallest - col.length) * SPACING_Y) / 2;
    col.forEach((id, ri) => (pos[id] = { x: ci * SPACING_X, y: offset + ri * SPACING_Y }));
  });
  return pos;
}
