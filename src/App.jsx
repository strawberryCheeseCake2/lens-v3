import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import GraphView from './components/GraphView.jsx';
import Inspector from './components/Inspector.jsx';
import OutputPanel from './components/OutputPanel.jsx';
import PalettePanel from './components/PalettePanel.jsx';
import { callTask } from './api.js';
import JobsBar, { Elapsed } from './components/Jobs.jsx';
import MiniPreview from './components/MiniPreview.jsx';
import IssuesPanel from './components/IssuesPanel.jsx';
import HistoryPanel from './components/HistoryPanel.jsx';
import LensPanel from './components/LensPanel.jsx';
import { applyLensResult, isTargetShown, lensesOf, lensForArtwork, withoutLens, cardIds, renameNodeMarks, savedLensOf, sessionFromSaved, cardForLLM, newEditOptions, newInspectionSession, newZoom, stashZoom, revisitZoom, forgetZoom, updateZoom, inspectionModeOf, zoomLevel, zoomOption, zoomKeys, zoomParent, zoomBaseFor, normalizeCards, shownCardForLLM, shownProgram, updateBuilt } from './lens.js';
import {
  PRESET_COUNT,
  emptyPlan,
  normalizePlan,
  blankPreset,
  CANVAS,
  canvasFrom,
  sameAssembly,
  findMaterial,
  addPaletteMaterial,
  revisePaletteMaterial,
  resolvePreset,
  applyAlternative,
  structureForLLM,
  designForLLM,
  stripNode,
  collectionMotion,
  newMaterialId,
  addToPreset,
  addLink,
  removeLink,
  removeFromPreset,
  presetHas,
} from './structure.js';

// v4: the canvas model (saves from before it are not loaded).
const STORE_KEY = 'lensV3-state-v4';
const LEGACY_STORE_KEY = 'lensV2-state-v4';

function loadState() {
  try {
    const st = JSON.parse(localStorage.getItem(STORE_KEY) ?? localStorage.getItem(LEGACY_STORE_KEY)) || {};
    return st.plan?.canvas ? st : {};
  } catch {
    return {};
  }
}

