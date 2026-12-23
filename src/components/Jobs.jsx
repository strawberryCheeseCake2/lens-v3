import { useEffect, useState } from 'react';

export function formatSeconds(ms) {
  const s = Math.max(0, ms) / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
}

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function Elapsed({ since }) {
  const now = useNow(!!since);
  return since ? <span className="elapsed">{formatSeconds(now - since)}</span> : null;
}

export default function JobsBar({ jobs, onCancel }) {
  const now = useNow(jobs.some((j) => j.status === 'running'));
  if (!jobs.length) return null;
  return (
    <div className="jobs">
      {jobs.map((j) => (
        <div key={j.id} className={`job job-${j.status}`}>
          {j.status === 'running' && <span className="spinner" />}
          <span className="job-label">{j.label}</span>
          <span className="elapsed">{formatSeconds((j.ended || now) - j.started)}</span>
          {j.status === 'running' ? (
            <button onClick={() => onCancel(j.id)}>Cancel</button>
          ) : (
            <span className="job-status">{j.status}</span>
          )}
        </div>
      ))}
    </div>
  );
}
