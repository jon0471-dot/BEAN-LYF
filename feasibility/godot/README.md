# M0.2 Godot feasibility spike

This is a test workload, **not** the BEAN LYF application, Life Engine, final habitat or proof of Windows support. It is a separate minimal project and intentionally contains no product shell or controls. Engine candidate: Godot 4.7.2 stable standard (non-.NET); Compatibility renderer requested. No third-party assets are included.

2D workload: 1280×720, 60 fixed physics ticks/s, 3 simple moving CharacterBody2D instances with circle colliders, 12 static rectangular obstacles and 4 static walls; objects are generated on startup. Bounce is native `move_and_collide`; simple `AnimationPlayer` idle/move clips are state-driven. This is not an autonomy or comprehensive physics/animation test. The separate 3D workload consists of a camera, one directional light, a floor, 12 boxes and 3 fixed-step moving sphere meshes. It is intentionally not the later shared-world 3D renderer. The 2D and 3D scenes are distinct workloads: do not compare their FPS directly or treat either as product performance.

With the official Godot 4.7.2 editor installed, from the repository root:

```sh
godot --headless --path feasibility/godot --editor --quit
godot --headless --path feasibility/godot --fixed-fps 60 --script res://tests/verify.gd
godot --path feasibility/godot res://scenes/benchmark_2d.tscn
godot --path feasibility/godot res://scenes/benchmark_3d.tscn
```

Replace `godot` with the exact installed executable; on Windows use PowerShell's `&` with its path. These commands are instructions, not a claim of success. Capture timings from actual presented frames using an independently verified frame-capture tool; `_process` or physics ticks are not present times. Do not include editor runs or headless software results in the Windows hardware performance gate. Capture the hardware/driver/settings, raw frames, CPU/RAM, screenshots, hashes, logs and test results per [Windows protocol](../../docs/WINDOWS_VERIFICATION.md). An export preset and packaged Windows build are not yet provided. Further work must expand the physics/animation tests, validate the SQLite binding and test Windows/offline requirements before the milestone gate can pass.
