import { useEffect, useState } from 'react';
import { TAGS, findMaterial, presetHas } from '../structure.js';
import SketchFrame from './SketchFrame.jsx';
import { lensesOf } from '../lens.js';

function Field({ label, children, note }) {
  return (
    <label className="field">
      <span>
        {label}
        {note}
      </span>
      {children}
    </label>
  );
}

function ThumbEditor({ item, busy, onApply, onRedraw, note }) {
  const code = item.thumbnail_code ?? '';
  const [draft, setDraft] = useState(code);
  const [runKey, setRunKey] = useState(0);
  useEffect(() => setDraft(code), [item.id, code]);
  const dirty = draft !== code;
  return (
    <div className="section">
      <div className="thumb-large">
        <SketchFrame code={item.thumbnail_code} runKey={runKey} className="thumb-frame-large" title="thumbnail preview" />
      </div>
      <div className="row">
        <button onClick={onRedraw} disabled={busy}>
          {busy ? 'Drawing…' : 'Redraw with AI'}
        </button>
        <button onClick={() => setRunKey((k) => k + 1)}>Restart</button>
      </div>
      <Field label="Thumbnail code" note={note}>
        <textarea className="code" rows={12} value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} />
      </Field>
      {dirty && (
        <div className="row">
          <button className="primary" onClick={() => onApply(draft)}>
            Apply code
          </button>
          <button onClick={() => setDraft(code)}>Revert</button>
        </div>
      )}
    </div>
  );
}

