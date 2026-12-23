
const ENDPOINT = 'https://api.openai.com/v1/responses';

export async function callLLM({ apiKey, model, effort, system, user, images = [], schemaName, schema, signal }) {
  const userContent = images.length
    ? [{ type: 'input_text', text: user }, ...images.map((url) => ({ type: 'input_image', image_url: url, detail: 'high' }))]
    : user;
  const body = {
    model,
    reasoning: { effort },
    input: [
      { role: 'developer', content: system },
      { role: 'user', content: userContent },
    ],
    text: { format: { type: 'json_schema', name: schemaName, schema, strict: true } },
    stream: true,
  };

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI ${res.status}: ${text}`);
  }

  const final = await readFinalEvent(res.body);
  const response = final.response;
  if (final.type !== 'response.completed') {
    const reason = response?.error?.message || response?.incomplete_details?.reason || final.type;
    const err = new Error(`Response not completed: ${reason}`);
    err.response = response;
    throw err;
  }

  const text = extractText(response);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    const err = new Error(`Model output is not valid JSON: ${e.message}`);
    err.response = response;
    throw err;
  }
  return { parsed, text, response, requestBody: { ...body, stream: undefined } };
}

async function readFinalEvent(stream) {
  const decoder = new TextDecoder();
  let buffer = '';
  let final = null;
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!data || data === '[DONE]') continue;
      let evt;
      try {
        evt = JSON.parse(data);
      } catch {
        continue;
      }
      if (evt.type === 'error') throw new Error(`OpenAI stream error: ${evt.message || JSON.stringify(evt)}`);
      if (evt.type === 'response.completed' || evt.type === 'response.failed' || evt.type === 'response.incomplete') {
        final = evt;
      }
    }
  }
  if (!final) throw new Error('Stream ended without a final response event');
  return final;
}

function extractText(response) {
  const parts = [];
  for (const item of response.output || []) {
    if (item.type !== 'message') continue;
    for (const c of item.content || []) {
      if (c.type === 'output_text') parts.push(c.text);
      if (c.type === 'refusal') throw new Error(`Model refused: ${c.refusal}`);
    }
  }
  if (!parts.length) throw new Error('Model returned no text output');
  return parts.join('');
}
