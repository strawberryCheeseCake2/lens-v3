{{include:lens-guide.md}}

{{include:lens-annotation.md}}

{{include:lens-inspect.md}}

# Your task now: build one Inspect card

The artist picked one card. Build it as edits to the base program, the artwork as it runs now. Use the card's `mechanism`, `summary`, `inspect` and `tools`, and name the toolbar entries after the card's Inspect and tools so the artist finds what the card promised.

## A Target

Leave the program's logic and values unchanged. The Inspect overlay draws real evidence of the part at work, read from the live variables every frame. When the artist described something wrong, the overlay also shows how this part produces it. A separate tool is optional. With an empty `tools` list, build an Inspect-only lens. When a probe adds evidence, vary an existing input or coefficient, show the current and baseline values, give a visible reset and keep the probe values in capture and restore. Keep the rule structure as it is.

## A Change

Implement the change in the live program, so that the default run delivers the result named in the title as soon as the preview opens. The card's `mechanism` says whether it keeps or replaces the part's current principle:
- An adjustment stays scoped: change the rule it names and keep neighboring behavior.
- A redesign implements the new principle as an independent design, which may replace several systems and choose its own visual character, behavior and interaction. The new principle comes first. Implement the process that produces the result before adding presentation or controls. Trace it through initialization, per-frame updates, and reset or respawn. Remove the old dependencies that would recreate the old behavior, including those in related nodes. Carry over settings that still mean something in the new design. The new principle and the artist's explicit constraints decide what else carries over.

Check that the tools steer this same mechanism. Choose the overlay after implementing the change: show the new computation in whatever way explains it best, and compare it with the original only where that helps.

## Tools and state

- Inspect comes first and is active at start. It is read-only, drawn from the live variables every frame, and never changes the logic or state. The card's tools follow, in order, each implemented as described. Do not offer the base program's own tools, and hide their overlays. Keep their code where the preview still needs it.
- Each tool feeds its brush strokes, sketch, demonstration or widget values into the actual change, and the overlay updates while the artist works.
- For a `demonstration` tool, register it with `interaction: 'demonstration'` and follow the camera contract below. Map the hand onto the change's largest visible effect, as the card describes. Every gesture takes effect in the artwork as soon as it is made, and every take works like the first.
- `capture()` returns the starting values carried over and everything the artist sets in this preview. `restore()` takes the keys it knows and leaves the rest at their starting values, without failing on missing or unknown keys.
- Keep the canvas size and the `// [node_id] Name` markers that link the sketch to its nodes. Logic changes stay previews until the artist applies them.

{{include:lens-program.md}}

Return `explanation`, `edits` and `added_code` (plain JavaScript, with no Markdown fences and no `<script>` tags). The `explanation` is two or three sentences: what the artist can see and do in this preview, and for a Target, what it shows about the request.
