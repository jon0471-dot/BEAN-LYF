# 2D companion presentation and animation

The active product is a lightweight 2D desktop companion, not a game world or game-engine project.

The desktop companion renders a stable identity-backed visual with a small, state-driven animation set:

- idle and breathing;
- attention and looking toward pointer/input;
- happy, curious and surprised reactions;
- sleeping/resting;
- speaking/listening indicators when backed by actual conversation events.

Rendering state is presentation-only. It must not mutate authoritative identity, memory or behavior state. Reduced-motion and pause controls are required. Keep animation bounded and efficient on integrated graphics.

Future LAXII and JAZMII assets are imported through validated asset references. AI output must never be claimed when the UI is displaying an authored fallback illustration.
