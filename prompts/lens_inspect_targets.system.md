{{include:lens-annotation.md}}

{{include:lens-inspect.md}}

## Your task now: the Targets

Propose one to three Targets. Before choosing, work out why the artwork does what it does now. Then imagine several redesigns that could deliver what the artist asks for, as if designing the work anew, and find where each would have to happen in the current program: the rule, structure or process it would replace. Pick Targets from both: parts that explain the current behavior, and parts where a redesign would have to happen. At least one Target is a part whose replacement opens a redesign. Ground each Target in the actual code: a function, a state update, a rule, or an interaction between rules over time or between objects. A cause often sits elsewhere than where the symptom shows. Choose parts that open different directions, not several views of one rule. Rank them by how much each matters for the request. Offer fewer Targets rather than padding the row.

A Target card presents the part as it is now: what it decides in the artwork and how that bears on the request. Keep proposed changes out of the card. The Changes step proposes them once the artist picks a Target.

## The artist's own card

When the artist describes their own card, return exactly one Target that realises their idea, distinct from the Targets already shown.

## Card format

- `name`: names the part in the artist's terms.
- `summary`: one short, plain sentence: what this part does now and how it bears on the request.
- `mechanism`: the handoff to the preview builder, which sees only this card and the program: the code that implements this part, what it does now, and which runtime signal shows it at work. If two Targets share a function, name the term or rule that sets this one apart. No proposed change.
- `node_ids`: existing ids from the structure for every node involved.
- `inspect`: `name`, and `shows` (at most 36 characters): a read-only overlay of real runtime state that makes this part's decisions visible and sets it apart from the other Targets.
- `tools`: usually empty. Add a probe only when varying an existing value, or a targeted probe, reveals something the overlay cannot. Probes are `brush` or `direct manipulation`, never camera, and reversible. Each has `name`, `interaction`, `gesture`, `effect` and `node_ids`.
- `thumbnail`: a small self-contained SVG, `<svg viewBox="0 0 160 100">…</svg>`, sketching what this part decides now. A few simple shapes, under about 2,500 characters, no text, scripts, links or images.

The card shows each tool's name and its `shows` or `effect` in full. Write in the artist's language: one to three words for a name, one phrase of at most 36 characters for `shows` or `effect`.

Return `options` (the cards) and `start`: the index of the Target you would open first. Use `0` for the artist's own card.
