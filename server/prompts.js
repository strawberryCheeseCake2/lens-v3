import fs from 'node:fs';
import path from 'node:path';

const PROMPT_DIR = path.resolve(process.cwd(), 'prompts');

export function readPrompt(name) {
  return fs.readFileSync(path.join(PROMPT_DIR, name), 'utf8');
}

export function readSchema(name) {
  return JSON.parse(fs.readFileSync(path.join(PROMPT_DIR, 'schemas', name), 'utf8'));
}

function expandIncludes(template, depth = 0) {
  if (depth > 5) throw new Error('Prompt includes nest too deeply');
  return template.replace(/\{\{\s*include:([\w.-]+)\s*\}\}/g, (m, file) => expandIncludes(readPrompt(file).trim(), depth + 1));
}

export function fill(template, vars) {
  const expanded = expandIncludes(template);
  return expanded.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key) => {
    if (!(key in vars)) throw new Error(`Prompt variable "${key}" was not provided`);
    const v = vars[key];
    return typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  });
}
