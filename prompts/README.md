# Prompts

Every prompt the app sends to the model lives in this folder. The server re-reads them on each call, so an edit applies to the next request without a restart.

| Task | When it runs | System | User template | Output schema |
|---|---|---|---|---|
| plan | User submits a prompt | `plan.system.md` | `plan.user.md` | `schemas/plan.schema.json` |
| thumbnail | User asks to redraw one node's thumbnail | `thumbnail.system.md` | `thumbnail.user.md` | `schemas/thumbnail.schema.json` |
| generate | User presses Generate | `generate.system.md` | `generate.user.md` | `schemas/generate.schema.json` |
| repair | User asks to fix a runtime error in the output | `repair.system.md` | `repair.user.md` | `schemas/repair.schema.json` |
| check | User presses Check conflicts | `check.system.md` | `check.user.md` | `schemas/check.schema.json` |
| entity_design | User writes an entity's name or short description and presses ✦ Autocomplete with AI in the Inspector (fills description, appearance; kind stays the artist's) | `entity_design.system.md` | `material_design.user.md` | `schemas/entity_design.schema.json` |
| behavior_design | Same for a behavior (fills tags, description, mechanism) | `behavior_design.system.md` | `material_design.user.md` | `schemas/behavior_design.schema.json` |
| lens_ideas | Legacy Lens: custom card generation and history | `lens_ideas.system.md` | `lens_ideas.user.md` | `schemas/lens_ideas.schema.json` |
| lens_build | Lens: user presses Generate lens on a card | `lens_build.system.md` | `lens_build.user.md` | `schemas/lens_build.schema.json` |
| lens_zoom | Lens: user presses Zoom on a built lens (optionally with a query): the options of the coarsest level with thumbnails and descriptions, and the one recommended first; nothing is built yet. Runs again whenever the artist picks an option, to lay out the finer level under it (`path` = the choices so far; no options when nothing finer exists). When the query could mean several aspects it returns `aspects` (with thumbnails) and no options; the artist picks one and lens_zoom runs again with that aspect as the query | `lens_zoom.system.md` | `lens_zoom.user.md` | `schemas/lens_zoom.schema.json` |
| lens_zoom_level | Lens: user picks a zoom option that is not built yet | `lens_zoom_level.system.md` | `lens_zoom_level.user.md` | `schemas/lens_zoom_level.schema.json` |
| lens_debug | Lens: **Inspect** on the artwork or **Debug** in the zoom bar generates Target cards. Picking a Target lays out its Change cards (`path` contains the Target). `source` is `artwork` or `lens`. | `lens_debug.system.md` | `lens_debug.user.md` | `schemas/lens_debug.schema.json` |
| lens_debug_level | Lens: user picks a debug card not built yet: a Target lens (inspection tools that show the Target at work) or a Change lens (the Change as a preview, with tools to understand and shape it) | `lens_debug_level.system.md` | `lens_debug_level.user.md` | `schemas/lens_zoom_level.schema.json` |
| lens_edit_options | Lens: user writes how the tools should change and presses ✎ Edit tools (card lens or zoom level); lays out options, no program | `lens_edit_options.system.md` | `lens_edit_options.user.md` | `schemas/lens_edit_options.schema.json` |
| lens_edit | Lens: user picks one of the edit options | `lens_edit.system.md` | `lens_edit.user.md` | `schemas/lens_edit.schema.json` |
| lens_repair | Lens: the lens program fails and the user asks to fix it | `lens_repair.system.md` | `lens_repair.user.md` | `schemas/lens_repair.schema.json` |
| lens_apply | Lens: user presses Apply to nodes | `lens_apply.system.md` | `lens_apply.user.md` | `schemas/lens_apply.schema.json` |

Shared fragments, pulled in with `{{include:<file>}}`:

