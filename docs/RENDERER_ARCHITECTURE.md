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

## M3 procedural 3D preview (implemented in code; engine verification pending)

`render/creature_3d_renderer.gd` embeds a real `SubViewport` inside a
`SubViewportContainer` (`Control`) so the current shell can host a Godot 3D
scene without changing its UI contract. It builds `MeshInstance3D` nodes,
materials, lights, a camera, a floor, and an `AnimationPlayer` from the
versioned procedural component definitions in a creature project. Mesh and
node objects are not serialized; project JSON stores parameters and rebuilds
them on load. The existing schema-v2 2D blueprint is stored alongside the
new project unchanged and remains renderable by `forge/preview.gd`.

This is a local procedural preview—not a NIIKI result, imported GLB/glTF
pipeline, general-purpose sculpting system, skeletal rig, or evidence that
the external AI services are connected. Godot 4.7.2 runtime and graphical
verification are still required. Identity, memory, and behaviour remain
renderer-independent and Life Core simulation remains unimplemented.
