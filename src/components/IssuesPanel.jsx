import { useState } from 'react';

export default function IssuesPanel({ check, presetName, nameOf, onFlash, onClose, stale }) {
  const [openIdx, setOpenIdx] = useState(null);
  const { issues, summary } = check;
  return (
    <div className="issues">
      <div className="issues-head">
        <strong>
          {issues.length ? `⚠ ${issues.length} issue${issues.length > 1 ? 's' : ''}` : '✓ No conflicts'} · {presetName}
        </strong>
        {issues.length > 0 && (
          <button className="ghost" onClick={() => onFlash(null)} title="Highlight all involved nodes again">
            Show all
          </button>
        )}
        <button className="ghost" onClick={onClose}>
          ×
        </button>
      </div>
      {stale && <div className="issues-stale">The structure or prompt changed after this check.</div>}
      <div className="issues-summary">{summary}</div>
      <div className="issues-list">
        {issues.map((it, i) => (
          <div key={i} className={`issue sev-${it.severity}`}>
            <button
              className="issue-title"
              onClick={() => {
                setOpenIdx(openIdx === i ? null : i);
                onFlash(i);
              }}
            >
              <span className="sev">{it.severity}</span> {it.title}
            </button>
            <div className="issue-nodes">
              {it.involves_prompt && <span className="chip chip-prompt">prompt</span>}
              {it.node_ids.map((id) => (
                <span key={id} className="chip">
                  {nameOf(id)}
                </span>
              ))}
            </div>
            {openIdx === i && (
              <div className="issue-body">
                <p>{it.explanation}</p>
                <p>
                  <strong>Suggestion: </strong>
                  {it.suggestion}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