- `structure-model.md`: what an entity and a behavior are.
- `palette-model.md`: what the palette (materials and alternatives between groups of them) and presets (complete structures assembled from it, never changing a material's content) are.
- `thumbnail-rules.md`: how a node thumbnail sketch must be written.
- `lens-guide.md`: the lens design guide (find the logic behind a concern, show it, direct manipulation tools, one shared tool-conditioned environment), shared by lens_ideas and lens_build. Includes may nest.
- `lens-annotation.md`: how to read the artist's marks on the artwork or on the lens (lens_ideas, lens_build, lens_edit_options, lens_edit, lens_zoom, lens_zoom_level, lens_debug, lens_debug_level).
- `lens-program.md`: the lens program contract (`window.lensV3`) and how to write a program as edits to a base program (lens_build, lens_zoom_level, lens_debug_level).
- `lens-zoom.md`: what semantic zoom is: one aspect of one subject, a tree of choices from coarse to fine, levels differ only in grain of abstraction (lens_zoom, lens_zoom_level).
- `lens-debug.md`: the Target and Change scaffold, its inspection overlays and manual tools (lens_debug, lens_debug_level).
- `lens-zoom-build.md`: how a zoom option is built from the program of the choice above (or the one zoomed from) and what the artist set in it (lens_zoom_level, lens_debug_level).

Template variables (`{{name}}`) are filled by `server/api.js` with the values the browser sends:

- `prompt`: the user's original text.
- `preset_count`: how many presets the plan task should compose (sent by the browser, default 2).
- `structure`: without thumbnail code. For generate, repair, check, the lens tasks and entity_design/behavior_design, what the artist has assembled on the canvas, resolved into one entity/behavior graph. For thumbnail, the whole design: palette, alternatives, presets and the canvas.
- `node`, `node_type`: the one palette material being redrawn (thumbnail task).
- `node`, `node_type`, `code`: for entity_design and behavior_design, the material as the artist wrote it and the current output sketch (or a note that there is none).
- `width`, `height`: output canvas size (generate task).
- `code`, `error`: the failing sketch and its error (repair task); for lens tasks `code` is the current output (lens_ideas, lens_build) or the lens program (lens_repair, lens_apply).
- `concern`, `analysis`, `card`, `other_cards`: the artist's concern, the cards' analysis, the picked card, and the other cards' titles (lens tasks).
- `annotation`: the artist's marks, numbered and in canvas pixels, or `none`. On the artwork with the concern (lens_ideas, lens_build), or on the lens with an edit request (lens_edit_options, lens_edit) or a zoom query (every lens_zoom and lens_zoom_level call of that zoom). With marks, the request also attaches images after the text: the frame drawn on and the same frame with the numbered marks (`input_images` in the log).
- `state`: what the lens program's `capture()` returned when the artist pressed Apply (lens_apply), or when they zoomed / picked a zoom level (lens_zoom, lens_zoom_level).
  The app also keeps each program's state as it changes and calls the program's `restore()` with it whenever that program runs again (back to the lens, revisiting a zoom, Original view). A program built by lens_zoom_level or lens_edit gets the `state` it was built from through `restore()` when it first runs.
- `query`: what to zoom on, or `none` (lens_zoom). `axis`, `path`: the zoom's axis and the choices picked so far, coarsest first (lens_zoom, lens_zoom_level); `siblings`, `level`: the other options at its level and the option to build (lens_zoom_level). For zoom tasks `code` is the lens program zoomed from, and `card` (lens_zoom, lens_apply) includes the zoom level shown, if any.

Nodes may carry `artist_data`: JSON text of values set by hand in a lens (written by lens_apply, used by generate). lens_apply refers to values of the captured state with `{"$state": "path"}` instead of copying them, and writes the final sketch as declaration-level edits to the lens program; the server (`server/artistData.js`) resolves the references, assembles the sketch, and declares every node's data at its top as `const ARTIST_DATA = { node_id: data }`, which the sketch reads.

Every call, with the filled prompts and the raw response, is saved under `ai-logs/`.

lens_build returns `edits` (whole top-level declarations of the current sketch it replaces, by name or `Class.method`) and `added_code` (new declarations), not the whole program. The server (`server/lensAssemble.js`) assembles the full program and adds it to the output as `code`, which is what the app runs and what the log records next to the edits.

lens_edit (reasoning low) also returns edits to the lens program shown, assembled into `code`. lens_edit_options and lens_edit share their vars: `card` (with the zoom level, if any), `code` (the program shown), `tools` (what the program registered with setTools), `selected_tool`, `state` (capture() when the artist pressed Edit), `request` (the artist's words); lens_edit adds `option` (the picked option's name, summary and change).

lens_zoom_level returns its program the same way (edits to the program of the choice above, or the lens program zoomed from), assembled into `code` by the server.

The artist works on the canvas: loading a preset copies its assembly onto it, and every edit, generate, check and lens is on the canvas; presets never change, and a material's content is the same wherever it is used. Saves and logs from before the canvas model are not loaded.

Applying a lens forks the nodes it changes: each changed node becomes a new palette node (`forked_from` names the original) that takes the original's place and links on the canvas, and the original stays in the palette unchanged. A fork also keeps the lens it came from as `lens` (card, program, captured state) so the artist can open its tools again; `lens` is never sent to the model.

A lens card may propose nodes to add (`new_nodes`, `new_links`; usually empty). The app shows them as ghosts in the graph while the card is hovered or open; lens_build implements their logic in the lens, and lens_apply adds those the artist's work used.
