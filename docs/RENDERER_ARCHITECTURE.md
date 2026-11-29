# Renderer architecture (2D now, 3D later)

One blueprint, many renderers. Identity, memory, storage and navigation
never change when a renderer is added.

## Contract (`app/scripts/render/renderer.gd`)

- `renderer_id()` — stable identifier (`"renderer-2d"`).
- `capabilities()` — dimensions, hierarchy/rotation/animation support.
- `create_canvas()` — returns a `Control` the shell can embed.
- `render(canvas, blueprint)` — draws validated blueprint data.
- `supports(blueprint)` — whether the renderer accepts the data.

The 2D renderer (`forge/preview.gd`) implements this today: hierarchical
transforms, rotation, sampled animations, selection and drag editing.

## Future 3D renderer interface (specified, not implemented)

A 3D renderer will implement the same five functions, returning a
`Node3D` canvas instead of a `Control`. It will consume the same
blueprint fields (`parent_id` hierarchy, `rotation`, animation tracks)
plus future material/geometry metadata added to the schema. No 3D
models, modes or placeholders exist in this milestone; the interface is
documented so 3D work starts from the contract, not a redesign.
