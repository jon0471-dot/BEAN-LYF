# Local hardware and performance targets

BEAN LYF is a lightweight Windows desktop companion application. Its primary experience is a conventional UI plus a small 2D transparent floating window. A dedicated GPU is not required for routine UI, local identity storage or deterministic companion presentation.

Optional AI inference depends on the specific installed model and runtime. Model selection and resource allocation remain internal; normal UI must not expose hardware tiers or imply that a task succeeded when local inference did not occur.

## Performance goals (not yet measured)

- Responsive application shell on integrated graphics.
- Low idle CPU and memory consumption.
- Lightweight 2D animation with pause/reduced-motion support.
- No continuous high-frequency inference loop.
- Bounded concurrency and memory budgets for optional local models.
- Keep the desktop companion responsive while background creative jobs run.

No Windows hardware compatibility or frame-rate result is claimed. Record exact hardware, Windows build, runtime/model, workload and raw measurements during acceptance testing.
