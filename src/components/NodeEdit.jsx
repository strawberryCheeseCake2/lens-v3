import { useState } from 'react';

export default function NodeEdit({ type, busy, revising, onRevise }) {
  const [request, setRequest] = useState('');
  const submit = async () => {
    if (busy || !request.trim()) return;
    if (await onRevise(request.trim())) setRequest('');
  };
  return (
    <form
      className="node-edit nodrag nopan nowheel"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <textarea
        rows={2}
        placeholder={type === 'entity' ? 'Edit with a prompt… e.g. Make the dots smaller and translucent' : 'Edit with a prompt… e.g. Make the breathing slower and smoother'}
        value={request}
        onChange={(event) => setRequest(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }}
        disabled={busy}
      />
      <button className="primary small" disabled={busy || !request.trim()}>
        {revising ? 'Applying…' : '✦ Apply edit'}
      </button>
    </form>
  );
}
