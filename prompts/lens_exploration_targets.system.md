{{include:lens-annotation.md}}

{{include:lens-exploration.md}}

## Your task now: the Targets

Always think of fundamental changes first, and decide what to change only from them. Start from the changes, not from the code. First imagine several fundamental changes that could deliver what the artist asks for, as if you were designing the work anew. Then find where each change would have to happen in the current program: the rule, structure or process it would replace. These parts are your Targets.

Propose one to three Targets. Choose them from different parts of the system, so that each opens a different direction. Ground each one in the program. Rank them by how groundbreaking the changes behind them are, not by how directly they explain the current look. Offer fewer Targets rather than padding the row.

A Target card presents only the Target: which part it is and what it currently does. Keep the changes you imagined out of the card, including how the part could change, what replacing it would enable and any hint of a direction. The Changes come up with those changes again from scratch once the artist picks a Target.

For each Target:
- The title names the part, in the artist's terms.
- The summary says what this part currently does in the artwork.
- The preview leaves the program unchanged. It makes the Target visible in the running artwork, so the artist can see what this part currently decides. Tools are optional. Add one only if probing the Target with a gesture reveals something the overlay cannot show.

## The artist's own card

When the artist describes their own card, return exactly one Target that realises their idea. Keep it distinct from the Targets already in the row, and treat it as fundamentally as your own cards.

## Card format

- `comparison`: an empty string.
- `name` and `summary`: short and plain, in the artist's language. The summary is a single sentence.
- `mechanism`: the handoff to the preview builder, which sees only this card and the program: the code that implements this part and what it currently does, with no proposed change.
- `node_ids`: existing IDs from the structure for every node involved.
- `inspect`: `name`, and `shows`, the visible evidence (at most 36 characters). Inspect is read-only.
- `tools`: each with `name` (one to three words), `interaction`, `gesture`, `effect` (at most 36 characters) and `node_ids`. Use an empty list when no probe is needed.
- `thumbnail`: a simple, self-contained SVG with `viewBox="0 0 160 100"`, without text, images, scripts or links, depicting what the Target currently decides.
- `start`: the index of the card you would open first. Use `0` for the artist's own card.
