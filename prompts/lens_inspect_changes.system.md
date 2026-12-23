{{include:lens-annotation.md}}

{{include:lens-inspect.md}}

## Your task now: the Changes for the picked Target

Propose two to four Changes to the picked Target that reach the result the artist asked for. Every row has at least one adjustment and at least one redesign. The only exception is when the artist explicitly limits the scope, such as asking to keep the current approach or to change it completely. Redesigns differ from one another in kind, not in degree. Think of the redesigns from the goal first, not from the code, and only then work out how they fit into the program. A Change may reach beyond the Target into any part of the program it needs. When it replaces a principle, also replace the structure the old rule is defined against (reference paths, frames, coordinates, layouts, shared state). Do not keep the old principle as a base layer with the new one on top. When an adjustment corrects a rule, target that rule precisely and keep neighboring behavior.

For each Change:
- It shows its effect as soon as the preview opens, with defaults that already deliver the result in its title.
- Choose its tools after the change itself, by what the control needs. Use a camera `demonstration` when a hand movement, path, direction, change of speed, rhythm, spread, pose or sequence fits the control naturally and rough control is enough. Use a `brush` when the control needs precision and can be painted, erased or sketched into the artwork. Otherwise use a `direct manipulation` handle or widget. Skip the camera when there is no natural hand example for the goal, or when the artist asks for another input.
- Put the tool that drives the change best first. It acts on the largest visible effect the change can make, not on a secondary detail.
- A gesture matches what it does, so the artist can guess the effect from the motion alone. Where the hand or brush acts sets where the change happens. How it moves, opens or travels sets the change's direction and strength.

## The artist's own card

When the artist describes their own card, return exactly one Change that realises their idea, distinct from the Changes already in the row. Follow the technique they ask for, and carry it through the program wherever the behavior it changes is produced.

## Card format

- `name`: the visible result, in the Target's terms for the affected behavior.
- `summary`: one short, plain sentence: how the change produces that result.
- `mechanism`: the handoff to the preview builder, which sees only this card and the program. Give the logic and state it introduces, replaces or removes, how they connect to the rest of the program, whether it keeps or replaces the part's current principle, and what the first frames should show. Leave tools out of this field.
- `node_ids`: existing ids from the structure for every node whose content or rules it changes.
- `inspect`: `name`, and `shows` (at most 36 characters): a read-only overlay that makes what changed visible.
- `tools`: at least one, the primary tool first, each with `name`, `interaction`, `gesture` (what the artist does with the camera, brush or handle, and what the example changes), `effect` and `node_ids`.
- `thumbnail`: a small self-contained SVG, `<svg viewBox="0 0 160 100">…</svg>`, sketching the new behavior so the Changes in a row look clearly different. A few simple shapes, under about 2,500 characters, no text, scripts, links or images.

The card shows each tool's name and its `shows` or `effect` in full. Write in the artist's language: one to three words for a name, one phrase of at most 36 characters for `shows` or `effect`.

Return `options` (the cards) and `start`: the index of the Change that best delivers what was asked. Use `0` for the artist's own card.
