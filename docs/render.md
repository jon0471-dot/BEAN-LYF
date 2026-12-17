# Local model, portrait and video exports

`bean/render.py` runs the official Godot executable selected by `bean.engines.GODOT`. Workers receive one private JSON job file and write into a temporary directory beneath the destination. Output filenames are fixed by the worker. Neither workflow needs a server.

## Assembly

`assemble(spec, folder, stop)` returns counts for reachable meshes, vertices, materials and joints, plus lists of morph names, animations and portrait filenames.

1. Godot exports `character.glb` in headless mode. The validator checks GLB chunks, self-contained resources, joint reachability, required surfaces, facial morphs and idle animation channels.
2. The Windows renderer draws the same rig into a 1024 × 1024 transparent viewport. The three views are `portrait.png`, `side.png` and `back.png`. The process uses an offscreen window solely for a graphics context. It never reads the desktop.
3. The worker checks transparent margins, dimensions, nonempty pixels and contrast. Only validated assets move to the destination.

## Standalone objects

Set `object_only` to JSON `true` and supply 1–12 shapes in `parts`. The shapes follow the [same dimensions, colors, rotations and mirroring conventions](rig.md#additional-geometry) as character attachments. All positions share a single object origin. The renderer ignores `parent` in this mode. A negative Y coordinate puts a part below that origin.

The following example creates a base and two uprights.

```json
{
  "object_only": true,
  "parts": [
    {"name":"Base", "shape":"box", "position":[0,-0.5,0], "size":[1.6,0.2,0.8], "color":"#183f52"},
    {"name":"Post", "shape":"cylinder", "position":[0.6,0.1,0], "size":[0.14,1,0.14], "mirror":true, "color":"#ffab63"}
  ]
}
```

Godot centers the complete assembly using its combined axis-aligned bounding box. It then scales all parts together using the height and the largest radius swept by any vertex during a full turn. The GLB contains one root and only the requested mesh instances. Validation rejects missing mirror copies, hidden nodes, animation tracks, skins and character geometry. Invalid object requests fail without generating a fallback lifeform.

The low-level assembly function keeps the same `character.glb` staging filename in both modes. The agent labels standalone exports `object.glb`. Object jobs return zero joints and empty animation and morph lists. They produce the same three transparent PNG views. A turntable can include narration and a slight change in camera framing. No lip motion is applied to objects.

## Movie

`movie(spec, folder, stop, seconds=4, speech=None)` returns the path to `introduction.mp4`. The encoder renders a rotating view at 720 × 720 and 24 frames per second, then creates an H.264 video. Supply the result of `bean.voice.synthesize` to animate the jaw from its envelope and include AAC narration. The render extends to fit the spoken sentence and pads short audio with silence. Total supported length is 0.5–60 seconds. The agent may expose a smaller range.

FFmpeg and ffprobe must be available on PATH. The renderer checks for frame changes and verifies codec types and encoded frame count. Intermediate PNGs are removed when the operation finishes, fails or is cancelled. Each final file is replaced only after validation. This is a procedural turntable of the saved rig, with no generative video model.

## Integration tests

The following command needs a Windows graphics session and the project's configured Python environment. The tests use the real Godot renderer, voice synthesizer, FFmpeg and ffprobe. They exercise transparent three-view output, a multi-limbed rig, a standalone lantern with mirrored supports, a thin dark platter, invalid object input, corrupted GLB detection, audio/video duration agreement, decoding and cancellation after the first actual frame.

```powershell
& '.\.venv\Scripts\python.exe' -m unittest discover -s tests -p 'test*render.py' -v
```