function Overview({ plan, preset, onChangeMeta, onChangePreset, onRenamePreset, onDeletePreset }) {
  return (
    <div className="inspector">
      <h3>Artwork</h3>
      <Field label="Title">
        <input value={plan.title} onChange={(e) => onChangeMeta({ title: e.target.value })} />
      </Field>
      <Field label="Concept">
        <textarea rows={4} value={plan.concept} onChange={(e) => onChangeMeta({ concept: e.target.value })} />
      </Field>
      {preset && (
        <div className="section">
          <h3>Canvas</h3>
          <Field label="Reading (sent with the structure; empty: the artwork's concept)">
            <textarea rows={4} value={preset.concept} onChange={(e) => onChangePreset({ concept: e.target.value })} />
          </Field>
        </div>
      )}
      {plan.presets.length > 0 && (
        <div className="section">
          <h3>Presets</h3>
          <div className="muted small">Assemblies of palette materials. Loading one puts it on the canvas; editing the canvas never changes a preset.</div>
          {plan.presets.map((p) => (
            <div key={p.id} className="row">
              <input value={p.name} onChange={(e) => onRenamePreset(p.id, e.target.value)} />
              <button className="danger" onClick={() => onDeletePreset(p.id)}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="muted small">
        Click a node or a palette card to edit it. Drag a palette card onto the canvas to add it. Drag from a behavior's right handle
        to an entity to make it a target; drag from an entity to another entity to make it a member of that collection. Select a node
        or edge and press Delete to remove it from the canvas (the material stays in the palette).
      </p>
    </div>
  );
}

export default function Inspector(props) {
  const { plan, preset, resolved, selectedId, busyIds, onSelect } = props;

  const found = selectedId ? findMaterial(plan, selectedId) : null;
  if (!found) return <Overview {...props} />;

  const { item, type } = found;
  const isEntity = type === 'entity';
  const inPreset = presetHas(preset, item.id);
  const designJob = props.designJobs.get(item.id);

  const shown = item;
  const set = (patch) => props.onChangeMaterial(item.id, patch);

  return (
    <div className="inspector">
      <div className="inspector-head">
        <h3>
          <span className={`badge badge-${type}`}>{type}</span> {item.id}
        </h3>
        <button onClick={() => onSelect(null)}>Close</button>
      </div>

      <div className="section preset-box">
        <div className="row spread">
          <strong>{inPreset ? 'On the canvas' : 'Not on the canvas'}</strong>
          {inPreset ? (
            <button onClick={() => props.onRemoveFromPreset(item.id)}>Remove from canvas</button>
          ) : (
            <button className="primary" onClick={() => props.onAddToPreset(item.id)}>
              Add to canvas
            </button>
          )}
        </div>
      </div>

      <div className="section">
        <div className="row spread">
          <span />
          <button
            className="small"
            disabled={!props.onDesignMaterial || !!designJob || !(shown.name.trim() || shown.description.trim())}
            onClick={async () => {
              const r = await props.onDesignMaterial(item.id, shown, type);
              if (!r) return;
              const name = shown.name.trim() ? shown.name : r.name;
              set(isEntity ? { name, description: r.description, appearance: r.appearance } : { name, tags: r.tags, description: r.description, mechanism: r.mechanism });
            }}
            title={`Write a name or a short description, then let the AI fill in ${isEntity ? 'description and appearance' : 'tags, description and mechanism'} to fit this artwork`}
          >
            {designJob && !designJob.meta.reviseMaterial ? 'Autocompleting…' : '✦ Autocomplete with AI'}
          </button>
        </div>
        <Field label="Name">
          <input value={shown.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        {isEntity ? (
          <>
            <Field label="Kind">
              <select value={shown.kind} onChange={(e) => props.onSetKind(item.id, e.target.value)}>
                <option value="primitive">primitive</option>
                <option value="collection">collection</option>
              </select>
            </Field>
            <Field label="Description">
              <textarea rows={4} value={shown.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Appearance">
              <textarea rows={5} value={shown.appearance} onChange={(e) => set({ appearance: e.target.value })} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Tags">
              <div className="tags">
                {TAGS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`tag tag-${t} ${shown.tags.includes(t) ? 'on' : 'off'}`}
                    onClick={() => set({ tags: shown.tags.includes(t) ? shown.tags.filter((x) => x !== t) : [...shown.tags, t] })}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Description">
              <textarea rows={4} value={shown.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Mechanism">
              <textarea rows={6} value={shown.mechanism} onChange={(e) => set({ mechanism: e.target.value })} />
            </Field>
          </>
        )}
      </div>

      {lensesOf(item).length ? (
        <div className="section">
          <Field label={`Lenses (saved with this fork) · ${lensesOf(item).length}`}>
            {item.forked_from && <div className="muted small">Forked from {findMaterial(plan, item.forked_from)?.item.name || item.forked_from}</div>}
          </Field>
          <div className="saved-lenses">
            {lensesOf(item).map((l, i) => (
              <div key={`${l.saved_at}-${i}`} className="saved-lens">
                <div className="saved-lens-text">
                  <div className="small">{l.card.title}</div>
                  {l.shown && <div className="muted small">zoom: {l.shown}</div>}
                  {l.saved_at && <div className="muted small">{new Date(l.saved_at).toLocaleString()}</div>}
                </div>
                <button disabled={!props.onOpenLens} onClick={() => props.onOpenLens(item.id, i)} title={props.onOpenLens ? 'Open its tools again' : 'Run the sketch first'}>
                  ⑂ Open
                </button>
                <button
                  className="ghost"
                  onClick={() => window.confirm(`Delete the saved lens "${l.card.title}" from this node?`) && props.onDeleteLens(item.id, i)}
                  title="Delete this saved lens"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="muted small">Each opens on the artwork as it was when it was saved.</div>
        </div>
      ) : null}

      {shown.artist_data ? (
        <div className="section">
          <Field label="Hand-made data (from a lens)">
            <pre className="artist-data">{shown.artist_data.length > 600 ? `${shown.artist_data.slice(0, 600)}…` : shown.artist_data}</pre>
          </Field>
          <button className="ghost small" onClick={() => set({ artist_data: '' })} title="Generate will no longer use this data">
            Remove data
          </button>
        </div>
      ) : null}

      <ThumbEditor
        item={shown}
        busy={busyIds.has(item.id)}
       
        onApply={(code) => set({ thumbnail_code: code })}
        onRedraw={() => props.onRedraw(item.id)}
      />

      <div className="row">
        <button className="danger" onClick={() => props.onDeleteMaterial(item.id)}>
          Delete from palette
        </button>
      </div>
    </div>
  );
}
