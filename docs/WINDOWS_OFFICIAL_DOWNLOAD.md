# Official Godot 4.7.2 download and identity check (Windows)

This is a procedure to execute on a real Windows development machine, not a claim that it has been executed. Use the standard (non-.NET) editor and matching standard templates from the [official archive page](https://godotengine.org/download/archive/4.7.2-stable/) or its [official GitHub release](https://github.com/godotengine/godot/releases/tag/4.7.2-stable). Do not download from unofficial mirrors. Save outside the repository.

As of the observed upstream GitHub release metadata, the Windows x64 editor zip is `Godot_v4.7.2-stable_win64.exe.zip` with SHA-256 `731980f9608d61333e5baf54a2ef17210acc7a538446c0cb9969f002aca1e953`; standard templates `Godot_v4.7.2-stable_export_templates.tpz` have SHA-256 `f298490b8d44d934be425a5a65a51bf15f422428b229a06a6e11d9ffea248011`. Reconfirm both digests independently against the release asset metadata before use. These are hashes of the **downloaded archives**, not the extracted editor executable or exported application.

In PowerShell, from the download folder:

```powershell
Get-FileHash .\Godot_v4.7.2-stable_win64.exe.zip -Algorithm SHA256
Get-FileHash .\Godot_v4.7.2-stable_export_templates.tpz -Algorithm SHA256
```

Compare each hash with the corresponding current official release digest; **stop on mismatch**. Save the full outputs. Extract the editor and run its console executable with `--version`; record the output. Install the matching templates from the `.tpz` using the editor's template manager. For M1, follow [M1 Windows visual verification](M1_WINDOWS_VISUAL_VERIFICATION.md) for import, tests, export, clean launch, screenshots, monitoring and physical hardware measurements; the separate [M0.2 Windows protocol](WINDOWS_VERIFICATION.md) applies to the feasibility spike. A source-built Linux executable is not an official release binary and cannot satisfy these checks.