export default function App() {
  const saved = useRef(loadState()).current;
  const [prompt, setPrompt] = useState(saved.prompt || '');
  const [plan, setPlan] = useState(saved.plan || emptyPlan());
  const [outputs, setOutputs] = useState(saved.outputs || {});
  const [size, setSize] = useState(saved.size || { w: 800, h: 800 });
  const [planSeq, setPlanSeq] = useState(0);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  // AI requests: { id, task, label, meta, started, ended?, status: running|done|failed|cancelled, controller }
  const [jobs, setJobs] = useState([]);
  // Undo on the canvas (an alternative applied, a preset loaded): snapshots of the canvas and its node positions.
  const [undoStack, setUndoStack] = useState([]);
  // Conflict check: { presetId: 'canvas', summary, issues, basis };
  // flash = nodes (and maybe the prompt) to mark for a few seconds: { ids: Map(id -> [issue]), prompt: bool, key }
  const [check, setCheck] = useState(null);
  const [flash, setFlash] = useState(null);
  const flashTimer = useRef(null);
  const [tab, setTab] = useState('node');
  const [error, setError] = useState(null);
  // Node positions: { canvas: { [materialId]: {x, y} }, [presetId]: … (where a preset's nodes go when it is loaded) }
  const positions = useRef(saved.positions || {});
  // Lens session (see src/lens.js) and what the graph highlights for it.
  const [lens, setLens] = useState(() => lensForArtwork(saved.lens, saved.outputs?.[CANVAS]?.code));
  const [lensOpen, setLensOpen] = useState(false);
  const [lensHover, setLensHover] = useState(null); // node ids of the hovered card
  const [lensHoverCard, setLensHoverCard] = useState(null); // index of the hovered card (its proposed nodes show as ghosts)
  const [lensTool, setLensTool] = useState([]); // node ids of the active lens tool
  const [lensFocus, setLensFocus] = useState([]); // node ids the lens program points at right now
  const [appliedFlash, setAppliedFlash] = useState(null); // node ids changed by the last lens apply
  const artworkRevisionRef = useRef(0);
  const artworkRevision = artworkRevisionRef.current;
  const lensRequests = useRef(new Set());
  const thumbnailRequests = useRef(new Map());
  const planRevision = useRef(0);

  // The canvas: what the artist is working on (shaped like a preset; see structure.js). Presets are only loaded onto it.
  const preset = plan.canvas;
  const pid = CANVAS;
  const loadedFrom = plan.presets.find((p) => p.id === preset?.from) || null;
  const canvasEdited = !!loadedFrom && !sameAssembly(preset, loadedFrom);
  const resolved = useMemo(() => resolvePreset(plan, preset), [plan, preset]);
  // Per material: how many alternatives can replace it.
  const badges = useMemo(() => {
    const m = {};
    for (const x of [...plan.palette.entities, ...plan.palette.behaviors]) m[x.id] = { alts: plan.palette.alternatives.filter((a) => a.replaces.includes(x.id)).length };
    return m;
  }, [plan]);
  const presetPositions = useMemo(() => {
    if (!pid) return { current: {} };
    positions.current[pid] ||= {};
    return { current: positions.current[pid] };
  }, [pid, planSeq]);

  // The whole app state, as kept in localStorage and attached to every AI log (so a log can restore it).
  const snapshot = () => ({ prompt, plan, outputs, size, positions: positions.current, lens });
  const persist = useCallback(() => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ prompt, plan, outputs, size, positions: positions.current, lens }));
  }, [prompt, plan, outputs, size, lens]);
  useEffect(persist, [persist]);
  useEffect(() => {
    window.addEventListener('beforeunload', persist);
    return () => window.removeEventListener('beforeunload', persist);
  }, [persist]);

  const fail = (e) => setError(e.message || String(e));

  const running = jobs.filter((j) => j.status === 'running');
  const planJob = running.find((j) => j.task === 'plan');
  const genJobs = running.filter((j) => j.task === 'generate');
  const repairJob = running.find((j) => j.task === 'repair' && j.meta.presetId === pid);
  const busyKey = running.filter((j) => j.task === 'thumbnail').map((j) => j.meta.id).join('|');
  const busyIds = useMemo(() => new Set(busyKey ? busyKey.split('|') : []), [busyKey]);

  // Runs one AI request as a job. Resolves with the result, or null when cancelled.
  const runJob = async (task, label, vars, meta = {}) => {
    const isLens = task.startsWith('lens_');
    const usesArtwork = isLens || task === 'generate' || task === 'repair';
    if (usesArtwork && artworkRevision !== artworkRevisionRef.current) return null;
    const id = Math.random().toString(36).slice(2);
    const controller = new AbortController();
    if (isLens) lensRequests.current.add(controller);
    setJobs((js) => [...js, { id, task, label, meta, started: Date.now(), status: 'running', controller }]);
    const finish = (status) => {
      setJobs((js) => js.map((j) => (j.id === id ? { ...j, status, ended: Date.now() } : j)));
      setTimeout(() => setJobs((js) => js.filter((j) => j.id !== id)), 8000);
    };
    const stale = () => controller.signal.aborted || (usesArtwork && artworkRevision !== artworkRevisionRef.current);
    try {
      const result = await callTask(task, { ...vars, _state: snapshot(), _meta: { label, ...meta } }, controller.signal);
      if (stale()) {
        finish('cancelled');
        return null;
      }
      finish('done');
      return result;
    } catch (e) {
      if (e.name === 'AbortError' || stale()) {
        finish('cancelled');
        return null;
      }
      finish('failed');
      throw e;
    } finally {
      lensRequests.current.delete(controller);
    }
  };
  const cancelJob = (id) => jobs.find((j) => j.id === id)?.controller.abort();

  const resetArtworkLens = () => {
    artworkRevisionRef.current += 1;
    for (const request of lensRequests.current) request.abort();
    setLens(null);
    setLensHover(null);
    setLensHoverCard(null);
    setLensTool([]);
    setLensFocus([]);
    setAppliedFlash(null);
  };

  // ---- updates ----
  // Changes the canvas (never a preset).
  const updatePreset = useCallback((fn) => setPlan((pl) => ({ ...pl, canvas: fn(pl.canvas, pl) })), []);
  const changeMaterial = useCallback((id, patch) => {
    setPlan((pl) => ({
      ...pl,
      palette: {
        ...pl.palette,
        entities: pl.palette.entities.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        behaviors: pl.palette.behaviors.map((b) => (b.id === id ? { ...b, ...patch } : b)),
      },
    }));
  }, []);
  const changeAlternative = (id, patch) =>
    setPlan((pl) => ({ ...pl, palette: { ...pl.palette, alternatives: pl.palette.alternatives.map((a) => (a.id === id ? { ...a, ...patch } : a)) } }));

  // ---- AI actions ----
  const runPlan = async () => {
    if (!prompt.trim()) return;
    setError(null);
    try {
      const result = await runJob('plan', 'Design structure', { prompt, preset_count: String(PRESET_COUNT) });
      if (!result) return;
      const next = normalizePlan(result);
      planRevision.current += 1;
      thumbnailRequests.current.clear();
      positions.current = {};
      setPlan(next);
      setOutputs({});
      resetArtworkLens();
      setLensOpen(false);
      setUndoStack([]);
      setSelectedId(null);
      setPlanSeq((s) => s + 1);
      setTab('node');
    } catch (e) {
      fail(e);
    }
  };

  const redraw = (id) => {
    if (busyIds.has(id)) return;
    drawThumbnail(plan, id);
  };

  // Draws one node's thumbnail from the given design (not necessarily the rendered one: lens apply passes its result).
  const drawThumbnail = async (fromPlan, id, { deferred = false } = {}) => {
    const found = findMaterial(fromPlan, id);
    if (!found) return;
    const node = found.item;
    const thumbnailNode = stripNode(node);
    if (node.kind === 'collection') {
      const motion = (assembly) => collectionMotion(resolvePreset(fromPlan, assembly), id);
      const onCanvas = presetHas(fromPlan.canvas, id);
      thumbnailNode.collection_motion = onCanvas ? motion(fromPlan.canvas) : null;
      if ((!onCanvas || deferred) && !thumbnailNode.collection_motion) {
        for (const assembly of fromPlan.presets) {
          thumbnailNode.collection_motion = motion(assembly);
          if (thumbnailNode.collection_motion) break;
        }
      }
    }
    const request = Symbol(id);
    const requests = thumbnailRequests.current;
    requests.set(id, request);
    setError(null);
    let thumbnailCode;
    try {
      const result = await runJob(
        'thumbnail',
        `Thumbnail: ${node.name || id}`,
        { prompt, structure: designForLLM(fromPlan), node: thumbnailNode, node_type: found.type },
        { id }
      );
      thumbnailCode = result?.thumbnail_code;
    } catch (e) {
      if (requests.get(id) === request) fail(e);
    } finally {
      if (requests.get(id) === request) {
        requests.delete(id);
        if (thumbnailCode !== undefined || node.thumbnail_code === null) {
          changeMaterial(id, { thumbnail_code: thumbnailCode ?? '' });
        }
      }
    }
  };

  const drawDeferredThumbnails = useEffectEvent(() => {
    for (const node of [...resolved.entities, ...resolved.behaviors]) {
      // Only structure-only materials are deferred. Blank manual thumbnails and cached code are kept.
      if (node.thumbnail_code === undefined && !thumbnailRequests.current.has(node.id)) {
        drawThumbnail(plan, node.id, { deferred: true });
      }
    }
  });
  useEffect(() => {
    drawDeferredThumbnails();
  }, [preset, planSeq]);

  const drawNewPaletteThumbnails = useEffectEvent(() => {
    for (const node of [...plan.palette.entities, ...plan.palette.behaviors]) {
      // Null marks a prompt-created or revised card awaiting a thumbnail, even off the canvas.
      if (node.thumbnail_code === null && !thumbnailRequests.current.has(node.id)) {
        drawThumbnail(plan, node.id);
      }
    }
  });
  useEffect(() => {
    drawNewPaletteThumbnails();
  }, [plan.palette]);

  // Completes a material from what the artist wrote (name, short description): returns the fields of its type (entity: name,
  // description, appearance; behavior: name, tags, description, mechanism), which the Inspector writes into the material.
  const designMaterial = async (id, node, type, meta = {}, revisionPrompt = '') => {
    if (!preset) return null;
    setError(null);
    try {
      return await runJob(
        `${type}_design`,
        `${revisionPrompt ? 'Revise' : type === 'entity' ? 'Entity' : 'Behavior'}: ${(node.name || node.description || id).slice(0, 30)}`,
        { prompt, structure: structureForLLM(resolved), code: outputs[pid]?.code || 'none (not generated yet)', node: stripNode(node), node_type: type, revision: revisionPrompt },
        { id, presetId: pid, ...meta }
      );
    } catch (e) {
      fail(e);
      return null;
    }
  };

  const reviseMaterial = async (node, type, request) => {
    const revision = planRevision.current;
    const result = await designMaterial(node.id, node, type, { reviseMaterial: true }, request);
    if (!result || planRevision.current !== revision) return false;
    // A thumbnail already drawing from the pre-edit fields must not overwrite the new one.
    if (Object.keys(result).some((field) => field !== 'name' && JSON.stringify(result[field]) !== JSON.stringify(node[field]))) {
      thumbnailRequests.current.delete(node.id);
    }
    setPlan((pl) => revisePaletteMaterial(pl, node, type, result));
    return true;
  };

  const createPaletteMaterial = async (type, description) => {
    const revision = planRevision.current;
    const id = `${type}_${Math.random().toString(36).slice(2)}`;
    const seed = type === 'entity' ? { kind: 'primitive', appearance: '' } : { tags: [], mechanism: '' };
    const node = { ...seed, id, name: '', description };
    const result = await designMaterial(id, node, type, { createInPalette: true });
    if (!result || planRevision.current !== revision) return false;
    setPlan((pl) => addPaletteMaterial(pl, type, { ...node, ...result, thumbnail_code: null }));
    setSelectedId(id);
    setTab('node');
    return true;
  };

  const generate = async () => {
    if (!preset) return;
    const forId = pid;
    if (genJobs.some((j) => j.meta.presetId === forId)) return;
    setError(null);
    try {
      const result = await runJob(
        'generate',
        'Generate',
        { prompt, structure: structureForLLM(resolved), width: String(size.w), height: String(size.h) },
        { presetId: forId }
      );
      if (result) {
        resetArtworkLens();
        setOutputs((o) => ({ ...o, [forId]: result }));
      }
    } catch (e) {
      fail(e);
    }
  };

  const FLASH_MS = 9000;
  const flashIssues = (issues) => {
    const ids = new Map();
    for (const it of issues) for (const id of it.node_ids) ids.set(id, [...(ids.get(id) || []), it]);
    clearTimeout(flashTimer.current);
    setFlash({ ids, prompt: issues.some((it) => it.involves_prompt), key: Date.now() });
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

  const runCheck = async () => {
    if (!preset) return;
    const forId = pid;
    const structure = structureForLLM(resolved);
    setError(null);
    try {
      const result = await runJob('check', 'Check conflicts', { prompt, structure }, { presetId: forId });
      if (!result) return;
      const known = new Set([...resolved.entities, ...resolved.behaviors].map((x) => x.id));
      const issues = result.issues.map((it) => ({ ...it, node_ids: it.node_ids.filter((id) => known.has(id)) }));
      setCheck({ presetId: forId, summary: result.summary, issues, basis: JSON.stringify([prompt, structure]) });
      if (forId === pid) flashIssues(issues);
    } catch (e) {
      fail(e);
    }
  };

  const repair = async (errorText) => {
    const forId = pid;
    setError(null);
    try {
      const result = await runJob(
        'repair',
        'Fix error',
        { prompt, structure: structureForLLM(resolved), code: outputs[forId].code, error: errorText },
        { presetId: forId }
      );
      if (result) {
        resetArtworkLens();
        setOutputs((o) => ({ ...o, [forId]: result }));
      }
    } catch (e) {
      fail(e);
    }
  };

  // ---- lens ----
  const lensSession = lens && lens.presetId === pid ? lens : null;
  const lensBase = () => ({ prompt, structure: structureForLLM(resolved) });
  // The artist's marks (src/annotate.js) as call vars: their description in the prompt, their images attached.
  const marksVars = (annotation) => ({ annotation: annotation?.notes || 'none', _images: annotation?.images || [] });

  // annotation: the artist's marks on the artwork (src/annotate.js) or null; its images go to the model with the text.
  const inspectLens = async (concern, annotation, { inspectionMode, regenerate = false }) => {
    const output = outputs[pid];
    if (!output) return;
    const forId = pid;
    const known = knownIds();
    const id = Math.random().toString(36).slice(2);
    setError(null);
    try {
      const result = await runJob(
        'lens_debug',
        `Lens: ${regenerate ? 'regenerate Targets for' : 'inspect'} “${concern.slice(0, 40)}”`,
        {
          ...lensBase(),
          source: 'artwork',
          code: output.code,
          concern,
          query: concern,
          card: null,
          state: noState,
          inspection_mode: inspectionMode,
          path: 'none (lay out the Targets)',
          comparison: '',
          custom: 'none',
          ...marksVars(annotation),
        },
        { presetId: forId, source: 'artwork', zoomId: id, inspectionMode, regenerate, annotation: annotation ? { size: annotation.size, marks: annotation.marks, notes: annotation.notes } : null }
      );
      if (!result) return;
      setLens(newInspectionSession(forId, concern, result, { code: output.code, knownIds: known, annotation, id, inspectionMode }));
      setLensHover(null);
      setLensHoverCard(null);
      return true;
    } catch (e) {
      fail(e);
    }
  };

  // The Target row laid out again for the same request, marks and inspection mode.
  const regenerateTargets = () => {
    const zoom = lensSession?.built[lensSession.active]?.zoom;
    if (zoom?.source !== 'artwork' || running.some((j) => j.task.startsWith('lens_'))) return;
    return inspectLens(lensSession.concern, zoom.annotation, { inspectionMode: zoom.inspectionMode, regenerate: true });
  };

  // The artist's own card, described in words: one card designed from it, added after the others and built.
  const addCustomCard = async (idea) => {
    const session = lensSession;
    const output = outputs[pid];
    if (!session || !output || !idea) return;
    const known = new Set([...resolved.entities, ...resolved.behaviors].map((x) => x.id));
    setError(null);
    try {
      const result = await runJob(
        'lens_ideas',
        `Lens: own card “${idea.slice(0, 30)}”`,
        {
          ...lensBase(),
          code: output.code,
          concern: session.concern,
          ...marksVars(session.annotation),
          custom: `${idea}\n\nCards already shown (make this one different from them): ${session.cards.map((c) => c.title).join('; ') || 'none'}`,
        },
        { presetId: pid, custom: idea, concern: session.concern }
      );
      const card = result && normalizeCards(result, known).cards[0];
      if (!card) return;
      const same = (l) => l && l.presetId === session.presetId && l.concern === session.concern;
      const index = session.cards.length;
      setLens((l) => (same(l) ? { ...l, cards: [...l.cards, card] } : l));
      buildLens(index, { ...session, cards: [...session.cards, card] });
    } catch (e) {
      fail(e);
    }
  };

  const buildLens = async (index, session = lensSession) => {
    const card = session?.cards[index];
    if (!card || !outputs[pid]) return;
    setLens((l) => (l === session ? { ...l, active: index } : l));
    setError(null);
    try {
      const result = await runJob(
        'lens_build',
        `Lens: build “${card.title}”`,
        {
          ...lensBase(),
          code: outputs[pid].code,
          concern: session.concern,
          ...marksVars(session.annotation),
          analysis: session.analysis,
          card: cardForLLM(card),
          other_cards: session.cards.filter((_, i) => i !== index).map((c) => c.title),
        },
        { presetId: pid, index }
      );
      if (!result) return;
      setLens((l) => (l && l.presetId === session.presetId && l.concern === session.concern ? { ...l, built: { ...l.built, [index]: result }, active: index } : l));
    } catch (e) {
      fail(e);
    }
  };

  // Fixes the program shown: the card's lens, or the current zoom level's.
  const repairLens = async (errorText) => {
    const index = lensSession?.active;
    const built = lensSession?.built[index];
    const program = shownProgram(built);
    if (!program || program.base) return;
    const level = built.zoom ? built.zoom.current : null;
    try {
      const result = await runJob('lens_repair', `Lens: fix error`, { structure: structureForLLM(resolved), code: program.code, error: errorText }, { presetId: pid, index, level });
      if (!result) return;
      setLens((l) =>
        updateBuilt(l, index, (b) => {
          if (level == null) return b === built ? { ...b, code: result.code } : b;
          if (b.zoom?.built[level] !== program) return b;
          return { ...b, zoom: { ...b.zoom, built: { ...b.zoom.built, [level]: { ...program, code: result.code } } } };
        })
      );
    } catch (e) {
      fail(e);
    }
  };

  // Replaces the program shown (the card's lens, or zoom level `level`) with fn(program), if test(program) still holds.
  const updateShown = (l, index, level, test, fn) =>
    updateBuilt(l, index, (b) => {
      if (level == null) return !b.zoom && test(b) ? fn(b) : b;
      const p = b.zoom?.built[level];
      return p && test(p) ? { ...b, zoom: { ...b.zoom, built: { ...b.zoom.built, [level]: fn(p) } } } : b;
    });
  const shownLevel = (built) => (built?.zoom ? built.zoom.current : null);

  // Changing the tools in words, in two steps: lens_edit_options lays out options (thumbnail, name, short summary) on the
  // program shown, as program.editOptions; picking one builds it (lens_edit). The previous program is kept for one undo.
  // tools: the tool list the program reported (setTools); selected: the active tool id; state: capture() JSON text or null.
  // annotation: marks the artist drew on the lens with the request, or null; they go to both steps.
  const editLens = async (request, tools, selected, state, annotation = null) => {
    const session = lensSession;
    const index = session?.active;
    const built = session?.built[index];
    const program = shownProgram(built);
    if (!program || program.base || isTargetShown(built.zoom) || !request) return;
    const level = shownLevel(built);
    const sel = tools.find((t) => t.id === selected);
    const vars = {
      ...lensBase(),
      concern: session.concern,
      card: shownCardForLLM(session.cards[index], built),
      code: program.code,
      tools: tools.map(({ id, name, hint }) => ({ id, name, hint })),
      selected_tool: sel ? `${sel.name} (id: ${sel.id})` : 'none',
      state: state ?? noState,
      request,
      ...marksVars(annotation),
    };
    setError(null);
    try {
      const result = await runJob('lens_edit_options', `Lens: edit options “${request.slice(0, 30)}”`, vars, { presetId: pid, index, level, request });
      if (!result) return;
      const editOptions = newEditOptions(result, vars);
      setLens((l) => updateShown(l, index, level, (p) => p.code === program.code, (p) => ({ ...p, editOptions })));
    } catch (e) {
      fail(e);
    }
  };

  const pickEditOption = async (i) => {
    const session = lensSession;
    const index = session?.active;
    const built = session?.built[index];
    const program = shownProgram(built);
    const eo = program?.editOptions;
    if (!eo?.options[i]) return;
    if (running.some((j) => j.task === 'lens_edit' && j.meta.optionsId === eo.id)) return;
    const level = shownLevel(built);
    const sameOptions = (p) => p.editOptions?.id === eo.id;
    setLens((l) => updateShown(l, index, level, sameOptions, (p) => ({ ...p, editOptions: { ...p.editOptions, picked: i } })));
    setError(null);
    try {
      const { name, summary, change } = eo.options[i];
      const result = await runJob(
        'lens_edit',
        `Lens: edit “${name.slice(0, 30)}”`,
        { ...eo.vars, option: { name, summary, change } },
        { presetId: pid, index, level, request: eo.vars.request, optionsId: eo.id, option: i }
      );
      if (!result) return;
      setLens((l) =>
        updateShown(l, index, level, sameOptions, (p) => {
          const { prev: _p, editOptions: _e, ...before } = p;
          return { ...result, startState: eo.vars.state === noState ? null : eo.vars.state, prev: before };
        })
      );
    } catch (e) {
      fail(e);
    }
  };

  const dismissEditOptions = () => {
    const index = lensSession?.active;
    const built = lensSession?.built[index];
    setLens((l) => updateShown(l, index, shownLevel(built), (p) => !!p.editOptions, ({ editOptions: _e, ...p }) => p));
  };

  const undoLensEdit = () => {
    const index = lensSession?.active;
    const built = lensSession?.built[index];
    const program = shownProgram(built);
    if (!program?.prev) return;
    setLens((l) => updateShown(l, index, shownLevel(built), (p) => p === program, (p) => p.prev));
  };

  // ---- semantic zoom ----
  // state: what the artist had set in the program shown (capture() JSON text), or null.
  const noState = "null (the lens could not report its state; use the program's current values)";
  const knownIds = () => new Set([...resolved.entities, ...resolved.behaviors].map((x) => x.id));

  // picked: query is an aspect the artist chose from the ones a vague zoom offered. Lays out the coarsest level only.
  // annotation: marks the artist drew on the lens with the query, or null; kept on the zoom and sent with each of its calls.
  // mode: 'explore' (lens_zoom: a tree of choices on one aspect) or 'debug' (lens_debug: Target cards for the concern, then
  // Change cards under the one picked). Both share the zoom tree; only the tasks and their prompts differ.
  const zoomLens = async (query, state, picked = false, annotation = null, mode = 'explore') => {
    const debug = mode === 'debug';
    const session = lensSession;
    const index = session?.active;
    const built = session?.built[index];
    const program = shownProgram(built);
    if (!program || isTargetShown(built.zoom)) return;
    const known = cardIds(session.cards[index], knownIds());
    const from = shownCardForLLM(session.cards[index], built);
    const zoomId = Math.random().toString(36).slice(2);
    setError(null);
    try {
      const result = await runJob(
        debug ? 'lens_debug' : 'lens_zoom',
        `Lens: ${debug ? 'debug' : 'zoom'}${query ? ` “${query.slice(0, 30)}”` : ''}`,
        {
          ...lensBase(),
          concern: session.concern,
          source: 'lens',
          card: from,
          code: program.code,
          state: state ?? noState,
          query: picked ? `${query} (the artist picked this aspect)` : query || "none (zoom on the current lens's concern)",
          ...(debug ? {} : { axis: 'not chosen yet' }),
          path: debug ? 'none (the debug zoom starts: lay out the Targets)' : 'none (the zoom starts: lay out the coarsest level)',
          ...(debug ? { inspection_mode: 'debug' } : {}),
          comparison: '',
          custom: 'none',
          ...marksVars(annotation),
        },
        { presetId: pid, index, query, picked, zoomId, mode, base_state: state ?? null }
      );
      if (!result) return;
      setLens((l) =>
        updateBuilt(l, index, (b) =>
          b === built ? { ...stashZoom(b), zoom: newZoom(result, { id: zoomId, mode, query, base: { code: program.code, state: state ?? null }, from, knownIds: known, annotation }) } : b
        )
      );
    } catch (e) {
      fail(e);
    }
  };

  const isZoomJob = (j) => j.task === 'lens_zoom' || j.task === 'lens_debug';
  // The task that lays out a level of this zoom, or (build) that builds one of its options.
  const zoomTask = (zoom, build = false) => `lens_${zoom.mode === 'debug' ? 'debug' : 'zoom'}${build ? '_level' : ''}`;
  // A debug zoom has two levels: Targets, then Changes under the Target picked; nothing is laid out under a Change.
  const zoomLeaf = (zoom, key) => zoom.mode === 'debug' && zoomKeys(key).length >= 2;

  const zoomPathForLLM = (zoom, key) =>
    zoomKeys(key).map((k, i) => {
      const option = zoomOption(zoom, k);
      if (zoom.mode !== 'debug') return { level: i + 1, name: option?.name, summary: option?.summary };
      if (inspectionModeOf(zoom) === 'exploration' && i === 0) {
        const { name, summary, mechanism, node_ids } = option;
        return { level: i + 1, name, summary, mechanism, node_ids };
      }
      return { level: i + 1, ...cardForLLM(option), lens: zoom.built[k]?.explanation };
    });

  const zoomSourceVars = (session, index, zoom, row = {}) => ({
    source: zoom.source ?? 'lens',
    card: zoom.source === 'artwork' ? null : zoom.from ?? cardForLLM(session.cards[index]),
    ...(zoom.mode === 'debug' ? {
      comparison: inspectionModeOf(zoom) === 'exploration' ? '' : row.comparison ?? '',
      inspection_mode: inspectionModeOf(zoom),
    } : {}),
  });

  // Lays out the level under a picked option: finer alternatives within it.
  const layOutZoomLevel = async (index, zoom, key) => {
    const session = lensSession;
    try {
      const result = await runJob(
        zoomTask(zoom),
        zoom.mode === 'debug' ? `Lens: Changes for “${zoomOption(zoom, key).name.slice(0, 30)}”` : `Lens: zoom finer under “${zoomOption(zoom, key).name.slice(0, 30)}”`,
        {
          ...lensBase(),
          concern: session.concern,
          ...zoomSourceVars(session, index, zoom),
          code: zoom.base.code,
          state: zoom.base.state ?? noState,
          query: zoom.query || "none (zoom on the current lens's concern)",
          ...(zoom.mode === 'debug' ? {} : { axis: zoom.axis }),
          path: zoomPathForLLM(zoom, key),
          custom: 'none',
          ...marksVars(zoom.annotation),
        },
        { presetId: pid, index, zoomId: zoom.id, parent: key }
      );
      if (!result) return;
      const level = zoomLevel(result, cardIds(session.cards[index], knownIds()));
      // A regenerated row replaces the old one: what was picked or built under it goes with it.
      const under = (k) => typeof k === 'string' && k.startsWith(`${key}.`);
      const without = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !under(k)));
      setLens((l) =>
        updateBuilt(l, index, (b) =>
          updateZoom(b, zoom.id, (z) => ({
            ...z,
            options: { ...without(z.options), [key]: level },
            built: without(z.built),
            current: under(z.current) ? key : z.current,
          }))
        )
      );
    } catch (e) {
      fail(e);
    }
  };

  const buildZoomLevel = async (index, zoom, key, state) => {
    const session = lensSession;
    const base = zoomBaseFor(zoom, key);
    const option = zoomOption(zoom, key);
    const parent = zoomParent(key);
    const row = zoom.options[parent];
    const startState = (zoom.mode === 'debug' ? base.state : state ?? base.state) ?? null;
    setError(null);
    try {
      const result = await runJob(
        zoomTask(zoom, true),
        `Lens: ${zoom.mode === 'debug' ? 'debug card' : 'zoom option'} “${option.name}”`,
        {
          ...lensBase(),
          concern: session.concern,
          ...zoomSourceVars(session, index, zoom, row),
          code: base.code,
          state: startState ?? noState,
          ...(zoom.mode === 'debug' ? {} : { axis: zoom.axis }),
          path: parent ? zoomPathForLLM(zoom, parent) : zoom.mode === 'debug' ? 'none (the card is a Target)' : 'none (this option is at the coarsest level)',
          siblings: inspectionModeOf(zoom) === 'exploration' ? [] : row.list.filter((o) => o !== option).map(({ name, summary, inspect }) => ({ name, summary, ...(zoom.mode === 'debug' ? { inspect } : {}) })),
          level: { level: zoomKeys(key).length, ...option },
          ...marksVars(zoom.annotation),
        },
        { presetId: pid, index, zoomId: zoom.id, level: key, base: base.key, state: state ?? null, startState }
      );
      if (!result) return;
      // startState: what the artist had set in the base program, restored when this program first runs (before it has its own).
      const built = { ...result, startState };
      setLens((l) => updateBuilt(l, index, (b) => updateZoom(b, zoom.id, (z) => ({ ...z, built: { ...z.built, [key]: built } }))));
    } catch (e) {
      fail(e);
    }
  };

  // Add the artist's own option to its row. Legacy zooms also open it immediately.
  const addCustomZoomOption = async (parent, idea, state) => {
    const session = lensSession;
    const index = session?.active;
    const zoom = session?.built[index]?.zoom;
    const level = zoom?.options[parent];
    if (!level || !idea) return;
    setError(null);
    try {
      const result = await runJob(
        zoomTask(zoom),
        `Lens: own ${zoom.mode === 'debug' ? 'debug card' : 'zoom choice'} “${idea.slice(0, 30)}”`,
        {
          ...lensBase(),
          concern: session.concern,
          ...zoomSourceVars(session, index, zoom, level),
          code: zoom.base.code,
          state: zoom.base.state ?? noState,
          query: zoom.query || "none (zoom on the current lens's concern)",
          ...(zoom.mode === 'debug' ? {} : { axis: zoom.axis }),
          path: parent ? zoomPathForLLM(zoom, parent) : zoom.mode === 'debug' ? 'none (the card is a Target)' : 'none (the option is at the coarsest level)',
          custom: `${idea}\n\nOptions already at this level: ${level.list.map(({ name, summary }) => `${name} (${summary})`).join('; ') || 'none'}`,
          ...marksVars(zoom.annotation),
        },
        { presetId: pid, index, zoomId: zoom.id, customAt: parent, custom: idea }
      );
      const option = result && zoomLevel(result, cardIds(session.cards[index], knownIds())).list[0];
      if (!option) return;
      const key = parent ? `${parent}.${level.list.length}` : String(level.list.length);
      const add = (z) => ({
        ...z,
        current: z.source === 'artwork' ? z.current : key,
        options: { ...z.options, [parent]: { ...z.options[parent], list: [...z.options[parent].list, option] } },
      });
      setLens((l) => updateBuilt(l, index, (b) => updateZoom(b, zoom.id, add)));
      if (zoom.source === 'artwork') return;
      const next = add(zoom);
      buildZoomLevel(index, next, key, state);
      if (next.mode !== 'debug') layOutZoomLevel(index, next, key);
    } catch (e) {
      fail(e);
    }
  };

  // Picks an option: shows it (generated if needed, from what the artist has set in the program it builds on) and lays out
  // the finer level under it, if that is not laid out yet. retry: build the current option again after its build failed or was cancelled.
  const pickZoomLevel = (key, state, retry = false) => {
    const index = lensSession?.active;
    const zoom = lensSession?.built[index]?.zoom;
    if (!zoom || !zoomOption(zoom, key) || (key === zoom.current && !retry)) return;
    if (key !== zoom.current) setLens((l) => updateBuilt(l, index, (b) => (b.zoom?.id === zoom.id ? { ...b, zoom: { ...b.zoom, current: key } } : b)));
    const building = running.some((j) => j.task === zoomTask(zoom, true) && j.meta.zoomId === zoom.id && j.meta.level === key);
    if (!zoom.built[key] && !building) buildZoomLevel(index, zoom, key, state);
    const layingOut = running.some((j) => j.task === zoomTask(zoom) && j.meta.zoomId === zoom.id && j.meta.parent === key);
    if (!zoomLeaf(zoom, key) && !zoom.options[key] && !layingOut) layOutZoomLevel(index, zoom, key);
  };

  // Lays out the Change row under a Target again when it is missing (its first layout failed or was cancelled).
  // regenerate: lay out the row again even when it exists, replacing it.
  const generateChanges = (target, regenerate = false) => {
    const index = lensSession?.active;
    const zoom = lensSession?.built[index]?.zoom;
    if (zoom?.mode !== 'debug' || !zoomOption(zoom, target) || zoomLeaf(zoom, target)) return;
    if ((zoom.options[target] && !regenerate) || running.some((j) => j.meta.zoomId === zoom.id && (j.meta.parent === target || j.meta.customAt === target))) return;
    setError(null);
    layOutZoomLevel(index, zoom, target);
  };

  // Leaving keeps the zoom in the card's history; it can be revisited as it was, or forgotten.
  const exitZoom = () => setLens((l) => updateBuilt(l, lensSession?.active, (b) => {
    if (b.zoom?.source === 'artwork') return { ...b, zoom: { ...b.zoom, current: null } };
    const inspection = b.zoomHistory?.find((z) => z.source === 'artwork');
    return inspection ? revisitZoom(b, inspection.id) : stashZoom(b);
  }));
  const revisitLensZoom = (id) => setLens((l) => updateBuilt(l, lensSession?.active, (b) => revisitZoom(b, id)));
  const forgetLensZoom = (id) => setLens((l) => updateBuilt(l, lensSession?.active, (b) => forgetZoom(b, id)));

  const applyLens = async (captured) => {
    const index = lensSession?.active;
    const card = lensSession?.cards[index];
    const built = lensSession?.built[index];
    const program = shownProgram(built);
    if (!program || isTargetShown(built.zoom)) return;
    const forId = pid;
    setError(null);
    try {
      const result = await runJob(
        'lens_apply',
        `Lens: apply “${card.title}”`,
        { ...lensBase(), card: shownCardForLLM(card, built), state: captured.state ?? noState, code: program.code },
        { presetId: forId, index, level: built.zoom?.current ?? null }
      );
      if (!result) return;
      const before = structuredClone(snapshot());
      const { plan: next, changed, idMap, forkOf } = applyLensResult(plan, result, savedLensOf(lensSession, index, captured.state));
      // A fork takes the place of its original on the canvas.
      const pos = (positions.current[forId] ||= {});
      for (const [id, fid] of Object.entries(forkOf)) if (pos[id]) pos[fid] = { ...pos[id] };
      setPlan(next);
      const code = renameNodeMarks(result.code, { ...idMap, ...forkOf });
      setOutputs((o) => ({ ...o, [forId]: { code, notes: [result.explanation, result.notes].filter(Boolean).join('\n\n') } }));
      resetArtworkLens();
      setLensOpen(false);
      setBeforeRestore({ state: before, file: null, label: `Lens applied: ${card.title}`, notes: [result.explanation] });
      setPlanSeq((n) => n + 1);
      setAppliedFlash(changed);
      setTimeout(() => setAppliedFlash(null), 9000);
      // A collection's thumbnail can change when its own rules or its members' rules change.
      const nextGraph = resolvePreset(next, next.canvas);
      const redrawIds = new Set(changed);
      for (const entity of nextGraph.entities) {
        if (entity.kind !== 'collection' || redrawIds.has(entity.id)) continue;
        const beforeMotion = collectionMotion(resolved, entity.id);
        const afterMotion = collectionMotion(nextGraph, entity.id);
        if (JSON.stringify(beforeMotion) !== JSON.stringify(afterMotion)) redrawIds.add(entity.id);
      }
      for (const id of redrawIds) drawThumbnail(next, id);
    } catch (e) {
      fail(e);
    }
  };

  const activeLensNodes = (session) => {
    const z = session.built[session.active]?.zoom;
    return (z && zoomOption(z, z.current)?.node_ids) || session.cards[session.active]?.node_ids;
  };
  const lensHighlight = useMemo(() => {
    if (appliedFlash?.length) return new Set(appliedFlash);
    if (!lensOpen) return null;
    const ids = lensHover?.length ? lensHover : lensFocus.length ? lensFocus : lensTool.length ? lensTool : lensSession?.active != null ? activeLensNodes(lensSession) : null;
    // A fork's saved lens may still name the nodes it was made on; they point at the forks now.
    const map = lensSession?.id_map || {};
    return ids?.length ? new Set(ids.map((id) => map[id] || id)) : null;
  }, [appliedFlash, lensOpen, lensHover, lensFocus, lensTool, lensSession]);

  // A node's name, also for the nodes lens cards propose (not in the structure yet).
  const nodeName = (id) => findMaterial(plan, id)?.item.name || lensSession?.cards.flatMap((c) => c.new_nodes || []).find((n) => n.id === id)?.name || id;

  // Nodes a card would add, drawn faintly in the graph: the hovered card's, else the open card's. Nothing is added
  // until the lens is applied.
  const lensGhost = useMemo(() => {
    if (!lensOpen || !lensSession || appliedFlash?.length) return null;
    const card = lensSession.cards[lensHoverCard ?? (lensHover?.length ? -1 : lensSession.active ?? -1)];
    const nodes = (card?.new_nodes || []).filter((n) => !presetHas(preset, n.id));
    return nodes.length ? { nodes, links: card.new_links || [] } : null;
  }, [lensOpen, lensSession, lensHoverCard, lensHover, appliedFlash, plan, preset]);

  // Opens the lens a fork was made with, its tools ready to use again.
  const openSavedLens = (id, index = 0) => {
    const lens = lensesOf(findMaterial(plan, id)?.item)[index];
    if (!lens || !outputs[pid]) return;
    setLens(sessionFromSaved(pid, lens));
    setLensHover(null);
    setLensHoverCard(null);
    setLensOpen(true);
  };
  const deleteSavedLens = (id, index) => {
    const item = findMaterial(plan, id)?.item;
    if (item) changeMaterial(id, withoutLens(item, index));
  };

  // ---- history (ai-logs) ----
  const [historyOpen, setHistoryOpen] = useState(false);
  // The state just before the last restore, so a restore can be taken back.
  const [beforeRestore, setBeforeRestore] = useState(null);

  const loadAppState = (st, restoredCheck = null) => {
    for (const j of jobs) if (j.status === 'running') j.controller.abort();
    planRevision.current += 1;
    thumbnailRequests.current.clear();
    resetArtworkLens();
    positions.current = structuredClone(st.positions || {});
    setPrompt(st.prompt || '');
    setLens(lensForArtwork(st.lens, st.outputs?.[CANVAS]?.code));
    setLensOpen(!!st.lensOpen);
    setPlan(st.plan || emptyPlan());
    setOutputs(st.outputs || {});
    if (st.size) setSize(st.size);
    setUndoStack([]);
    setSelectedId(null);
    clearTimeout(flashTimer.current);
    setFlash(null);
    setCheck(restoredCheck);
    setError(null);
    setPlanSeq((n) => n + 1);
    setTab('node');
  };

  const restoreFromHistory = (result, file) => {
    setBeforeRestore({ state: structuredClone(snapshot()), file, notes: result.notes || [] });
    loadAppState({ ...result.state, lensOpen: result.openLens }, result.check || null);
    setHistoryOpen(false);
  };

  const undoRestore = () => {
    if (!beforeRestore) return;
    loadAppState(beforeRestore.state);
    setBeforeRestore(null);
  };

  // ---- canvas edits ----
  const nextFreePosition = () => {
    const ps = Object.values(presetPositions.current);
    if (!ps.length) return { x: 0, y: 0 };
    return { x: Math.max(...ps.map((p) => p.x)) + 330, y: Math.min(...ps.map((p) => p.y)) };
  };

  const addMaterialToPreset = useCallback(
    (id, position) => {
      presetPositions.current[id] = position || nextFreePosition();
      updatePreset((p, pl) => addToPreset(pl, p, id));
    },
    [updatePreset, presetPositions]
  );

  const connect = useCallback(
    ({ source, target }) => {
      updatePreset((p, pl) => {
        if (pl.palette.behaviors.some((b) => b.id === source)) return addLink(p, 't', source, target);
        return addLink(p, 'm', source, target);
      });
      // Becoming a collection is a property of the material.
      setPlan((pl) =>
        pl.palette.entities.some((e) => e.id === source)
          ? { ...pl, palette: { ...pl.palette, entities: pl.palette.entities.map((e) => (e.id === target ? { ...e, kind: 'collection' } : e)) } }
          : pl
      );
    },
    [updatePreset]
  );

  const deleteLinks = useCallback(
    (edgeIds) =>
      updatePreset((p) =>
        edgeIds.reduce((acc, id) => {
          const [kind, from, to] = id.split('|');
          return removeLink(acc, kind, from, to);
        }, p)
      ),
    [updatePreset]
  );

  const removeNodes = useCallback((ids) => updatePreset((p) => removeFromPreset(p, ids)), [updatePreset]);

  const changeLinks = (id, patch) =>
    updatePreset((p) => ({
      ...p,
      entities: patch.members ? p.entities.map((e) => (e.id === id ? { ...e, members: patch.members } : e)) : p.entities,
      behaviors: patch.targets ? p.behaviors.map((b) => (b.id === id ? { ...b, targets: patch.targets } : b)) : p.behaviors,
    }));

  const applyAlt = (altId) => {
    const alt = plan.palette.alternatives.find((a) => a.id === altId);
    if (!alt || !preset) return;
    const { removed, incoming } = applyAlternative(plan, preset, alt);
    // Incoming materials take the places of the ones leaving; the rest go next to the graph.
    const pos = presetPositions.current;
    let free = nextFreePosition();
    incoming.forEach((id, i) => {
      if (removed[i] && pos[removed[i]]) pos[id] = pos[removed[i]];
      else {
        pos[id] = free;
        free = { x: free.x, y: free.y + 250 };
      }
    });
    setUndoStack((st) => [
      ...st.slice(-29),
      { presetId: pid, preset: structuredClone(preset), positions: { ...pos }, label: altLabel(alt) },
    ]);
    updatePreset((p, pl) => applyAlternative(pl, p, alt).preset);
  };

  const altLabel = (alt) => {
    const nm = (id) => findMaterial(plan, id)?.item.name || id;
    return `${alt.replaces.map(nm).join(' + ') || 'add'} → ${alt.with.map(nm).join(' + ') || 'nothing'}`;
  };

  // Undo the latest change on the canvas (an alternative applied or a preset loaded).
  const lastUndo = undoStack[undoStack.length - 1];
  const undoApply = useCallback(() => {
    if (!lastUndo) return;
    positions.current[pid] = { ...lastUndo.positions };
    updatePreset(() => lastUndo.preset);
    setUndoStack((st) => st.filter((u) => u !== lastUndo));
    setPlanSeq((s) => s + 1); // remount the graph so restored positions are used
  }, [lastUndo, pid, updatePreset]);

  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && lastUndo) {
        e.preventDefault();
        undoApply();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoApply, lastUndo]);

  // A primitive has no members, on the canvas or in any preset.
  const setKind = (id, kind) => {
    const clearMembers = (p) => ({ ...p, entities: p.entities.map((e) => (e.id === id ? { ...e, members: [] } : e)) });
    changeMaterial(id, { kind });
    if (kind === 'primitive') setPlan((pl) => ({ ...pl, canvas: clearMembers(pl.canvas), presets: pl.presets.map(clearMembers) }));
  };

  const deleteMaterial = (id) => {
    for (const job of running) {
      if (job.meta.id === id && job.meta.reviseMaterial) job.controller.abort();
    }
    setPlan((pl) => ({
      ...pl,
      palette: {
        entities: pl.palette.entities.filter((e) => e.id !== id),
        behaviors: pl.palette.behaviors.filter((b) => b.id !== id),
        alternatives: pl.palette.alternatives
          .map((a) => ({
            ...a,
            replaces: a.replaces.filter((x) => x !== id),
            with: a.with.filter((x) => x !== id),
            links: a.links.filter((l) => l.from !== id && l.to !== id),
          }))
          .filter((a) => a.replaces.length || a.with.length),
      },
      presets: pl.presets.map((p) => removeFromPreset(p, [id])),
      canvas: removeFromPreset(pl.canvas, [id]),
    }));
    setSelectedId(null);
  };

  const newMaterial = (type) => {
    const id = newMaterialId(plan, type);
    const base = { id, name: '', description: '', thumbnail_code: '' };
    const item = type === 'entity' ? { ...base, kind: 'primitive', appearance: '' } : { ...base, tags: [], mechanism: '' };
    setPlan((pl) => addPaletteMaterial(pl, type, item));
    addMaterialToPreset(id);
    setSelectedId(id);
    setTab('node');
  };

  const newAlternative = () => {
    const id = newMaterialId(plan, 'alt');
    const from = selectedId && findMaterial(plan, selectedId) ? [selectedId] : [];
    setPlan((pl) => ({ ...pl, palette: { ...pl.palette, alternatives: [...pl.palette.alternatives, { id, description: '', replaces: from, with: [], links: [] }] } }));
    setSelectedId(id);
    setTab('node');
  };

  const deleteAlternative = (id) => {
    setPlan((pl) => ({ ...pl, palette: { ...pl.palette, alternatives: pl.palette.alternatives.filter((a) => a.id !== id) } }));
    setSelectedId(null);
  };

  // ---- presets: assemblies of palette materials, only loaded onto the canvas ----
  // Loading replaces what is on the canvas (one undo); the preset itself never changes.
  const loadPreset = (id) => {
    const p = plan.presets.find((x) => x.id === id);
    if (!p) return;
    setUndoStack((st) => [...st.slice(-29), { presetId: pid, preset: structuredClone(preset), positions: { ...positions.current[pid] }, label: `load “${p.name}”` }]);
    positions.current[pid] = { ...(positions.current[p.id] || {}) };
    setPlan((pl) => ({ ...pl, canvas: canvasFrom(p) }));
    setSelectedId(null);
    setPlanSeq((n) => n + 1);
  };

  // What is on the canvas, kept as a new preset (with its node positions); the canvas then counts as loaded from it.
  const saveCanvasAsPreset = () => {
    const name = window.prompt('Name of the new preset', loadedFrom ? `${loadedFrom.name} variant` : `Preset ${plan.presets.length + 1}`);
    if (name == null) return;
    const p = { ...blankPreset(plan.presets, name.trim() || undefined), concept: preset.concept, entities: structuredClone(preset.entities), behaviors: structuredClone(preset.behaviors) };
    positions.current[p.id] = { ...positions.current[pid] };
    setPlan((pl) => ({ ...pl, presets: [...pl.presets, p], canvas: { ...pl.canvas, from: p.id } }));
  };

  const renamePreset = (id, name) => setPlan((pl) => ({ ...pl, presets: pl.presets.map((p) => (p.id === id ? { ...p, name } : p)) }));
  const deletePreset = (id) => {
    const p = plan.presets.find((x) => x.id === id);
    if (!p || !window.confirm(`Delete the preset “${p.name}”? The canvas stays as it is.`)) return;
    delete positions.current[id];
    setPlan((pl) => ({ ...pl, presets: pl.presets.filter((x) => x.id !== id), canvas: pl.canvas.from === id ? { ...pl.canvas, from: null } : pl.canvas }));
  };

  const genJob = genJobs.find((j) => j.meta.presetId === pid);
  const checkJob = running.find((j) => j.task === 'check' && j.meta.presetId === pid);
  const shownCheck = check && check.presetId === pid ? check : null;
  const checkStale = shownCheck && shownCheck.basis !== JSON.stringify([prompt, structureForLLM(resolved)]);
  const nodeWarnings = flash?.ids || null;
  const hasPlan = plan.palette.entities.length + plan.palette.behaviors.length > 0;
  const hasPreset = resolved.entities.length + resolved.behaviors.length > 0;

  return (
    <div className="app">
      <header>
        <div className="brand">lensV3</div>
        <textarea
          key={flash?.prompt ? flash.key : 'prompt'}
          className={`prompt ${flash?.prompt ? 'warn-flash' : ''}`}
          title={flash?.prompt ? 'A conflict involves the prompt itself — see the issues list' : undefined}
          rows={2}
          placeholder="Describe the artwork…"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) runPlan();
          }}
        />
        <button className="primary" onClick={runPlan} disabled={!!planJob || !prompt.trim()}>
          {planJob ? (
            <>
              Designing… <Elapsed since={planJob.started} />
            </>
          ) : (
            'Design structure'
          )}
        </button>
        <button className="primary accent" onClick={generate} disabled={!hasPreset || !!genJob}>
          {genJob ? (
            <>
              Generating… <Elapsed since={genJob.started} />
            </>
          ) : (
            'Generate'
          )}
        </button>
        <button onClick={() => setHistoryOpen(true)} title="Restore an earlier state from the AI logs (ai-logs/)">
          History
        </button>
      </header>
      <JobsBar jobs={jobs} onCancel={cancelJob} />
      {beforeRestore && (
        <div className="restore-banner">
          <span>
            {beforeRestore.label || (
              <>
                Restored from <code>{beforeRestore.file}</code>
              </>
            )}
            {beforeRestore.notes.map((n, i) => (
              <em key={i}> {n}</em>
            ))}
          </span>
          <button onClick={undoRestore}>{beforeRestore.label ? '↶ Undo' : '↶ Back to the state before restoring'}</button>
          <button className="ghost" onClick={() => setBeforeRestore(null)}>
            Keep
          </button>
        </div>
      )}
      {historyOpen && <HistoryPanel onRestore={restoreFromHistory} onClose={() => setHistoryOpen(false)} />}
      {error && (
        <div className="error-banner">
          <pre>{error}</pre>
          <button onClick={() => setError(null)}>×</button>
        </div>
      )}
      <main className={lensOpen ? 'lens-mode' : ''}>
        {!lensOpen && (
          <PalettePanel
            plan={plan}
            preset={preset}
            selectedId={selectedId}
            busyIds={busyIds}
            onSelect={(id) => {
              setSelectedId(id);
              setTab('node');
            }}
            onAdd={(id) => addMaterialToPreset(id)}
            onNew={newMaterial}
            onCreate={createPaletteMaterial}
            creatingTypes={new Set(running.filter((j) => j.meta.createInPalette).map((j) => j.task === 'entity_design' ? 'entity' : 'behavior'))}
            onApplyAlt={applyAlt}
            onNewAlt={newAlternative}
          />
        )}
        <section className="graph">
          {hasPlan && (
            <div className="graph-bar">
              <div className="preset-tabs">
                <span className="muted small" title="A preset is an assembly of palette materials. Loading one puts it on the canvas; the preset itself never changes.">
                  Load preset
                </span>
                {plan.presets.map((p) => (
                  <button
                    key={p.id}
                    className={p.id === preset?.from ? 'on' : ''}
                    onClick={() => loadPreset(p.id)}
                    title={`${p.concept ? `${p.concept}\n\n` : ''}Load onto the canvas (replaces what is on it; ⌘Z undoes)`}
                  >
                    {p.name}
                    {p.id === preset?.from && canvasEdited && <span className="muted" title="The canvas has changed since this preset was loaded"> · edited</span>}
                  </button>
                ))}
                <button className="ghost" onClick={saveCanvasAsPreset} disabled={!hasPreset} title="Keep what is on the canvas as a new preset">
                  + save canvas as preset
                </button>
              </div>
              <div className="row">
                <button onClick={runCheck} disabled={!hasPreset || !!checkJob} title="Look for contradictions in the canvas's structure and the prompt">
                  {checkJob ? (
                    <>
                      Checking… <Elapsed since={checkJob.started} />
                    </>
                  ) : (
                    '⚠ Check conflicts'
                  )}
                </button>
                {lastUndo && (
                  <button onClick={undoApply} title={`Undo: ${lastUndo.label}  (⌘Z)`}>
                    ↶ Undo{undoStack.length > 1 ? ` (${undoStack.length})` : ''}
                  </button>
                )}
                <button
                  className={lensOpen ? 'on' : ''}
                  onClick={() => setLensOpen((v) => !v)}
                  disabled={!outputs[pid] && !lensOpen}
                  title={outputs[pid] ? 'Look into the logic behind something in the artwork and reshape it' : 'Generate the artwork first'}
                >
                  ◎ Lens
                </button>
                <button className="ghost" onClick={() => setLayoutVersion((v) => v + 1)}>
                  Tidy layout
                </button>
              </div>
            </div>
          )}
          {!hasPlan && !planJob && <div className="graph-empty">Design an artwork or create materials in the palette.</div>}
          {planJob && !hasPlan && (
            <div className="graph-empty">
              The model is designing the palette and presets… <Elapsed since={planJob.started} />
            </div>
          )}
          <div className="flow">
            {hasPlan && (preset?.concept || plan.title) && (
              <div className="plan-title">
                <strong>{plan.title}</strong>
                <span>{preset?.concept || plan.concept}</span>
              </div>
            )}
            <ReactFlowProvider key={`${planSeq}:${pid}`}>
              <GraphView
                graph={resolved}
                badges={badges}
                warnings={nodeWarnings}
                highlight={lensHighlight}
                ghost={lensGhost}
                fitKey={lensOpen}
                flashKey={flash?.key}
                busyIds={busyIds}
                layoutVersion={layoutVersion}
                positionsRef={presetPositions}
                onSelect={(id) => {
                  if (id) {
                    setSelectedId(id);
                    setTab('node');
                  }
                }}
                onConnectLink={connect}
                onDeleteLinks={deleteLinks}
                onDeleteNodes={removeNodes}
                onDropMaterial={addMaterialToPreset}
              />
            </ReactFlowProvider>
            {shownCheck && (
              <IssuesPanel
                key={shownCheck.basis}
                check={shownCheck}
                presetName="Canvas"
                stale={checkStale}
                nameOf={nodeName}
                onFlash={(i) => flashIssues(i == null ? shownCheck.issues : [shownCheck.issues[i]])}
                onClose={() => {
                  setCheck(null);
                  setFlash(null);
                }}
              />
            )}
          </div>
        </section>
        {lensOpen ? (
          <LensPanel
            key={artworkRevision}
            presetName="Canvas"
            output={outputs[pid] || null}
            session={lensSession}
            jobs={{
              lensBusy: running.some((j) => j.task.startsWith('lens_')),
              ideas: running.find((j) => j.task === 'lens_debug' && j.meta.source === 'artwork' && j.meta.presetId === pid),
              customCard: running.find((j) => j.task === 'lens_ideas' && j.meta.custom && j.meta.presetId === pid),
              build: running.find((j) => j.task === 'lens_build' && j.meta.presetId === pid),
              repair: running.find((j) => j.task === 'lens_repair' && j.meta.presetId === pid),
              apply: running.find((j) => j.task === 'lens_apply' && j.meta.presetId === pid),
              zoom: running.find((j) => isZoomJob(j) && j.meta.parent == null && j.meta.customAt == null && j.meta.presetId === pid && j.meta.index === lensSession?.active),
              customOptions: running.filter((j) => isZoomJob(j) && j.meta.customAt != null && j.meta.presetId === pid && j.meta.index === lensSession?.active),
              zoomLevels: running.filter((j) => isZoomJob(j) && j.meta.parent != null && j.meta.presetId === pid && j.meta.index === lensSession?.active),
              editOptions: running.find((j) => j.task === 'lens_edit_options' && j.meta.presetId === pid && j.meta.index === lensSession?.active),
              edit: running.find((j) => j.task === 'lens_edit' && j.meta.presetId === pid && j.meta.index === lensSession?.active),
              levels: running.filter((j) => (j.task === 'lens_zoom_level' || j.task === 'lens_debug_level') && j.meta.presetId === pid && j.meta.index === lensSession?.active),
            }}
            nameOf={nodeName}
            onInspect={inspectLens}
            onRegenerateTargets={regenerateTargets}
            onBuild={(i) => buildLens(i)}
            onCustomCard={addCustomCard}
            onCustomZoomOption={addCustomZoomOption}
            onOpenCard={(i) => setLens((l) => ({ ...l, active: i }))}
            onCloseCard={() => {
              setLens((l) => ({ ...l, active: null }));
              setLensTool([]);
              setLensFocus([]);
            }}
            onApply={applyLens}
            onRepair={repairLens}
            onZoom={zoomLens}
            onZoomLevel={pickZoomLevel}
            onGenerateChanges={generateChanges}
            onExitZoom={exitZoom}
            onRevisitZoom={revisitLensZoom}
            onForgetZoom={forgetLensZoom}
            onEdit={editLens}
            onEditPick={pickEditOption}
            onEditDismiss={dismissEditOptions}
            onUndoEdit={undoLensEdit}
            onClose={() => {
              setLensOpen(false);
              setLensHover(null);
              setLensHoverCard(null);
            }}
            onHover={(ids, card) => {
              setLensHover(ids);
              setLensHoverCard(card ?? null);
            }}
            onTool={setLensTool}
            onFocus={setLensFocus}
          />
        ) : (
        <aside className={tab === 'output' ? 'wide' : ''}>
          {hasPlan && tab !== 'output' && (
            <MiniPreview
              key={pid}
              presetName="Canvas"
              output={outputs[pid] || null}
              generatingJob={genJob}
              canGenerate={hasPreset}
              onGenerate={generate}
              onOpen={() => setTab('output')}
              onLens={outputs[pid] ? () => setLensOpen(true) : null}
            />
          )}
          <nav className="tabs">
            <button className={tab === 'node' ? 'on' : ''} onClick={() => setTab('node')}>
              Structure
            </button>
            <button className={tab === 'output' ? 'on' : ''} onClick={() => setTab('output')}>
              Output
            </button>
          </nav>
          <div className="panel">
            {tab === 'node' ? (
              <Inspector
                plan={plan}
                preset={preset}
                resolved={resolved}
                selectedId={selectedId}
                busyIds={busyIds}
                onSelect={setSelectedId}
                onChangeMaterial={changeMaterial}
                onChangeAlternative={changeAlternative}
                onApplyAlt={applyAlt}
                onDeleteAlternative={deleteAlternative}
                onNewAlt={newAlternative}
                onChangeLinks={changeLinks}
                onChangeMeta={(patch) => setPlan((p) => ({ ...p, ...patch }))}
                onChangePreset={(patch) => updatePreset((p) => ({ ...p, ...patch }))}
                onSetKind={setKind}
                onRedraw={redraw}
                onDesignMaterial={designMaterial}
                onReviseMaterial={reviseMaterial}
                designJobs={new Map(running.filter((j) => j.task === 'entity_design' || j.task === 'behavior_design').map((j) => [j.meta.id, j]))}
                onAddToPreset={(id) => addMaterialToPreset(id)}
                onRemoveFromPreset={(id) => removeNodes([id])}
                onDeleteMaterial={deleteMaterial}
                onOpenLens={outputs[pid] ? openSavedLens : null}
                onDeleteLens={deleteSavedLens}
                onRenamePreset={renamePreset}
                onDeletePreset={deletePreset}
              />
            ) : (
              <OutputPanel
                key={pid}
                presetName="Canvas"
                output={outputs[pid] || null}
                size={size}
                onSize={setSize}
                canGenerate={hasPreset}
                generatingJob={genJob}
                onGenerate={generate}
                repairingJob={repairJob}
                onRepair={repair}
                onCodeEdit={(code) => {
                  if (code === outputs[pid]?.code) return;
                  resetArtworkLens();
                  setOutputs((o) => ({ ...o, [pid]: { ...o[pid], code } }));
                }}
              />
            )}
          </div>
        </aside>
        )}
      </main>
    </div>
  );
}
