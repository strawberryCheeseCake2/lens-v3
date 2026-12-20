// Lens: pure helpers shared by the app and by history restore.
//
// lens session = { presetId, concern, annotation, analysis, cards, built: { [cardIndex]: { code, explanation, zoom?, zoomHistory? } }, active }
// zoom (semantic zoom of a built lens) = { id, mode, query, axis, aspects, from, options, current, base: { code, state }, built: { [key]: { code, explanation } } }
//   mode: 'explore' (lens_zoom: options are alternatives for one aspect, any depth) or 'debug' (lens_debug: no axis; level 1
//   is Target cards, level 2 Change cards under the Target picked); the artist picks it when zooming.
//   A tree of choices, coarsest first, laid out one level at a time. A key names one option by its path of indices ('2' = option 2
//   of the coarsest level, '2.0' = option 0 of the level opened under it). options: { [parent key, '' for the coarsest]: { list, suggested, comparison? } },
//   each option { name, summary, mechanism?, node_ids, inspect, tools, thumbnail }.
//   inspectionMode (debug zooms): 'debug' or 'exploration', chosen before Inspect; it shapes both the Target and the Change rows.
//   current: the key picked (null until the artist picks one; then the base program is shown). from: the card shown when zooming (as the model saw it).
//   base: the program zoomed from and what the artist had set in it (capture() JSON text or null). An option is built as edits to the program
//   of the choice above it, or to base.code. `source: 'artwork'` starts from the plain sketch and builds every card directly on it.
// annotation = the artist's marks on the artwork with the concern, or null (see src/annotate.js)
// card = { title, summary, node_ids, new_nodes: [{ type, id, name, summary }], new_links: [{ kind, from, to }],
//          target: { name, shows } (shown read-only as the Inspect tool),
//          tools: [{ name, interaction, gesture, effect, node_ids }], thumbnail }   interaction: sketch | demonstration | direct manipulation   new_nodes: what the card would add (ghosts until applied)
import { removeFromPreset } from './structure.js';

const MAX_SVG = 8000;

