import { useEffect, useMemo, useState } from 'react';
import { deleteLog, listLogs, readLog } from '../api.js';
import { canRestore, stateFromLog } from '../history.js';
import { formatSeconds } from './Jobs.jsx';

const TASK_NAMES = { plan: 'Design', plan_more: 'More presets', thumbnail: 'Thumbnail', generate: 'Generate', repair: 'Fix error', check: 'Check', lens_inspect_targets: 'Lens · inspect', lens_inspect_changes: 'Lens · changes', lens_inspect_build: 'Lens · preview', lens_repair: 'Lens · fix', lens_commit: 'Lens · commit', lens_apply: 'Lens · apply' };
const STARRED_LOGS_KEY = 'lensV3-history-starred';

function loadStarredLogs() {
  try {
    const files = JSON.parse(localStorage.getItem(STARRED_LOGS_KEY));
    return new Set(Array.isArray(files) ? files : []);
  } catch {
    return new Set();
  }
}

function when(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString() : d.toLocaleString();
}

export default function HistoryPanel({ onRestore, onClose }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const [starred, setStarred] = useState(loadStarredLogs);

  const load = () => {
    setError(null);
    listLogs()
      .then(setList)
      .catch((e) => setError(e.message));
  };
  useEffect(load, []);

  useEffect(() => {
    const syncStars = (e) => {
      if (e.key === STARRED_LOGS_KEY || e.key === null) setStarred(loadStarredLogs());
    };
    window.addEventListener('storage', syncStars);
    return () => window.removeEventListener('storage', syncStars);
  }, []);

  const toggleStar = (file) => {
    const next = loadStarredLogs();
    if (!next.delete(file)) next.add(file);
    try {
      localStorage.setItem(STARRED_LOGS_KEY, JSON.stringify([...next]));
      setStarred(next);
      setError(null);
    } catch {
      setError('Could not save the star in this browser.');
    }
  };

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shown = useMemo(() => {
    if (!list) return [];
    const q = query.trim().toLowerCase();
    return list.filter(
      (s) =>
        (showAll || s.ok) &&
        (!q || [s.prompt, s.title, s.label, s.file].some((t) => t && t.toLowerCase().includes(q)))
    );
  }, [list, showAll, query]);

  const remove = async (s) => {
    if (!window.confirm(`Delete ${s.file}? This removes the JSON file from ai-logs/ and cannot be undone.`)) return;
    setBusy(s.file);
    setError(null);
    try {
      await deleteLog(s.file);
      setList((l) => l.filter((x) => x.file !== s.file));
      if (starred.has(s.file)) toggleStar(s.file);
    } catch (e) {
      setError(`${s.file}: ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (s) => {
    setBusy(s.file);
    setError(null);
    try {
      const entry = await readLog(s.file);
      const result = await stateFromLog(entry);
      onRestore(result, s.file);
    } catch (e) {
      setError(`${s.file}: ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal history">
        <div className="modal-head">
          <strong>History</strong>
          <span className="muted">ai-logs/ — restore the app as it was right after a call</span>
          <button className="ghost" onClick={load}>
            Reload
          </button>
          <button className="ghost" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="history-filters">
          <input placeholder="Search prompt, title, label…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> show failed / cancelled
          </label>
        </div>
        {error && <div className="history-error">{error}</div>}
        {!list && !error && <div className="muted pad">Loading…</div>}
        {list && !shown.length && <div className="muted pad">No logs.</div>}
        <div className="history-list">
          {shown.map((s) => {
            const restorable = canRestore(s);
            const isStarred = starred.has(s.file);
            return (
              <div key={s.file} className={`history-row task-${s.task} ${s.ok ? '' : 'failed'}`}>
                <div className="history-main">
                  <div className="history-top">
                    <span className="history-task">{TASK_NAMES[s.task] || s.task}</span>
                    <span className="muted">{when(s.timestamp)}</span>
                    {s.duration_ms != null && <span className="muted">{formatSeconds(s.duration_ms)}</span>}
                    {!s.ok && <span className="history-status">{s.cancelled ? 'cancelled' : 'failed'}</span>}
                    {!restorable && <span className="muted" title="From an older version of the app: it cannot be restored">older version</span>}
                  </div>
                  <div className="history-text">
                    {s.task === 'plan' ? (
                      <>
                        {s.title && <strong>{s.title} — </strong>}
                        {s.prompt}
                      </>
                    ) : (
                      s.label || s.prompt
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="ghost history-star"
                  aria-label="Star this log"
                  aria-pressed={isStarred}
                  title={isStarred ? 'Remove star' : 'Star this log'}
                  onClick={() => toggleStar(s.file)}
                >
                  {isStarred ? '★' : '☆'}
                </button>
                <button
                  onClick={() => restore(s)}
                  disabled={!restorable || !!busy}
                  title={restorable ? 'Load this state (the current one can be brought back)' : 'From an older version of the app: it cannot be restored'}
                >
                  {busy === s.file ? 'Working…' : 'Restore'}
                </button>
                <button type="button" className="ghost history-delete" aria-label="Delete this log" title="Delete this JSON file" disabled={!!busy} onClick={() => remove(s)}>
                  🗑
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
