# World simulation — requirements only

A shared authoritative world model is independent of 2D/3D renderers. Fixed physics ticks, render frames and scheduled decision cycles are separate. M5 targets 2D habitat objects, movement, boundaries and interactions; M8 adds lightweight 3D after the 2D core. Rendering must not silently create divergent world state. Neither simulation nor renderer is implemented. See [Windows protocol](docs/WINDOWS_VERIFICATION.md) for the separate M0.2 scene workload and evidence plan.