// Thumbnails are shown through <img>, where SVG cannot run scripts; still keep only plain, self-contained markup.
export function svgDataUrl(value) {
  if (typeof value !== 'string') return '';
  let svg = value.trim();
  if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>$/i.test(svg) || svg.length > MAX_SVG) return '';
  if (/<script|<foreignObject|\son\w+\s*=|(?:href|src)\s*=\s*(?!["']?#)/i.test(svg)) return '';
  if (!/\sxmlns=/.test(svg.slice(0, svg.indexOf('>')))) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Keeps only node ids that exist in the structure the cards were made for, or that the card itself proposes.
export function normalizeCards(result, knownIds) {
  return {
    analysis: result.analysis || '',
    cards: (result.cards || []).map((c) => {
      const proposed = newNodesOf(c, knownIds);
      const ids = new Set([...knownIds, ...proposed.new_nodes.map((n) => n.id)]);
      const known = (list) => [...new Set((list || []).filter((id) => ids.has(id)))];
      return {
        title: c.title || 'Untitled lens',
        summary: c.summary || '',
        node_ids: known(c.node_ids),
        ...proposed,
        target: c.target || null,
        tools: knownTools(c.tools, known),
        thumbnail: c.thumbnail || '',
      };
    }),
  };
}

// The nodes a card would add (shown as ghosts until applied): new ids only, links that touch one of them.
function newNodesOf(card, knownIds) {
  const new_nodes = [];
  const seen = new Set();
  for (const n of card.new_nodes || []) {
    const id = String(n.id || '').trim().replace(/\W+/g, '_');
    if (!id || knownIds.has(id) || seen.has(id) || !['entity', 'behavior'].includes(n.type)) continue;
    seen.add(id);
    new_nodes.push({ type: n.type, id, name: n.name || id, summary: n.summary || '' });
  }
  const ok = (id) => knownIds.has(id) || seen.has(id);
  const new_links = (card.new_links || []).filter((l) => ['target', 'member'].includes(l.kind) && l.from !== l.to && ok(l.from) && ok(l.to) && (seen.has(l.from) || seen.has(l.to)));
  return { new_nodes, new_links: new_links.map(({ kind, from, to }) => ({ kind, from, to })) };
}

// Ids a card's lens may name: the structure's and the card's proposed nodes.
export function cardIds(card, knownIds) {
  return new Set([...knownIds, ...(card?.new_nodes || []).map((n) => n.id)]);
}

function knownTools(tools, known) {
  return (tools || []).map((t) => ({ ...t, node_ids: known(t.node_ids) }));
}

// The options of one zoom level, as returned by lens_zoom.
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

// annotation: the marks drawn on the lens with the zoom query (src/annotate.js), or null.
export function newZoom(result, { id, mode = 'explore', query, base, from, knownIds, annotation = null }) {
  const level = zoomLevel(result, knownIds);
  // A vague query comes back as aspects to choose from instead of options; picking one zooms again on it.
  const aspects = level.list.length ? [] : (result.aspects || []).filter((a) => a?.axis).map((a) => ({ axis: a.axis, summary: a.summary || '', thumbnail: a.thumbnail || '' }));
  return {
    id: id || Math.random().toString(36).slice(2),
    mode,
    query,
    ...(mode === 'explore' ? { axis: result.axis || query || '' } : {}),
    aspects,
    from: from ?? null,
    annotation,
    options: aspects.length ? {} : { '': level },
    current: null,
    base,
    built: {},
  };
}

export const zoomParent = (key) => key.split('.').slice(0, -1).join('.');
// The option a key names, or null.
export function zoomOption(z, key) {
  if (!z || key == null || key === '') return null;
  return z.options[zoomParent(key)]?.list[Number(key.split('.').pop())] || null;
}
// The keys from the coarsest level down to key: '2.0.1' → ['2', '2.0', '2.0.1'].
export function zoomKeys(key) {
  if (!key) return [];
  const parts = key.split('.');
  return parts.map((_, i) => parts.slice(0, i + 1).join('.'));
}

// A debug zoom's inspection mode. A Debug zoom opened on a lens has none and diagnoses, as Debug does.
export const inspectionModeOf = (zoom) => (zoom?.mode === 'debug' ? zoom.inspectionMode ?? 'debug' : null);
// Debug cards share the pre-experiment program. Explore refines the nearest built choice above it.
export function zoomBaseFor(z, key) {
  const above = z.mode !== 'debug' && zoomKeys(zoomParent(key)).reverse().find((k) => z.built[k]);
  return above ? { code: z.built[above].code, state: z.built[above].startState ?? null, key: above } : { code: z.base.code, state: z.base.state, key: null };
}

export const isTargetShown = (z) => z?.mode === 'debug' && zoomKeys(z.current).length === 1;

// Zooms left are kept on the built card (zoomHistory, most recent first) so they can be revisited as they were.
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
// Applies fn to the zoom with this id, whether it is the one shown or a past one.
export function updateZoom(b, id, fn) {
  if (b.zoom?.id === id) return { ...b, zoom: fn(b.zoom) };
  if (b.zoomHistory?.some((z) => z.id === id)) return { ...b, zoomHistory: b.zoomHistory.map((z) => (z.id === id ? fn(z) : z)) };
  return b;
}

// The program shown for a built card: the card's own lens; when zoomed, the picked level's (null while it is being built),
// or, before any level is picked, the program zoomed from (marked `base`).
export function shownProgram(built) {
  if (!built) return null;
  const z = built.zoom;
  if (!z) return built;
  if (z.current == null) return z.source === 'artwork' ? null : { code: z.base.code, explanation: '', base: true };
  return z.built[z.current] || null;
}

// Options for changing the tools of a program, laid out before any is built (lens_edit_options).
// vars: what the options were asked with, reused to build the one picked; suggested: the recommended option; picked: the one being built.
export function newEditOptions(result, vars) {
  const options = (result.options || []).map((o) => ({ name: o.name || 'Option', summary: o.summary || '', change: o.change || '', thumbnail: o.thumbnail || '' }));
  const start = Math.min(Math.max(0, Math.round(Number(result.start) || 0)), Math.max(0, options.length - 1));
  return { id: Math.random().toString(36).slice(2), vars, options, suggested: start, picked: null };
}

// What the model sees of the lens currently shown: the card, plus the zoom level when zoomed.
export function shownCardForLLM(card, built) {
  const z = built?.zoom;
  if (!z || z.current == null) return cardForLLM(card);
  const choices = zoomKeys(z.current).map((k) => zoomOption(z, k)?.name);
  return { ...cardForLLM(card), zoom: { axis: z.axis, choices, option: zoomOption(z, z.current) } };
}

// Returns the session with built[index] replaced by fn(built[index]) (unchanged when there is none).
export function updateBuilt(session, index, fn) {
  const b = session?.built?.[index];
  if (!b) return session;
  return { ...session, built: { ...session.built, [index]: fn(b) } };
}

export function newLensSession(presetId, concern, ideas, annotation = null) {
  return { presetId, concern, annotation, analysis: ideas.analysis, cards: ideas.cards, built: {}, active: null };
}

// The main Inspect flow shares the zoom tree and the existing saved-lens format.
export function newInspectionSession(presetId, concern, result, { code, knownIds, annotation = null, id, inspectionMode }) {
  const zoom = {
    ...newZoom(result, { id, mode: 'debug', query: concern, base: { code, state: null }, knownIds, annotation }),
    source: 'artwork',
    inspectionMode,
  };
  const card = { title: concern, summary: '', node_ids: [], tools: [] };
  return { ...newLensSession(presetId, concern, { analysis: '', cards: [card] }, annotation), built: { 0: { zoom } }, active: 0 };
}

// Older app snapshots may still pair an inspection with a subsequently generated artwork.
export function lensForArtwork(session, code) {
  if (!session || !code) return null;
  if (session.saved) return session;
  const root = Object.values(session.built || {})
    .flatMap((built) => [built.zoom, ...(built.zoomHistory || [])])
    .find((zoom) => zoom?.source === 'artwork');
  return root && root.base?.code !== code ? null : session;
}

// What the model sees of a card when building or applying it.
export function cardForLLM(card) {
  const { thumbnail, ...rest } = card;
  return rest;
}

// Applies a lens_apply result to the canvas: each changed node is forked into a new palette node that replaces it on
// the canvas; the original stays in the palette unchanged.
// Returns { plan, changed: [ids whose content changed or are new], idMap: { modelId: finalId }, forkOf: { id: forkId } }.
export function applyLensResult(plan, result, saved = null) {
  const used = new Set([...plan.palette.entities, ...plan.palette.behaviors, ...plan.palette.alternatives].map((m) => m.id));
  const typeOf = new Map([...plan.palette.entities.map((e) => [e.id, 'entity']), ...plan.palette.behaviors.map((b) => [b.id, 'behavior'])]);

  // New materials get ids that do not collide with anything in the palette.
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

  // Content changes per existing material, only the fields that apply to its type.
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

  // Each changed node becomes a new palette node (its content plus the change); the original stays in the
  // palette as it was, and the canvas uses the fork in its place, with the same links.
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
    // The fork's number, as in its id, after the name (without the number of the fork it came from).
    item.name = `${String(item.name || root).replace(/\s*\(\d+\)$/, '')} (${n})`;
    if (item.artist_data === '') delete item.artist_data;
    delete item.lenses;
    forkOf[id] = fid;
    forks.push({ type, item, inherited: lensesOf(base) });
  }
  // Every fork keeps the lens it came from, newest first, after the lenses of the node it was forked from,
  // so the tools of each can be opened again.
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

  // Links: complete new member / target lists, only to entities on the canvas.
  const inPreset = new Set(next.entities.map((e) => e.id));
  const linkOf = new Map((result.links || []).map((l) => [forkId(resolveId(l.id)), [...new Set((l.linked || []).map((x) => forkId(resolveId(x))))]]));
  next = {
    ...next,
    entities: next.entities.map((e) => (linkOf.has(e.id) ? { ...e, members: linkOf.get(e.id).filter((m) => inPreset.has(m) && m !== e.id) } : e)),
    behaviors: next.behaviors.map((b) => (linkOf.has(b.id) ? { ...b, targets: linkOf.get(b.id).filter((t) => inPreset.has(t)) } : b)),
  };

  // An entity that now has members is a collection.
  const grouped = new Set(next.entities.filter((e) => e.members.length).map((e) => e.id));
  palette = { ...palette, entities: palette.entities.map((e) => (grouped.has(e.id) && e.kind !== 'collection' ? { ...e, kind: 'collection' } : e)) };

  const changed = [...[...patches.keys()].map(forkId), ...additions.map((a) => a.item.id)];
  return { plan: { ...plan, palette, canvas: next }, changed, idMap, forkOf };
}

// The lens an apply came from, as a fork keeps it: the card and its own program, with its zoom tree (every option laid
// out or built, the one shown when it was applied, and past zooms), so the main lens and its zooms open again as they were.
// `shown` names the zoom choices that were shown ("A › B"), '' for the main lens. Edit options and undo are left out.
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

// The lenses saved with a node, newest first.
export function lensesOf(item) {
  return item?.lenses || [];
}

// A patch for the node that removes its saved lens at `index`.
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

// A lens session that opens a fork's saved lens, built and active, with its zooms (at the choice that was shown).
export function sessionFromSaved(presetId, lens) {
  return { presetId, concern: lens.concern, annotation: null, analysis: '', cards: [lens.card], built: { 0: { ...lens.program } }, active: 0, saved: true, id_map: lens.id_map || {} };
}

function findPaletteItem(plan, type, id) {
  return plan.palette[type === 'entity' ? 'entities' : 'behaviors'].find((m) => m.id === id);
}

// Renames node ids in a sketch (new ids, forks) so the code points at the nodes now in the preset: the `// [node_id]`
// marks, and the keys of ARTIST_DATA (its declaration, one node per line, and `ARTIST_DATA.id` / `ARTIST_DATA["id"]`).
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
