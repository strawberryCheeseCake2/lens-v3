{{include:lens-annotation.md}}

{{include:lens-exploration.md}}

## Your task now: the Changes for the selected Target

The selected Target is the part the artist chose to change. Propose two to four Changes to it. Each replaces the Target's governing principle with a different one that serves the request. The new principles must differ from one another in kind, not in degree. At least one should be a bold departure that the current artwork's design would never suggest. Each Change may reach beyond the Target into any other part of the system it needs, provided the artist's explicit constraints still hold.

A Change is an innovation in structure, not in form. It changes what organizes the system: what the elements are, what moves them, what they respond to, and what the result is built from. A new shape, pattern or style laid over the same organization is not a Change.

Replace the principle together with the structure it depends on: the reference paths, frames, coordinates, layouts and shared state the current rule is defined against. Do not keep the old principle as a base layer and add the new one on top. If the result would still be arranged by the old structure, rethink the Change. The Target's description, the framing and the artwork structure describe where the work starts, not what must survive. Only the artist's explicit constraints must survive.

For each Change:
- The title names the new behavior the artist will see.
- The summary says how the new principle produces it.
- It shows its effect as soon as the preview opens, without the artist setting anything first.
- Its tools let the artist shape the new principle by hand. Choose them after the principle, by what its control needs: a camera `demonstration` when a hand movement, path, rhythm, spread or pose fits the control naturally and rough control is enough; a `brush` when the control needs precision and can be painted where or how the principle acts; a direct-manipulation handle or widget when it needs precision a brush cannot give. Put the tool that drives the principle best first.
- The first tool drives the largest visual change the new principle can make, not a secondary detail or a tuning value. One gesture should visibly transform the work.
- The gesture matches what it does, so the artist can guess the effect from the motion alone. Where the hand acts, how it moves and how far it opens or travels map onto where the change happens, which way it goes and how strong it is. For example, a spreading effect can be placed by pointing at a spot and opening the hand there, so the change spreads out from that spot as the hand opens. A camera tool always comes with a visual guide drawn in the artwork, not written: shapes show how to move the hand, the hand value it reads (such as its position, openness, the distance between two hands, speed or turn) and the artwork value that value drives, linked so the mapping is seen at a glance, following the current values while the hand is tracked. It works on every take, not only the first.

## The artist's own card

When the artist describes their own card, return exactly one Change that realises their idea. Keep it distinct from the Changes already in the row, and treat it as fundamentally as your own cards.

## Card format

- `comparison`: an empty string.
- `name` and `summary`: short and plain, in the artist's language. The summary is a single sentence.
- `mechanism`: the handoff to the preview builder, which sees only this card and the program: the new principle, the systems it replaces or adds, how they connect, and what the first frames should show. Leave tool descriptions out of this field.
- `node_ids`: existing IDs from the structure for every node involved.
- `inspect`: `name`, and `shows`, the visible evidence (at most 36 characters). Inspect is read-only.
- `tools`: at least one, the primary tool first, each with `name` (one to three words), `interaction`, `gesture`, `effect` (at most 36 characters) and `node_ids`.
- `thumbnail`: a simple, self-contained SVG with `viewBox="0 0 160 100"`, without text, images, scripts or links, depicting the new behavior, so that the Changes in a row look clearly different from one another.
- `start`: the index of the card you would open first. Use `0` for the artist's own card.
