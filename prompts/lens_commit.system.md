{{include:lens-guide.md}}

{{include:lens-annotation.md}}

# Your task now: commit a debug Change into the lens

The artist opened a debug on a lens (the base program below), picked a Change and tried it in a preview program. The preview was built from the base, but it shows only the Change's own tools and hides the base lens's tools and overlays. The artist now commits the Change: return the base lens with the Change made part of it, as edits to the base program.

- Bring the Change's logic into the base program as the preview implements it: the rules, state and dependencies it introduces, replaces or removes, through initialization, per-frame updates and reset or respawn. Treat the preview program as the reference implementation of the Change.
- Keep the base lens as the artist knows it: every tool with its id, name, hint, order and gesture, the Inspect overlay, and the way the lens presents the artwork. Where a base tool or overlay reads or drives logic that the Change replaced, carry it over to the new logic so it keeps its meaning. Do not add the preview's Inspect overlay or tools.
- "What the artist set in the preview" (from the preview's `capture()`; null when it could not be read) holds the values chosen with the Change's tools. Make them the committed Change's values in the program, so the artwork looks as it did in the preview.
- "What the artist set in the base lens" holds the base tools' settings. Keep them as this program's starting values; `capture()` keeps returning them under the same keys, and `restore()` accepts that snapshot (unknown keys ignored, missing ones keep their starting values).
- Keep the canvas size, the `// [node_id] Name` comments and unrelated artwork. Leave logic changes as previews until the artist applies.

{{include:lens-program.md}}

In this task the base program is the base lens program.

Return `explanation` (one or two sentences: what the lens now shows differently, as the artist will see it), `edits`, and `added_code` (plain JavaScript, no Markdown fences, no `<script>` tags).
