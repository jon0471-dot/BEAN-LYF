# Real-time character rig

`godot/rig.gd` turns the revision's flat `spec` dictionary into a Godot 4.7.2 scene. Both the interactive stage and the offline renderer use this script. The autonomous runtime only needs the saved identity to reconstruct its appearance.

## Public interface

| Method | Contract |
| --- | --- |
| `build(spec)` | Replace the actor's previous skeleton, materials and facial controls. The runtime never evaluates code from the specification. |
| `react(emotion)` | Ease into a named expression. The controller chooses the reaction and its duration. Unknown names resolve to calmness. |
| `look_at_point(x, y)` | Set gaze and head direction in the range −1 to 1, with positive Y pointing down. |
| `set_speech(amount)` | Feed the normalized amplitude of the currently playing audio. Send zero on interruption or completion. |
| `export_glb(path)` | Write a self-contained GLB with an idle clip and return a Godot error code. The caller owns the output directory. |

The actor faces positive Z and stands on the XZ plane. The portrait camera looks at a point 1.87 units above ground. The render worker uses a 4.65-unit orthographic height.

## Parameters

| Fields | Values |
| --- | --- |
| `color`, `accent`, `belly`, `eyes`, `hair_color` | HTML color strings, rendered opaque |
| `face_shape` | `round`, `oval` or `square` |
| `ears` | `long`, `round`, `pointed`, `floppy` or `none` |
| `arms`, `legs`, `eye_count` | 0–8 arms or legs, 0–5 eyes |
| `wings`, `horns`, `antennae`, `tail`, `hair`, `scarf`, `robot`, `spots`, `nose` | Booleans |
| `body_scale`, `head_scale`, `arm_length`, `leg_length`, `ear_length` | Scalars clamped to 0.65–1.30 |
| `skin_roughness`, `speed`, `seed` | Roughness 0.1–1, motion rate 0.25–2.5, deterministic idle phase |
| `texture_path` | Optional revision-local material texture. The renderer accepts PNG, JPEG or WebP. The creator does not automatically texture-map uploaded photographs. |
| `parts` | Up to 12 extra geometry descriptions, each with an optional reflected copy |

The geometry builder generates UV coordinates, smooth surface normals and vertical shading for parameterized superellipsoids. The live `Skeleton3D` drives rigid attachments for the spine, head, shoulders, wrists, legs, wings and tail when present. Brows, pupils, ear pivots, blinking eyelids and two relative mouth morphs provide facial motion. The pose table includes the 21 base reactions in the creation manifest. Praise, criticism, success and failure map to related expressions.

## Additional geometry

Each object in `spec.parts` describes a single local shape. Multiple shapes can form a crown, a shell, a wheel assembly or other anatomy. The model adapter converts proposed positions and dimensions from integer hundredths into the scene units below. The saved specification, real-time rig and renderer all use scene units.

| Field | Saved value |
| --- | --- |
| `name` | Human-readable label. The renderer prefixes names with a unique index and sanitizes the first 28 characters. |
| `parent` | `Head` or `Spine`. The shape follows the corresponding joint and inherits its local proportions. |
| `shape` | `sphere`, `box`, `cylinder`, `cone`, `torus`, `capsule` or `fin` |
| `position` | Three numbers for the center, relative to the parent. Each coordinate is clamped to −1.8 through 1.8. Positive Y points up and positive Z points toward the face. |
| `size` | Full width, height and depth before rotation. Each dimension is clamped to 0.03–2.4. |
| `rotation` | Optional X, Y and Z angles in degrees, clamped to ±360. The default is zero. A torus lies in the XZ plane until rotated. |
| `color` | `#RRGGBB` or a palette key from `color`, `accent`, `belly` and `eyes`. The fallback is `accent`. |
| `mirror` | A Boolean. When true the rig reflects lateral position and orientation across the YZ plane. A centered shape with identical reflected angles is drawn once. |

At the default proportions the head measures 1.98 × 1.64 × 1.58 and the torso measures 1.28 × 1.54 × 1.12. This saved fragment adds a pair of outward-facing fins.

```json
{
  "parts": [
    {
      "name": "Fins",
      "parent": "Spine",
      "shape": "fin",
      "position": [0.94, 0.16, -0.25],
      "size": [0.65, 1.25, 0.25],
      "rotation": [0, 0, -59],
      "color": "accent",
      "mirror": true
    }
  ]
}
```

The renderer ignores invalid parents, unknown shapes and malformed vectors. It lifts parts that extend below ground in the rest pose and scales oversized assemblies uniformly to leave room for rotation. Check the front, side and back views before approval. Placement constraints do not prevent every intersection with moving limbs. The GLB retains each part as a separate mesh under the corresponding joint.

## Boundaries

The current model is a stylized procedural character with variable anatomy. It cannot reconstruct an arbitrary human likeness or infer general mesh topology from photos. Rigid skin pieces can intersect at extreme dimensions and poses. Speech follows an amplitude envelope. It does not infer individual phonemes or visemes. The exported GLB stores named joint nodes, a four-second idle animation and the `Open` and `Frown` morph targets. The live reaction controller remains in the Godot runtime.

From the project root, run the scene graph, motion, mouth deformation, GLB reimport and rebuild checks with the following command.

```powershell
& '.\.tools\Godot_v4.7.2-stable_win64_console.exe' --headless --path godot --script res://rig_test.gd
```
