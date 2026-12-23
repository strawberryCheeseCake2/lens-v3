import { callLLM } from './llm.js';
import { readPrompt, readSchema, fill } from './prompts.js';
import { createLogger } from './logger.js';
import { listLogs, readLog, deleteLog } from './history.js';
import { assembleLens } from './lensAssemble.js';
import { finishApply } from './artistData.js';

const TASKS = {
  plan: { system: 'plan.system.md', user: 'plan.user.md', schema: 'plan.schema.json' },
  plan_more: { system: 'plan_more.system.md', user: 'plan_more.user.md', schema: 'plan_more.schema.json' },
  thumbnail: { system: 'thumbnail.system.md', user: 'thumbnail.user.md', schema: 'thumbnail.schema.json' },
  generate: { system: 'generate.system.md', user: 'generate.user.md', schema: 'generate.schema.json' },
  repair: { system: 'repair.system.md', user: 'repair.user.md', schema: 'repair.schema.json' },
  check: { system: 'check.system.md', user: 'check.user.md', schema: 'check.schema.json' },
  entity_design: { system: 'entity_design.system.md', user: 'material_design.user.md', schema: 'entity_design.schema.json', effort: 'low' },
  behavior_design: { system: 'behavior_design.system.md', user: 'material_design.user.md', schema: 'behavior_design.schema.json', effort: 'low' },
  lens_debug: { system: 'lens_debug.system.md', user: 'lens_debug.user.md', schema: 'lens_debug.schema.json' },
  lens_debug_level: {
    system: 'lens_debug_level.system.md',
    user: 'lens_debug_level.user.md',
    schema: 'lens_level.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  lens_inspect_targets: { system: 'lens_inspect_targets.system.md', user: 'lens_inspect_targets.user.md', schema: 'lens_inspect.schema.json' },
  lens_inspect_changes: { system: 'lens_inspect_changes.system.md', user: 'lens_inspect_changes.user.md', schema: 'lens_inspect.schema.json' },
  lens_inspect_build: {
    system: 'lens_inspect_build.system.md',
    user: 'lens_inspect_build.user.md',
    schema: 'lens_level.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  lens_edit_options: { system: 'lens_edit_options.system.md', user: 'lens_edit_options.user.md', schema: 'lens_edit_options.schema.json' },
  lens_edit: {
    system: 'lens_edit.system.md',
    user: 'lens_edit.user.md',
    schema: 'lens_edit.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  lens_commit: {
    system: 'lens_commit.system.md',
    user: 'lens_commit.user.md',
    schema: 'lens_edit.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  lens_repair: { system: 'lens_repair.system.md', user: 'lens_repair.user.md', schema: 'lens_repair.schema.json' },
  lens_apply: { system: 'lens_apply.system.md', user: 'lens_apply.user.md', schema: 'lens_apply.schema.json', effort: 'low', post: finishApply },
};

export function createApiHandler(env, { logDir } = {}) {
  const setting = (name) => env[`LENSV3_${name}`] || env[`LENSV2_${name}`];
  const apiKey = env.OPENAI_API_KEY;
  const model = setting('MODEL') || 'gpt-6.2-sol';
  const defaultEffort = setting('REASONING_EFFORT') || 'medium';
  const writeLog = createLogger(logDir || setting('LOG_DIR') || 'ai-logs');

  async function run(task, vars, signal, app = {}, images = []) {
    const spec = TASKS[task];
    const effort = (spec.effort && (setting(`${task.toUpperCase()}_EFFORT`) || spec.effort)) || defaultEffort;
    const system = fill(readPrompt(spec.system), vars);
    const user = fill(readPrompt(spec.user), { revision: '', ...vars });
    const schema = readSchema(spec.schema);
    const started = Date.now();
    const entry = { task, timestamp: new Date().toISOString(), model, reasoning_effort: effort, input_vars: vars, system, user };
    if (images.length) entry.input_images = images;
    const save = () => {
      if (app.meta) entry.app_meta = app.meta;
      if (app.state) entry.app_state = app.state;
      return writeLog(entry);
    };
    try {
      if (!apiKey) throw new Error('OPENAI_API_KEY is missing from the server environment');
      const out = await callLLM({ apiKey, model, effort, system, user, images, schemaName: task, schema, signal });
      entry.duration_ms = Date.now() - started;
      entry.usage = out.response.usage;
      entry.response_id = out.response.id;
      entry.raw_response = out.response;
      entry.output = out.parsed;
      if (spec.post) entry.output = spec.post(out.parsed, vars);
      const logFile = save();
      return { result: entry.output, log: logFile };
    } catch (err) {
      entry.duration_ms = Date.now() - started;
      entry.cancelled = !!signal?.aborted;
      entry.error = entry.cancelled ? 'cancelled by user' : err.message;
      if (err.response) entry.raw_response = err.response;
      const logFile = save();
      err.logFile = logFile;
      throw err;
    }
  }

  return async function handleApi(req, res, next, url = req.url) {
    const logMatch = (req.method === 'GET' || req.method === 'DELETE') && url?.match(/^\/api\/logs(?:\/([^/?]+))?(?:\?.*)?$/);
    if (logMatch && (req.method === 'GET' || logMatch[1])) {
      res.setHeader('Content-Type', 'application/json');
      try {
        const file = logMatch[1] && decodeURIComponent(logMatch[1]);
        const body = req.method === 'DELETE' ? deleteLog(writeLog.dir, file) : file ? readLog(writeLog.dir, file) : listLogs(writeLog.dir);
        res.end(JSON.stringify(body));
      } catch (err) {
        res.statusCode = err.code === 'ENOENT' || err.status === 404 ? 404 : 500;
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }
    const match = url?.match(/^\/api\/(\w+)$/);
    if (!match || req.method !== 'POST' || !Object.hasOwn(TASKS, match[1])) return next();
    res.setHeader('Content-Type', 'application/json');
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      const { _state, _meta, _images, ...vars } = await readJson(req);
      const images = (Array.isArray(_images) ? _images : []).filter((u) => typeof u === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(u));
      const out = await run(match[1], vars, controller.signal, { state: _state, meta: _meta }, images);
      res.end(JSON.stringify(out));
    } catch (err) {
      if (controller.signal.aborted) {
        console.log(`[lensV3] /api/${match[1]} cancelled`);
        return;
      }
      console.error(`[lensV3] /api/${match[1]} failed:`, err.message);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: err.message, log: err.logFile }));
    }
  };
}

export function lensV3Api(env) {
  const handleApi = createApiHandler(env);
  return {
    name: 'lensv3-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => handleApi(req, res, next));
    },
  };
}

function readJson(req) {
  if (req.body !== undefined) return req.body;
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}
