# lensV3

Turn a prompt into a semantic structure (entities + behaviors), review and edit it as a node graph, then generate a p5.js procedural artwork from it.

## Run

```
npm install
npm run dev
```

`.env` (see `.env.example`): `OPENAI_API_KEY`, optional `LENSV3_MODEL` (default `gpt-6.2-sol`), `LENSV3_REASONING_EFFORT` (default `medium`), `LENSV3_LOG_DIR` (default `ai-logs`). The key is read only by the Vite dev server.

## Flow

1. Enter a prompt → **Design structure**. The model designs a **palette** and **2 presets**.
   - Palette materials (entities and behaviors, each with a p5 thumbnail) hold default content.
   - **Alternatives** say "these materials → those materials": any number, entities and behaviors mixed; an empty left side is an addition. Each may list the links to make when applied. About 0–3 per material that a preset uses.
   - A **preset** is one complete structure: which materials, their targets/members, and per-preset **overrides** of material content.
2. Review. Preset tabs sit above the graph; the palette is on the left (dashed cards = not in this preset, ⇄ n = alternatives that replace it, ✎ on a node = changed in this preset).
   - Drag a palette card onto the graph (or press +) to add it; links other presets made with materials already there come along.
   - **Apply** an alternative: its left side leaves the preset, its right side joins. The alternative's own links are made; if it lists none, the leaving materials' links carry over to incoming materials of the same type.
   - Click a node or card to edit it. **Palette default** edits the shared content; **Only in “preset”** writes an override for this preset (each changed field can be reset).
   - Drag behavior → entity for a target, entity → entity for a collection member; Delete removes a node/edge from the preset only. **+ copy** duplicates a preset.
   - Applied an alternative by mistake? **↶ Undo apply** above the graph (or ⌘Z / Ctrl+Z outside text fields) restores the preset as it was right before the apply, including node positions. Edits made to that preset after the apply are undone too.
   - **⚠ Check conflicts** (above the graph) asks the model for contradictions in the current preset's structure, between it and the prompt, or inside the prompt. Involved nodes pulse with a warning for a few seconds (the prompt box too, when it is involved); the issue list stays in the graph's corner, and clicking an issue highlights its nodes again. The list says when the design changed after the check.
3. **Generate** writes the whole p5.js sketch for the current preset (overrides applied); each preset keeps its own output. Runtime errors appear under the preview with **Fix with AI**. The code can be edited and re-run.

Every AI request shows in a bar under the header with a running timer and **Cancel** (cancelling also stops the server's OpenAI request; the log records `cancelled: true`). Finished requests stay a few seconds with their total time. A small output canvas at the top of the right panel (Structure tab) shows the current preset's latest result.

## Lens

**◎ Lens** (above the graph, or on the small output canvas; needs a generated output) opens a large canvas next to the graph.

1. Write what you want to understand or change. Use **✎ Annotate** to point at a region or leave a note. **Inspect** uses the sketch code, the available frame and your marks to propose **Cause** cards below the prompt.
2. Each **Cause** card describes a suspected rule and the behavior it could explain. Open a cause to inspect its live state and computation. A cause can offer an additional experiment when a gesture reveals more evidence. The **Fix** section lists options for the selected cause.
3. Each **Fix** card describes the change and its visible result. Fixes for a cause share a visual reference in their thumbnails and inspection overlays. Open a fix and shape it with a brush when the change can be painted into the artwork. Other fixes can use a motion demonstration or a direct manipulation tool. **Apply to nodes** commits the fix and your adjustments to the sketch and its nodes. Changed nodes are forked in the palette.

## History (restore from ai-logs)

Every AI call's log in `ai-logs/` also stores `app_meta` (what the call was for) and `app_state`
(the whole app right before the call: prompt, plan, presets, outputs, canvas size, node positions).
**History** in the header lists the logs; **Restore** loads the app as it was right after that call
(snapshot + the call's result). A banner lets you go back to the state from before restoring.

Logs written before snapshots existed are rebuilt instead: from the nearest earlier design (plan) log,
replaying later thumbnails / outputs, or, without one, from the structure the call itself was sent.

## Where things are

- `prompts/`: every prompt and output schema (see `prompts/README.md`). Re-read on every call.
- `ai-logs/`: one JSON file per model call (filled prompts, output, raw response, usage, errors).
- `server/`: Vite middleware for `/api/plan|thumbnail|generate|repair`, the OpenAI call, logging.
- `src/`: React UI. Sketches run in sandboxed iframes (`src/components/SketchFrame.jsx`).
