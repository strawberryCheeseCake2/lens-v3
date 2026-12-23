import { useState } from 'react';
import { Thumb } from './Nodes.jsx';
import { presetHas, findMaterial } from '../structure.js';

function Card({ plan, item, type, preset, selected, busy, onSelect, onAdd }) {
  const used = presetHas(preset, item.id);
  return (
    <div
      className={`pal-card ${type} ${used ? 'used' : ''} ${selected ? 'selected' : ''}`}
      draggable={!used}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/lensv3-material', item.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => onSelect(item.id)}
      title={used ? 'On the canvas' : 'Drag onto the canvas, or press +, to add it'}
    >
      <div className="pal-thumb">
        <Thumb code={item.thumbnail_code} busy={busy} />
      </div>
      <div className="pal-text">
        <div className="pal-name">{item.name || item.id}</div>
        <div className="pal-meta">
          {used ? <span className="pal-used">on canvas</span> : <span className="muted">not used</span>}
          {item.forked_from && (
            <span className="muted" title={`Forked from ${findMaterial(plan, item.forked_from)?.item.name || item.forked_from}`}>
              ⑂ fork
            </span>
          )}
        </div>
      </div>
      {!used && (
        <button
          className="pal-add"
          onClick={(e) => {
            e.stopPropagation();
            onAdd(item.id);
          }}
        >
          +
        </button>
      )}
    </div>
  );
}

function PromptCard({ type, busy, onCreate, onClose }) {
  const [draft, setDraft] = useState('');
  const entity = type === 'entity';
  const label = entity ? 'Describe an entity' : 'Describe a behavior';
  return (
    <form
      className={`pal-prompt ${type}`}
      onSubmit={async (event) => {
        event.preventDefault();
        const idea = draft.trim();
        if (busy || !idea) return;
        if (await onCreate(type, idea)) {
          setDraft((current) => (current.trim() === idea ? '' : current));
          onClose();
        }
      }}
    >
      <textarea
        autoFocus
        aria-label={label}
        placeholder={label + '…'}
        rows={2}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) onClose();
        }}
      />
      <button className="pal-new" type="submit" disabled={busy || !draft.trim()}>
        {busy ? 'Making…' : `✦ Make ${type}`}
      </button>
    </form>
  );
}

export default function PalettePanel({ plan, preset, selectedId, busyIds, creatingTypes, onSelect, onAdd, onCreate }) {
  const [composing, setComposing] = useState(() => new Set());
  const toggle = (type, open) =>
    setComposing((current) => {
      const next = new Set(current);
      if (open) next.add(type);
      else next.delete(type);
      return next;
    });
  const section = (label, list, type) => {
    const busy = creatingTypes.has(type);
    const open = busy || composing.has(type);
    return (
      <div className="pal-section">
        <div className="pal-head">
          <span>{label}</span>
          <button className="pal-new" onClick={() => toggle(type, !open)} disabled={busy} title={`Describe a new ${type}`}>
            {open ? 'Cancel' : '+ new'}
          </button>
        </div>
        {open && <PromptCard type={type} busy={busy} onCreate={onCreate} onClose={() => toggle(type, false)} />}
        {list.map((item) => (
          <Card
            key={item.id}
            plan={plan}
            item={item}
            type={type}
            preset={preset}
            selected={selectedId === item.id}
            busy={busyIds.has(item.id)}
            onSelect={onSelect}
            onAdd={onAdd}
          />
        ))}
      </div>
    );
  };
  return (
    <div className="palette">
      <div className="pal-title">Palette</div>
      {section('Entities', plan.palette.entities, 'entity')}
      {section('Behaviors', plan.palette.behaviors, 'behavior')}
    </div>
  );
}
