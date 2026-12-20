// Shared API for Vite development and Vercel Functions.
// The API key is read here and never reaches the browser.
import { callLLM } from './llm.js';
import { readPrompt, readSchema, fill } from './prompts.js';
import { createLogger } from './logger.js';
import { listLogs, readLog } from './history.js';
import { assembleLens } from './lensAssemble.js';
import { finishApply } from './artistData.js';

// Each task = one system prompt, one user template, one output schema (all in /prompts).
const TASKS = {
  plan: { system: 'plan.system.md', user: 'plan.user.md', schema: 'plan.schema.json' },
  thumbnail: { system: 'thumbnail.system.md', user: 'thumbnail.user.md', schema: 'thumbnail.schema.json' },
  generate: { system: 'generate.system.md', user: 'generate.user.md', schema: 'generate.schema.json' },
  repair: { system: 'repair.system.md', user: 'repair.user.md', schema: 'repair.schema.json' },
  check: { system: 'check.system.md', user: 'check.user.md', schema: 'check.schema.json' },
  // Completes or revises a palette material from the Inspector.
  entity_design: { system: 'entity_design.system.md', user: 'material_design.user.md', schema: 'entity_design.schema.json', effort: 'low' },
  behavior_design: { system: 'behavior_design.system.md', user: 'material_design.user.md', schema: 'behavior_design.schema.json', effort: 'low' },
  // Lens: cards for a concern, the lens program for one card, its repair, and applying it back to the nodes.
  lens_ideas: { system: 'lens_ideas.system.md', user: 'lens_ideas.user.md', schema: 'lens_ideas.schema.json' },
  // lens_build returns declaration-level edits; the server assembles the full program into `code`.
  lens_build: {
    system: 'lens_build.system.md',
    user: 'lens_build.user.md',
    schema: 'lens_build.schema.json',
    // Its own reasoning effort (most of its time is writing code, not thinking); LENSV3_LENS_BUILD_EFFORT overrides.
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  // Semantic zoom of a built lens, a tree of choices on one axis: lens_zoom lays out the options of one level (the coarsest, or the
  // finer one under a picked option; thumbnails and descriptions, no program); lens_zoom_level builds an option when the artist
  // picks it, as edits to the program of the choice above it (or the program zoomed from).
  lens_zoom: { system: 'lens_zoom.system.md', user: 'lens_zoom.user.md', schema: 'lens_zoom.schema.json' },
  lens_zoom_level: {
    system: 'lens_zoom_level.system.md',
    user: 'lens_zoom_level.user.md',
    schema: 'lens_zoom_level.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  // Shared card format and history for Debug and Exploration. Exploration lays out Targets and Changes in separate calls,
  // each with its own prompts: a selected Target arrives as `path` (a list), the Target row has none.
  lens_debug: {
    system: 'lens_debug.system.md',
    user: 'lens_debug.user.md',
    schema: 'lens_debug.schema.json',
    exploration: {
      targets: { system: 'lens_exploration_targets.system.md', user: 'lens_exploration_targets.user.md', effort: 'medium' },
      changes: { system: 'lens_exploration_changes.system.md', user: 'lens_exploration_changes.user.md', effort: 'medium' },
    },
  },
  lens_debug_level: {
    system: 'lens_debug_level.system.md',
    user: 'lens_debug_level.user.md',
    schema: 'lens_zoom_level.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  // Changing the tools of the lens shown in words: lens_edit_options lays out ways to do it (thumbnails and descriptions, no program);
  // lens_edit builds the one the artist picks, as edits to that program.
  lens_edit_options: { system: 'lens_edit_options.system.md', user: 'lens_edit_options.user.md', schema: 'lens_edit_options.schema.json' },
  lens_edit: {
    system: 'lens_edit.system.md',
    user: 'lens_edit.user.md',
    schema: 'lens_edit.schema.json',
    effort: 'low',
    post: (out, vars) => ({ ...out, code: assembleLens(vars.code, out.edits, out.added_code) }),
  },
  lens_repair: { system: 'lens_repair.system.md', user: 'lens_repair.user.md', schema: 'lens_repair.schema.json' },
  // lens_apply: node changes, and the final sketch as edits to the lens program; hand-made data is referenced, not
  // written out (artistData.js resolves it and puts it in the sketch as ARTIST_DATA).
  lens_apply: { system: 'lens_apply.system.md', user: 'lens_apply.user.md', schema: 'lens_apply.schema.json', effort: 'low', post: finishApply },
};

export function createApiHandler(env, { logDir } = {}) {
  const setting = (name) => env[`LENSV3_${name}`] || env[`LENSV2_${name}`];
  const apiKey = env.OPENAI_API_KEY;
  const model = setting('MODEL') || 'gpt-6.2-sol';
  const defaultEffort = setting('REASONING_EFFORT') || 'medium';
  const writeLog = createLogger(logDir || setting('LOG_DIR') || 'ai-logs');

  // app: { state, meta } sent by the browser — the app's state right before this call, so the log can restore it.
  // images: data URLs attached to the user message (the lens sends the artwork frame and the artist's annotations).
  async function run(task, vars, signal, app = {}, images = []) {
    const spec = TASKS[task];
    const planner =
      vars.inspection_mode === 'exploration' && spec.exploration
        ? spec.exploration[Array.isArray(vars.path) ? 'changes' : 'targets']
        : spec;
    const effortSetting = planner === spec ? `${task.toUpperCase()}_EFFORT` : 'LENS_EXPLORATION_EFFORT';
    const effort = (planner.effort && (setting(effortSetting) || planner.effort)) || defaultEffort;
    const system = fill(readPrompt(planner.system), vars);
    const user = fill(readPrompt(planner.user), { revision: '', inspection_mode: 'debug', ...vars });
    const schema = readSchema(spec.schema);
    const started = Date.now();
    const entry = { task, timestamp: new Date().toISOString(), model, reasoning_effort: effort, input_vars: vars, system, user };
    if (images.length) entry.input_images = images;
    // The app state goes last so the log still reads top-down: input, output, then the snapshot.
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
    // History: GET /api/logs (summaries) and GET /api/logs/<file> (one entry, for restoring).
    const logMatch = req.method === 'GET' && url?.match(/^\/api\/logs(?:\/([^/?]+))?(?:\?.*)?$/);
    if (logMatch) {
      res.setHeader('Content-Type', 'application/json');
      try {
        const body = logMatch[1] ? readLog(writeLog.dir, decodeURIComponent(logMatch[1])) : listLogs(writeLog.dir);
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
    // The browser cancelled (closed the connection before we answered): stop the OpenAI request too.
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
