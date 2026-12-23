import { CANVAS, addPaletteMaterial, addPresets, normalizePlan, revisePaletteMaterial } from './structure.js';
import { applyLensResult, cardIds, renameNodeMarks, savedLensOf, newEditOptions, newInspectionSession, newZoom, commitZoom, updateBuilt, updateZoom, zoomLevel, stashZoom } from './lens.js';

const ok = (e) => !e.error && e.output != null;

export function canRestore(summary) {
  return !!summary.restorable;
}

export async function stateFromLog(entry) {
  if (!entry.app_state?.plan?.canvas) throw new Error('This log is from an older version of the app and cannot be restored.');
  return fromSnapshot(entry);
}

function fromSnapshot(entry) {
  const state = structuredClone(entry.app_state);
  state.outputs ||= {};
  state.positions ||= {};
  const notes = [];
  let check = null;
  const meta = entry.app_meta || {};
  const openLens = entry.task.startsWith('lens_') && entry.task !== 'lens_apply';
  if (!ok(entry)) {
    notes.push(`This call ${entry.cancelled ? 'was cancelled' : 'failed'}; restored the state from just before it.`);
    return { state, notes, openLens };
  }
  switch (entry.task) {
    case 'plan':
      return { state: planState(entry, state.size), notes };
    case 'plan_more':
      state.plan = addPresets(state.plan, entry.output).plan;
      break;
    case 'thumbnail':
      applyThumbnail(state, meta.id, entry.output.thumbnail_code);
      break;
    case 'entity_design':
    case 'behavior_design': {
      const type = entry.task === 'entity_design' ? 'entity' : 'behavior';
      if (meta.createInPalette) {
        state.plan = addPaletteMaterial(state.plan, type, { ...entry.input_vars.node, ...entry.output, thumbnail_code: null });
      } else if (meta.reviseMaterial) {
        state.plan = revisePaletteMaterial(state.plan, entry.input_vars.node, type, entry.output);
      }
      break;
    }
    case 'generate':
    case 'repair':
      state.outputs[CANVAS] = entry.output;
      state.lens = null;
      break;
    case 'check':
      check = { presetId: CANVAS, summary: entry.output.summary, issues: entry.output.issues, basis: JSON.stringify([entry.input_vars.prompt, entry.input_vars.structure]) };
      break;
    case 'lens_repair': {
      const built = state.lens?.built?.[meta.index];
      if (!built) break;
      const code = entry.output.code;
      const level = meta.level ?? null;
      state.lens = updateBuilt(state.lens, meta.index, (b) =>
        level == null ? { ...b, code } : b.zoom?.built[level] ? { ...b, zoom: { ...b.zoom, current: level, built: { ...b.zoom.built, [level]: { ...b.zoom.built[level], code } } } } : b
      );
      state.lens.active = meta.index;
      break;
    }
    case 'lens_edit_options':
    case 'lens_edit': {
      if (!state.lens?.built?.[meta.index]) break;
      const level = meta.level ?? null;
      const next = (p) => {
        const { prev: _p, editOptions: _e, ...before } = p;
        return entry.task === 'lens_edit' ? { ...entry.output, prev: before } : { ...p, editOptions: newEditOptions(entry.output, { ...entry.input_vars, _images: entry.input_images || [] }) };
      };
      state.lens = updateBuilt(state.lens, meta.index, (b) => {
        if (level == null) return next(b);
        const cur = b.zoom?.built[level];
        return cur ? { ...b, zoom: { ...b.zoom, current: level, built: { ...b.zoom.built, [level]: next(cur) } } } : b;
      });
      state.lens.active = meta.index;
      break;
    }
    case 'lens_inspect_targets':
    case 'lens_inspect_changes': {
      const known = new Set([...(entry.input_vars.structure?.entities || []), ...(entry.input_vars.structure?.behaviors || [])].map((m) => m.id));
      if (entry.task === 'lens_inspect_targets' && meta.customAt == null) {
        const annotation = meta.annotation ? { ...meta.annotation, images: entry.input_images || [] } : null;
        state.lens = newInspectionSession(CANVAS, entry.input_vars.query, entry.output, { code: entry.input_vars.code, knownIds: known, annotation, id: meta.zoomId });
        break;
      }
      if (!state.lens?.built?.[meta.index]) break;
      const level = zoomLevel(entry.output, known);
      const at = meta.customAt ?? meta.parent;
      const put = (z) =>
        meta.customAt != null
          ? z.options[at] ? { ...z, options: { ...z.options, [at]: { ...z.options[at], list: [...z.options[at].list, ...level.list.slice(0, 1)] } } } : z
          : { ...z, current: z.current ?? at, options: { ...z.options, [at]: level } };
      state.lens = { ...updateBuilt(state.lens, meta.index, (b) => updateZoom(b, meta.zoomId, put)), active: meta.index };
      break;
    }
    case 'lens_debug': {
      const known = new Set([...(entry.input_vars.structure?.entities || []), ...(entry.input_vars.structure?.behaviors || [])].map((m) => m.id));
      if (!state.lens?.built?.[meta.index]) break;
      const ids = cardIds(state.lens?.cards?.[meta.index], known);
      if (meta.customAt != null) {
        const option = zoomLevel(entry.output, ids).list[0];
        const at = meta.customAt;
        if (option) state.lens = { ...updateBuilt(state.lens, meta.index, (b) => updateZoom(b, meta.zoomId, (z) => (z.options[at] ? { ...z, options: { ...z.options, [at]: { ...z.options[at], list: [...z.options[at].list, option] } } } : z))), active: meta.index };
        break;
      }
      if (meta.parent != null) {
        const parent = meta.parent;
        const level = zoomLevel(entry.output, ids);
        state.lens = { ...updateBuilt(state.lens, meta.index, (b) => updateZoom(b, meta.zoomId, (z) => ({ ...z, current: z.current ?? parent, options: { ...z.options, [parent]: level } }))), active: meta.index };
        break;
      }
      const marks = entry.input_vars.annotation && entry.input_vars.annotation !== 'none' ? { notes: entry.input_vars.annotation, images: entry.input_images || [] } : null;
      const zoom = newZoom(entry.output, { id: meta.zoomId, query: meta.query || '', base: { code: entry.input_vars.code, state: meta.base_state ?? null }, from: entry.input_vars.card ?? null, origin: meta.origin ?? null, knownIds: ids, annotation: marks });
      state.lens = { ...updateBuilt(state.lens, meta.index, (b) => ({ ...stashZoom(b), zoom })), active: meta.index };
      break;
    }
    case 'lens_debug_level':
    case 'lens_inspect_build': {
      const key = String(meta.level);
      const program = { ...entry.output, startState: meta.startState ?? null };
      state.lens = { ...updateBuilt(state.lens, meta.index, (b) => updateZoom(b, meta.zoomId, (z) => ({ ...z, current: key, built: { ...z.built, [key]: program } }))), active: meta.index };
      break;
    }
    case 'lens_commit': {
      if (!state.lens?.built?.[meta.index]) break;
      state.lens = { ...updateBuilt(state.lens, meta.index, (b) => commitZoom(b, meta.zoomId, { ...entry.output, startState: meta.startState ?? null })), active: meta.index };
      break;
    }
    case 'lens_apply': {
      const applied = applyLensResult(state.plan, entry.output, savedLensOf(state.lens, meta.index, entry.input_vars?.state ?? null));
      state.plan = applied.plan;
      const pos = (state.positions[CANVAS] ||= {});
      for (const [id, fid] of Object.entries(applied.forkOf)) if (pos[id]) pos[fid] = { ...pos[id] };
      state.outputs[CANVAS] = { code: renameNodeMarks(entry.output.code, { ...applied.idMap, ...applied.forkOf }), notes: [entry.output.explanation, entry.output.notes].filter(Boolean).join('\n\n') };
      state.lens = null;
      notes.push('Node thumbnails are as they were before this apply; redraw them if needed.');
      break;
    }
  }
  return { state, check, notes, openLens };
}

function planState(entry, size) {
  const plan = normalizePlan(entry.output);
  return {
    prompt: entry.input_vars.prompt || '',
    plan,
    outputs: {},
    size: size || { w: 800, h: 800 },
    positions: {},
  };
}

function applyThumbnail(state, id, code) {
  if (!id) return;
  const plan = state.plan;
  plan.palette = {
    ...plan.palette,
    entities: plan.palette.entities.map((e) => (e.id === id ? { ...e, thumbnail_code: code } : e)),
    behaviors: plan.palette.behaviors.map((b) => (b.id === id ? { ...b, thumbnail_code: code } : b)),
  };
}
