## Palette and presets

The design has two layers.

**Palette**: every material (entity or behavior) designed for this artwork. A material's content in the palette is its default; materials carry no links, because links belong to presets.

**Preset**: one complete, coherent artwork structure built from the palette. It lists the entities it uses (with each collection's `members`) and the behaviors it uses (with each behavior's `targets`). Links in a preset only point at entities in that same preset. A preset only assembles materials: their content is always the palette's. The artist loads a preset onto the canvas as a starting point and works on the canvas from there.
