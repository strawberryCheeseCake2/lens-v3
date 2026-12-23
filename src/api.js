export async function callTask(task, body, signal) {
  const res = await fetch(`/api/${task}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error + (json.log ? `\n(log: ${json.log})` : ''));
  return json.result;
}

export async function listLogs() {
  const res = await fetch('/api/logs');
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

export async function deleteLog(file) {
  const res = await fetch(`/api/logs/${encodeURIComponent(file)}`, { method: 'DELETE' });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

export async function readLog(file) {
  const res = await fetch(`/api/logs/${encodeURIComponent(file)}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}
