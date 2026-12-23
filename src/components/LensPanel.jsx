import { useCallback, useEffect, useRef, useState } from 'react';
import SketchFrame from './SketchFrame.jsx';
import LensFrame from './LensFrame.jsx';
import HandDemonstration from './HandDemonstration.jsx';
import { Elapsed } from './Jobs.jsx';
import AnnotationLayer from './AnnotationLayer.jsx';
import { isTargetShown, shownProgram, svgDataUrl, zoomKeys, zoomOption } from '../lens.js';
import { COLORS, buildAnnotation } from '../annotate.js';

export default function LensPanel({
  presetName,
  output,
  session,
  jobs,
  nameOf,
  onInspect,
  onRegenerateTargets,
  onApply,
  onRepair,
  onDebug,
  onZoomLevel,
  onGenerateChanges,
  onCustomZoomOption,
  onExitZoom,
  onCommitZoom,
  onRevisitZoom,
  onForgetZoom,
  onEdit,
  onUndoEdit,
  onEditPick,
  onEditDismiss,
  onClose,
  onHover,
  onTool,
  onFocus,
}) {
  const [concern, setConcern] = useState(session?.concern || '');
  const [overlay, setOverlay] = useState(true);
  const [handGuide, setHandGuide] = useState(true);
  const [compare, setCompare] = useState(false);
  const [tools, setTools] = useState([]);
  const [tool, setTool] = useState(null);
  const [animated, setAnimated] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [error, setError] = useState(null);
  const captureRef = useRef(null);
  const handInputRef = useRef(null);
  const [marks, setMarks] = useState(session?.annotation?.marks || []);
  const [lensMarks, setLensMarks] = useState([]);
  const [lensSize, setLensSize] = useState(null);
  const lensSnapRef = useRef(null);
  const onLensSize = useCallback((w, h) => setLensSize([w, h]), []);
  const [annotating, setAnnotating] = useState(false);
  const [penMode, setPenMode] = useState('pen');
  const [penColor, setPenColor] = useState(COLORS[0].value);
  const [sketchSize, setSketchSize] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const snapRef = useRef(null);
  const onSize = useCallback((w, h) => setSketchSize([w, h]), []);

  const active = session?.active ?? null;
  const card = active != null ? session.cards[active] : null;
  const built = active != null ? session.built[active] : null;
  const zoom = built?.zoom || null;
  const inspection = zoom?.source === 'artwork';
  const targetShown = isTargetShown(zoom);
  const activeOption = zoomOption(zoom, zoom?.current);
  const targetKey = zoom ? zoomKeys(zoom.current)[0] ?? null : null;
  const target = targetKey == null ? null : zoomOption(zoom, targetKey);
  const pendingChanges = target && jobs.zoomLevels?.some((j) => j.meta.zoomId === zoom.id && j.meta.parent === targetKey);
  const program = shownProgram(built);
  const [debugQuery, setDebugQuery] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const pastZooms = built?.zoomHistory || [];
  const inInspection = inspection || pastZooms.some((z) => z.source === 'artwork');
  const savedStates = useRef(new Map());
  const onLensState = useCallback((text, code) => savedStates.current.set(code, text), []);

  useEffect(() => {
    setLensMarks([]);
    setTools([]);
    setTool(null);
    setError(null);
    setCompare(false);
    onFocus([]);
  }, [program?.code]);

  useEffect(() => {
    const t = tools.find((x) => x.id === tool);
    onTool(t ? t.node_ids : []);
  }, [tool, tools]);

  const onTools = useCallback((list, initial) => {
    setTools(list);
    setTool((cur) => (list.some((t) => t.id === cur) ? cur : initial));
  }, []);
  const onLensError = useCallback((m) => setError((prev) => prev || m), []);

  const captureState = async () => {
    const saved = program?.code ? savedStates.current.get(program.code) ?? program.startState ?? null : null;
    if (!showLens || !captureRef.current) return saved;
    const c = await captureRef.current();
    if (c.state != null) savedStates.current.set(program.code, c.state);
    return c.state ?? saved;
  };
  const takeLensAnnotation = async () => {
    if (!lensMarks.length || !lensSize) return null;
    setPreparing(true);
    try {
      const snap = lensSnapRef.current ? await lensSnapRef.current() : { error: 'the lens is not shown' };
      return await buildAnnotation(snap, lensMarks, lensSize, 'the lens (the artwork with the lens overlays)');
    } finally {
      setPreparing(false);
      setAnnotating(false);
      setLensMarks([]);
    }
  };
  const startDebug = async () => {
    if (jobs.zoom || !program || targetShown || preparing) return;
    const state = await captureState();
    onDebug(debugQuery.trim(), state, await takeLensAnnotation());
  };
  const pickOption = (key) => {
    if (!zoom || key === zoom.current) return;
    onZoomLevel(key);
  };
  const [editRequest, setEditRequest] = useState('');
  const editOptions = program?.editOptions || null;
  const editJob = jobs.edit && (jobs.edit.meta.level ?? null) === (zoom ? zoom.current : null) ? jobs.edit : null;
  const canEdit = !!program && !targetShown && !program.base && !jobs.edit && !jobs.editOptions && !preparing && !pendingChanges;
  const editTools = async () => {
    const request = editRequest.trim() || (lensMarks.length ? 'Change the tools for what I marked on the lens.' : '');
    if (!canEdit || !request) return;
    const state = await captureState();
    onEdit(request, tools, tool, state, await takeLensAnnotation());
    setEditRequest('');
  };
  const addOwnOption = (parent, idea) => onCustomZoomOption(parent, idea);
  const customJob = (parent) => (jobs.customOptions || []).find((j) => j.meta.zoomId === zoom?.id && j.meta.customAt === parent);
  const levelJob = (key) => jobs.levels.find((j) => j.meta.zoomId === zoom?.id && j.meta.level === key);
  const layoutJob = (key) => (jobs.zoomLevels || []).find((j) => j.meta.zoomId === zoom?.id && j.meta.parent === key);
  const changeStatus = (parent, word = 'changes') => {
    const pending = layoutJob(parent);
    if (pending) return <p className="muted small" role="status">Generating {word}… <Elapsed since={pending.started} /></p>;
    return !zoom.options[parent] && <button type="button" onClick={() => onGenerateChanges(parent)}>Generate {word}</button>;
  };
  const zoomRows = zoom ? ['', ...zoomKeys(zoom.current)] : [];
  const lvLabel = (depth) => (depth === 0 ? 'Cause' : 'Fix');
  const currentLevelJob = zoom ? levelJob(zoom.current) : null;

  const apply = async () => {
    if (!program || targetShown || jobs.apply || pendingChanges) return;
    const captured = compare || !captureRef.current ? { state: null, error: 'the lens is not running (Original view)' } : await captureRef.current();
    if (captured.error && !window.confirm(`The lens could not report what you set with its tools (${captured.error}).\nApply anyway, using the program's starting values?`)) return;
    onApply(captured);
  };

  const commit = async () => {
    if (jobs.commit || !program || program.base) return;
    const captured = compare || !captureRef.current ? { state: null, error: 'the lens is not running (Original view)' } : await captureRef.current();
    if (captured.error && !window.confirm(`The lens could not report what you set with its tools (${captured.error}).\nCommit anyway, using the change's starting values?`)) return;
    onCommitZoom(captured);
  };

  const selectedTool = tools.find((t) => t.id === tool);
  const handTool = selectedTool?.interaction === 'demonstration'
    ? selectedTool
    : tools.find((t) => t.interaction === 'demonstration');
  const hint = selectedTool?.hint;
  const showLens = !!program && !compare;
  const canAnnotate = showLens ? !!lensSize : !!output && !!sketchSize;
  const shownMarks = showLens ? lensMarks : marks;
  const shownCode = showLens ? program.code : output?.code || '';
  const setShownMarks = showLens ? setLensMarks : setMarks;

  useEffect(() => {
    setMarks(session?.annotation?.marks || []);
  }, [session?.annotation]);
  useEffect(() => {
    if (!canAnnotate) setAnnotating(false);
  }, [canAnnotate]);
  useEffect(() => setAnnotating(false), [showLens]);

  const inspect = async () => {
    if (preparing || jobs.lensBusy) return;
    let annotation = null;
    if (sketchSize && (marks.length || snapRef.current)) {
      setPreparing(true);
      try {
        const snap = snapRef.current ? await snapRef.current() : { error: 'the artwork is not shown' };
        annotation = await buildAnnotation(snap, marks, sketchSize);
      } finally {
        setPreparing(false);
      }
    }
    setAnnotating(false);
    onInspect(concern.trim() || 'What is going on where I marked the canvas?', annotation);
  };
  const canInspect = (concern.trim() || marks.length) && !jobs.lensBusy && !preparing && output;

  const debugPanel = zoom && !inspection && (
    <div className="lens-zoom">
      <div className="lens-zoom-head">
        <button className="ghost small lens-zoom-fold" onClick={() => setPanelOpen((o) => !o)} title={panelOpen ? 'Fold the Debug Zoom panel' : 'Unfold the Debug Zoom panel'}>
          {panelOpen ? '▾' : '▸'}
        </button>
        <span className="lens-label">Debug Zoom</span> <strong>{zoom.query}</strong>
        {!panelOpen && zoom.current != null && <span className="muted small">· {zoomKeys(zoom.current).map((k) => zoomOption(zoom, k)?.name).join(' › ')}</span>}
        <span className="spacer" />
        {zoomKeys(zoom.current).length >= 2 && (
          <button
            className="primary accent small"
            onClick={commit}
            disabled={!zoom.built[zoom.current] || !!currentLevelJob || !!jobs.commit || !!jobs.edit || !!jobs.editOptions || !!jobs.repair}
            title="Build this fix into the lens it came from (Undo brings the old lens back)"
          >
            {jobs.commit ? (
              <>
                Committing… <Elapsed since={jobs.commit.started} />
              </>
            ) : (
              '✓ Commit to lens'
            )}
          </button>
        )}
        <button className="ghost small" onClick={onExitZoom}>
          {inInspection ? '← inspection' : '← back to lens'}
        </button>
      </div>
      {panelOpen && (
        <div className="lens-zoom-body">
          {zoomRows.map((parent, depth) => {
            const level = zoom.options[parent];
            const picked = zoomKeys(zoom.current)[depth] ?? null;
            const change = depth === 1;
            if (change && (!level || layoutJob(parent))) {
              return (
                <div key={parent} className="lens-zoom-row lens-zoom-change-row">
                  <span className="lens-zoom-lv">{lvLabel(depth)}</span>
                  {changeStatus(parent, 'fixes')}
                </div>
              );
            }
            if (!level) return null;
            return (
              <div key={parent} className={`lens-zoom-row${change ? ' lens-zoom-change-row' : ''}`}>
                <span className="lens-zoom-lv">{lvLabel(depth)}</span>
                {!level.list.length && <span className="muted small">{depth === 0 ? 'No cause found.' : 'No fix found for this cause.'}</span>}
                <div className="lens-zoom-levels" style={{ gridTemplateColumns: `repeat(${level.list.length + 1}, 1fr)` }}>
                  {level.list.map((o, i) => {
                    const key = parent ? `${parent}.${i}` : String(i);
                    const src = svgDataUrl(o.thumbnail);
                    return (
                      <button
                        key={key}
                        className={`lens-zoom-level ${key === zoom.current ? 'on' : key === picked ? 'path' : ''}`}
                        onClick={() => pickOption(key)}
                        onMouseEnter={() => onHover(o.node_ids)}
                        onMouseLeave={() => onHover(null)}
                        title={depth === 0 ? 'Inspect this cause' : zoom.built[key] ? 'Show this fix' : 'Try this fix and shape it'}
                      >
                        <span className="lens-zoom-thumb">{src ? <img src={src} alt="" /> : null}</span>
                        <span className="lens-zoom-name">
                          <span className={`lens-zoom-dot ${zoom.built[key] ? 'built' : levelJob(key) ? 'building' : ''}`} />
                          {o.name}
                          {picked == null && i === level.suggested && <span className="lens-zoom-rec">{depth === 0 ? '유력' : '추천'}</span>}
                        </span>
                        <span className="lens-zoom-sum">{o.summary}</span>
                      </button>
                    );
                  })}
                  <OwnChoice
                    className="lens-zoom-level lens-own"
                    opener={depth === 0 ? 'More Cause' : 'More Fix'}
                    placeholder={depth === 0 ? 'A cause you suspect…' : 'Your own fix…'}
                    job={customJob(parent)}
                    onSubmit={(idea) => addOwnOption(parent, idea)}
                  />
                </div>
              </div>
            );
          })}
          {zoom.options['']?.list.length > 0 && zoom.current == null && <div className="muted small">Pick a cause to see it at work.</div>}
        </div>
      )}
    </div>
  );

  const lensControls = program && !targetShown && !compare && (
    <>
      <div className="lens-editbar">
        <input
          value={editRequest}
          onChange={(e) => setEditRequest(e.target.value)}
          disabled={!program || program.base}
          placeholder={
            program?.base
              ? 'Pick a change to edit its tools'
              : `Change the tools… e.g. ${tools.find((t) => t.id === tool)?.name ? `make “${tools.find((t) => t.id === tool).name}” finer` : 'add a tool that…'}`
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) editTools();
          }}
          title="Say how the tools should change: what one shows or does, a tool to add or remove. The selected tool is sent along."
        />
        <button disabled={!canEdit || !(editRequest.trim() || lensMarks.length)} onClick={editTools} title="Change the lens tools as written (marks drawn on the lens go along)">
          ✎ Edit tools
        </button>
        {program?.prev && !editJob && (
          <button className="ghost small" onClick={onUndoEdit} title="Go back to the tools before the last edit">
            ↶ Undo edit
          </button>
        )}
        {jobs.editOptions && (
          <span className="muted small">
            thinking of options… <Elapsed since={jobs.editOptions.started} />
          </span>
        )}
      </div>
      {editOptions && (
        <div className="lens-zoom">
          <div className="lens-zoom-head">
            <span className="lens-label">edit</span> <strong>{editOptions.vars.request}</strong>
            <span className="spacer" />
            <button className="ghost small" onClick={onEditDismiss} disabled={!!editJob} title="Keep the tools as they are">
              × cancel
            </button>
          </div>
          <div className="lens-zoom-levels" style={{ gridTemplateColumns: `repeat(${editOptions.options.length}, 1fr)` }}>
            {editOptions.options.map((o, i) => {
              const src = svgDataUrl(o.thumbnail);
              const building = editJob?.meta.optionsId === editOptions.id && editJob.meta.option === i;
              return (
                <button
                  key={i}
                  className={`lens-zoom-level ${i === editOptions.picked ? 'on' : ''}`}
                  onClick={() => onEditPick(i)}
                  disabled={!!editJob}
                  title="Generate this change"
                >
                  <span className="lens-zoom-thumb">{src ? <img src={src} alt="" /> : null}</span>
                  <span className="lens-zoom-name">
                    <span className={`lens-zoom-dot ${building ? 'building' : ''}`} />
                    {o.name}
                    {i === editOptions.suggested && <span className="lens-zoom-rec">추천</span>}
                  </span>
                  <span className="lens-zoom-sum">{o.summary}</span>
                </button>
              );
            })}
          </div>
          {!editJob && <div className="muted small">Pick one to generate it.</div>}
        </div>
      )}
      <div className="lens-zoombar">
        <input
          value={debugQuery}
          onChange={(e) => setDebugQuery(e.target.value)}
          placeholder="What looks wrong? (optional) e.g. they all bunch up at the edge"
          onKeyDown={(e) => {
            if (e.key === 'Enter') startDebug();
          }}
          title="What looks wrong or unexplained. Leave empty to debug this lens's own concern."
        />
        <button disabled={!!jobs.zoom || !program || preparing} onClick={startDebug} title="Lay out targets for what you described (marks drawn on the lens go along)">
          ⌕ Debug Zoom
        </button>
        {jobs.zoom && (
          <span className="muted small">
            debugging… <Elapsed since={jobs.zoom.started} />
          </span>
        )}
        {pastZooms.length > 0 && (
          <div className="lens-zoom-past">
            <span className="muted small">past Debug Zooms</span>
            {pastZooms.map((z) => (
              <span key={z.id} className="lens-zoom-chip">
                <button className="ghost small" onClick={() => onRevisitZoom(z.id)} title={`Go back to this as you left it${zoomOption(z, z.current) ? ` (“${zoomOption(z, z.current).name}”)` : ''}`}>
                  ↺ {z.source === 'artwork' ? 'inspect' : 'Debug Zoom'}: {z.query}
                  {zoomOption(z, z.current) ? <span className="muted"> · {zoomOption(z, z.current).name}</span> : null}
                </button>
                {z.source !== 'artwork' && (
                  <button className="ghost small" onClick={() => onForgetZoom(z.id)} title="Forget this Debug Zoom">
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </>
  );

  const inspectionChoices = (parent) => {
    const level = zoom.options[parent];
    const pending = layoutJob(parent);
    const custom = customJob(parent);
    const change = parent !== '';
    const suggestion = (
      <OwnChoice
        key={parent}
        className="lens-own lens-inspection-suggestion"
        opener={change ? 'More Change' : 'More Target'}
        placeholder={change ? 'What change would you make here?' : 'Which part would you look at?'}
        job={custom}
        rows={2}
        onSubmit={(idea) => addOwnOption(parent, idea)}
      />
    );
    return (
      <section className="lens-inspection-section" aria-label={change ? 'Changes' : 'Targets'}>
        <div className="lens-inspection-section-head">
          <h3>{change ? 'Change' : 'Target'}</h3>
          {change && level && !pending && (
            <button className="ghost small" onClick={() => onGenerateChanges(parent, true)} disabled={!!custom} title="Lay out the Changes for this Target again">
              ↻ Regenerate
            </button>
          )}
          {!change && (
            <button className="ghost small" onClick={onRegenerateTargets} disabled={!!jobs.ideas || jobs.lensBusy || preparing} title="Lay out the Targets again for the same request">
              {jobs.ideas?.meta.regenerate ? <>Regenerating… <Elapsed since={jobs.ideas.started} /></> : '↻ Regenerate'}
            </button>
          )}
        </div>
        {change && <p className="muted small">Options for {target.name}</p>}
        {change && changeStatus(parent)}
        {level && !pending && (
          <>
            {!level.list.length && <p className="muted small">{change ? 'No change found for this target.' : 'No target found.'}</p>}
            <div className="lens-inspection-choices">
              {level.list.map((option, i) => {
                const key = change ? `${parent}.${i}` : String(i);
                return (
                  <InspectionChoice
                    key={key}
                    option={option}
                    selected={change ? key === zoom.current : key === targetKey}
                    building={!!levelJob(key)}
                    onPick={() => pickOption(key)}
                    onHover={onHover}
                  />
                );
              })}
            </div>
            {suggestion}
          </>
        )}
      </section>
    );
  };

  const applyButton = (
    <button className="primary accent" onClick={apply} disabled={!!jobs.apply || !program || pendingChanges}>
      {jobs.apply ? (
        <>Applying… <Elapsed since={jobs.apply.started} /></>
      ) : (
        'Apply to nodes'
      )}
    </button>
  );

  return (
    <div className="lens">
      <div className="lens-head">
        <strong>◎ Lens</strong>
        <span className="muted">{presetName}</span>
        <span className="spacer" />
        <button className="ghost" onClick={onClose} title="Close the lens">
          ×
        </button>
      </div>
      <div className="lens-body">
        <div className="lens-stage-col" inert={!!jobs.ideas}>
          {output && (
            <div className="lens-toolbar">
              <button
                className={annotating ? 'on' : ''}
                disabled={!canAnnotate}
                onClick={() => setAnnotating((v) => !v)}
                title={showLens ? 'Draw and write on the lens to point at what your next edit or Debug Zoom is about (optional)' : 'Draw and write on the artwork to point at what your concern is about'}
              >
                ✎ Annotate
              </button>
              {annotating && (
                <>
                  <button className={penMode === 'pen' ? 'on' : ''} onClick={() => setPenMode('pen')} title="Freehand: circle, underline, draw arrows or paths">
                    Pen
                  </button>
                  <button className={penMode === 'text' ? 'on' : ''} onClick={() => setPenMode('text')} title="Click on the artwork to write a note">
                    Text
                  </button>
                  <span className="annot-colors">
                    {COLORS.map((c) => (
                      <button key={c.value} className={`annot-color ${penColor === c.value ? 'on' : ''}`} style={{ background: c.value }} onClick={() => setPenColor(c.value)} title={c.name} />
                    ))}
                  </span>
                </>
              )}
              <span className="spacer" />
              {shownMarks.length > 0 && (
                <>
                  <span className="muted small">
                    {shownMarks.length} mark{shownMarks.length > 1 ? 's' : ''}
                    {showLens ? ' · sent with the next edit or zoom' : ''}
                  </span>
                  <button onClick={() => setShownMarks((m) => m.slice(0, -1))} title="Remove the last mark">
                    Undo
                  </button>
                  <button onClick={() => setShownMarks([])} title="Remove all marks">
                    Clear
                  </button>
                </>
              )}
              <button className={showCode ? 'on' : ''} onClick={() => setShowCode((v) => !v)} title={showLens ? 'Show the source of the lens program shown' : 'Show the source of the artwork'}>
                {'</>'} Code
              </button>
            </div>
          )}
          {program && (
            <div className="lens-toolbar">
              {tools.map((t) => (
                <button key={t.id} className={`lens-tool ${t.id === tool ? 'on' : ''}`} disabled={compare} onClick={() => setTool(t.id)} title={t.hint}>
                  {t.name}
                </button>
              ))}
              {!tools.length && <span className="muted small">waiting for the lens tools…</span>}
              <span className="spacer" />
              {animated && !compare && showLens && (
                <button className={`lens-play ${playing ? '' : 'on'}`} onClick={() => setPlaying((v) => !v)} title={playing ? 'Pause the animation' : 'Play the animation'}>
                  {playing ? '❚❚ Pause' : '▶ Play'}
                </button>
              )}
              <label className="lens-check" title="Show or hide the lens layer (overlays, ghosts, handles)">
                <input type="checkbox" checked={overlay} disabled={compare} onChange={(e) => setOverlay(e.target.checked)} /> lens layer
              </label>
              <button className={compare ? 'on' : ''} onClick={async () => {
                if (!compare) await captureState();
                setCompare(!compare);
              }} title="Show the current artwork without the lens">
                {compare ? 'Show preview' : 'Original'}
              </button>
            </div>
          )}
          {(lensControls || (!compare && debugPanel)) && (
            <details key={inspection ? 'inspection' : 'zoom'} className="lens-preview-controls" open={!inspection}>
              <summary>Refine Lens</summary>
              <div className="lens-preview-controls-body">
                {lensControls}
                {!compare && debugPanel}
              </div>
            </details>
          )}
          <div className="lens-stage">
            {showLens && handTool && (
              <HandDemonstration
                key={`${zoom?.id}:${zoom?.current}:${handTool.id}`}
                toolId={handTool.id}
                active={tool === handTool.id}
                onSelect={() => setTool(handTool.id)}
                inputRef={handInputRef}
                guide={handGuide}
                onGuide={setHandGuide}
              />
            )}
            {showLens ? (
              <LensFrame
                code={program.code}
                overlay={overlay}
                handGuide={handGuide}
                tool={tool}
                playing={playing}
                onAnim={(a) => setAnimated(a)}
                onTools={onTools}
                onFocus={onFocus}
                onError={onLensError}
                captureRef={captureRef}
                handInputRef={handInputRef}
                savedState={savedStates.current.get(program.code) ?? program.startState ?? null}
                onState={onLensState}
                onSize={onLensSize}
                snapRef={lensSnapRef}
                className="lens-frame"
              />
            ) : activeOption && !program && !compare ? (
              <div className="muted pad">
                {currentLevelJob ? 'Generating the preview…' : 'Preview unavailable.'}
                {!currentLevelJob && (
                  <div>
                    <button className="primary accent" disabled={pendingChanges} onClick={() => onZoomLevel(zoom.current, true)}>
                      Retry preview
                    </button>
                  </div>
                )}
              </div>
            ) : output ? (
              <SketchFrame code={output.code} className="lens-frame" title="artwork" background="#f4f3ef" onSize={onSize} snapRef={snapRef} />
            ) : (
              <div className="muted pad">Generate the artwork first.</div>
            )}
            {showLens ? (
              <AnnotationLayer size={lensSize} marks={lensMarks} onChange={setLensMarks} active={annotating} mode={penMode} color={penColor} />
            ) : (
              output && <AnnotationLayer size={sketchSize} marks={marks} onChange={setMarks} active={annotating} mode={penMode} color={penColor} />
            )}
            {currentLevelJob && (
              <div className="lens-busy">
                building “{zoomOption(zoom, zoom.current)?.name}”… <Elapsed since={currentLevelJob.started} />
              </div>
            )}
            {editJob && showLens && (
              <div className="lens-busy">
                editing the tools: “{(editOptions?.options[editJob.meta.option]?.name || editJob.meta.request).slice(0, 40)}”… <Elapsed since={editJob.started} />
              </div>
            )}
          </div>
          {showCode && shownCode && (
            <div className="lens-code">
              <div className="row small muted">
                {showLens ? 'Lens program' : 'Artwork'} · {shownCode.split('\n').length} lines
                <span className="spacer" />
                <button className="ghost small" onClick={() => navigator.clipboard?.writeText(shownCode)} title="Copy the code">
                  Copy
                </button>
              </div>
              <textarea className="code" readOnly value={shownCode} spellCheck={false} />
            </div>
          )}
          {showLens && hint && <div className="lens-hint">{hint}</div>}
          {inspection && showLens && program.explanation && (
            <p className="lens-preview-note muted small">{program.explanation}</p>
          )}
          {showLens && error && (
            <div className="lens-error">
              <pre>{error}</pre>
              <button onClick={() => onRepair(error)} disabled={!!jobs.repair || pendingChanges}>
                {jobs.repair ? (
                  <>
                    Fixing… <Elapsed since={jobs.repair.started} />
                  </>
                ) : (
                  'Fix with AI'
                )}
              </button>
            </div>
          )}
        </div>

        <div className="lens-side">
          <div className="lens-concern">
            <textarea
              rows={3}
              placeholder="What would you like to change or understand? E.g. make the particles scatter as they flow."
              value={concern}
              onChange={(e) => setConcern(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey) && canInspect) inspect();
              }}
            />
            <button className="primary" disabled={!canInspect} onClick={inspect}>
              {preparing ? (
                'Capturing…'
              ) : jobs.ideas ? (
                <>
                  Inspecting… <Elapsed since={jobs.ideas.started} />
                </>
              ) : (
                'Inspect'
              )}
            </button>
          </div>

          {inspection && (
            <div className="lens-inspection-results" inert={!!jobs.ideas}>
              {inspectionChoices('')}
              {target && inspectionChoices(targetKey)}
              {activeOption && !targetShown && !layoutJob(targetKey) && <div className="lens-apply">{applyButton}</div>}
            </div>
          )}

          {card && !inspection && (
            <div className="lens-active">
              <div className="lens-card-title">{activeOption?.name ?? card.title}</div>
              {activeOption && (
                <>
                  <div className="small">{activeOption.summary}</div>
                  {!targetShown && <div className="muted small">Cause · {zoomOption(zoom, zoomKeys(zoom.current)[0])?.name}</div>}
                  {activeOption.inspect && (
                    <div className="lens-line small">
                      <span className="lens-label">inspect</span> <strong>{activeOption.inspect.name}</strong> · {activeOption.inspect.shows}
                    </div>
                  )}
                  {activeOption.tools.map((t, i) => (
                    <div key={i} className="lens-line small">
                      <span className="lens-label">tool</span> <strong>{t.name}</strong> · {t.gesture} → {t.effect}
                    </div>
                  ))}
                </>
              )}
              {program?.explanation && <p className="small">{program.explanation}</p>}
              {built && !targetShown && (
                <div className="lens-apply">
                  {applyButton}
                  <div className="muted small">Changed nodes are forked: the originals stay in the palette, and the forks take their place on the canvas.</div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

function InspectionChoice({ option, selected, building, onPick, onHover }) {
  const src = svgDataUrl(option.thumbnail);
  const hasHandTool = option.tools?.some((tool) => tool.interaction === 'demonstration');
  const tools = [
    option.inspect && { name: option.inspect.name, summary: option.inspect.shows },
    ...(option.tools || []).map(({ name, effect, gesture }) => ({ name, summary: effect || gesture })),
  ].filter((tool) => tool?.name);
  return (
    <button
      type="button"
      className="lens-inspection-choice"
      aria-pressed={selected}
      onClick={onPick}
      onMouseEnter={() => onHover(option.node_ids)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(option.node_ids)}
      onBlur={() => onHover(null)}
    >
      <span className="lens-inspection-thumb">{src && <img src={src} alt="" />}</span>
      <span className="lens-inspection-choice-text">
        <strong>{option.name}</strong>
        {hasHandTool && <span className="lens-inspection-camera">Hand camera</span>}
        <span>{option.summary}</span>
        {building && <span role="status">Building preview…</span>}
      </span>
      {tools.length > 0 && (
        <span className="lens-inspection-card-tools">
          <span className="lens-inspection-card-tools-label">Tools</span>
          <span className="lens-inspection-card-tools-list">
            {tools.map(({ name, summary }, index) => (
              <span key={index}>
                <strong>{name}</strong>{summary && <> · {summary}</>}
              </span>
            ))}
          </span>
        </span>
      )}
    </button>
  );
}

function OwnChoice({ className, opener, placeholder, job, rows = 3, onSubmit }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(!opener);
  const close = () => {
    setText('');
    if (opener) setOpen(false);
  };
  const submit = () => {
    const idea = text.trim();
    if (!idea || job) return;
    onSubmit(idea);
    close();
  };
  if (opener && !open && !job) {
    return (
      <button className="ghost small lens-own-opener" onClick={() => setOpen(true)}>
        + {opener}
      </button>
    );
  }
  return (
    <div className={className}>
      <textarea
        rows={rows}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={!!opener}
        disabled={!!job}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
          else if (e.key === 'Escape' && opener && !job) close();
        }}
      />
      {job ? (
        <span className="muted small">
          making… <Elapsed since={job.started} />
        </span>
      ) : (
        <span className="lens-own-actions">
          {opener && (
            <button className="ghost small" onClick={close}>
              Cancel
            </button>
          )}
          <button className="small" disabled={!text.trim()} onClick={submit} title="Design one from what you wrote (⌘↵)">
            + Make
          </button>
        </span>
      )}
    </div>
  );
}
