# Roadmap

The authorized implementation sequence and exit gates are in [master directive §13](docs/source/BEAN_LYF_MASTER_BUILD_DIRECTIVE.md). M0.2 is **in progress and blocked**, not passed. Subsequent work must not be bundled into it.

M1 foundation/shell; M2 Forge; M3 Life Engine foundation; M4 memory/adaptation; M5 2D habitat/physics; M6 autonomy; M7 multi-entity interaction; M8 lightweight 3D; M9 optional local model; M10 Windows packaging/release candidate. Each requires implementation and its own evidence and gates. M0.1's earlier sequencing is superseded by the later master directive where they differ; see the decision log.

## M5.2 implementation update (2026-11-29)

A creature-centric vertical slice is implemented in the existing application: typed draft review/manual correction, creature instantiation into versioned habitat data, persistent care state, owner-consented knowledge and behavioral skill records, and safe audited deterministic actions. The Python model-independent foundation has an independent SQLite-backed creature service. Python test suites pass; Godot engine/runtime checks remain pending because an engine binary was unavailable in the sandbox. This update is not a release gate sign-off and does not change the roadmap's outstanding Windows, graphical, runtime or inference acceptance requirements. See [M5.2 report](docs/M5_2_CREATURE_CENTRIC_PLATFORM.md).

## M5.2.3 implementation update (2026-11-29)

Imagination Studio integration remains in progress on the active feature branch. It adds an offline deterministic parser boundary, typed/manual anatomy and personality editing, local revisioned drafts, existing Forge and procedural 3D previews, and explicit approval into the current creature/Life Core/habitat paths. Official Godot 4.7.2 headless project verification and the Windows/Pester/Python workflow passed on run `46576508213`; local Python regressions also pass. Six screenshot captures were explicitly skipped because the headless runner has no rendered framebuffer. Interactive graphical review, visual sign-off and separate full-process restart acceptance remain pending. It is not accepted or a release gate. See [M5.2.3 report](docs/M5_2_3_IMAGINATION_STUDIO.md).
