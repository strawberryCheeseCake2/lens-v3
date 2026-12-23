## Building a debug card

- The supplied base is the program before the experiment. A Change can introduce, replace or remove rules, state and dependencies across the program to deliver the chosen result for the picked Target.
- "What the artist has set" (from the lens's `capture()`; null when it could not be read) holds what they did with the tools so far. Make compatible settings this program's starting values. If a Change replaces their original rule, use those inputs in the replacement where their intent still applies.
- The tool list is this card's: its `inspect` as the Inspect tool, listed first and active at start (read-only, drawn from the live variables every frame, never changing the logic or state), then its `tools`, each implemented as described, with its name. Do not offer the base program's own tools, and hide its overlays; keep their code where the previewed logic or the starting values still need it.
- `capture()` returns both: the starting values carried over (under the same keys when they mean the same thing) and everything the artist sets with this card.
- When this program first runs, the app calls its `restore()` with that same snapshot from the base program, so compatible painted regions, strokes and other inputs carry over. `restore()` takes the keys it knows and leaves the rest at their starting values, without failing on missing or unknown keys.
- Keep the canvas size and the `// [node_id] Name` markers that link the sketch to its nodes. Preserve unrelated artwork. Leave logic changes as previews until the artist applies.
