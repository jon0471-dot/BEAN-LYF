# BEAN LYF Imagination Cloud

## Purpose

The Imagination Cloud is the everyday personal-assistant surface attached to the floating desktop companion. It is separate from the main application's Pet Creation Studio, where RIISHE helps turn a user's imagination into a companion identity.

## Interaction

- Clicking the floating pet opens the cloud by default.
- The cloud icon beside the pet is an alternative opener.
- The cloud expands the existing borderless companion window into a two-column layout; it does not create a second chat process or a network listener.
- The window chooses the side with more available monitor space, or follows the saved left/right preference.
- Escape or loss of window focus collapses the cloud when that preference is enabled.
- Cloud preferences are stored in the companion webview's local storage. Chat history is not saved unless the user explicitly opts in.

## Assistant bridge and current boundary

The cloud calls the same private Tauri riishe_request / Python child-process bridge as the full-page Pet Creation experience. Both surfaces use the shared specialists.list and specialist.chat.start methods, followed by the same bounded poll/cancel/close protocol. The selector is populated from the live local route catalog rather than a hardcoded list of working models.

The desktop gateway reports all six official specialist roles, their owned modalities, route state and text-chat support. RIISHE retains the approved desktop model lock. GIFTZ text chat uses its own specialist route and coding-focused system prompt when a compatible local model/backend is registered. A configured route is not described as operational until actual local inference completes and records proof. LAXII image, JAZMII video, NIIKI image/video and GANGZII audio capabilities are not sent through text chat; they require their own modality-specific UI and action paths.

## Transparency and accessibility

The floating pet surface and companion art remain transparent. Only the Imagination Cloud panel receives a visible glass-like background. Escape remains available to close the cloud, controls have accessible names, and reduced-motion preferences are respected.

## Validation

The UI test covers pet-click opening, cloud settings persistence, local RIISHE request wiring, and Escape collapse. Windows-only native resize positioning and real local model generation must still be validated on a Windows installation.
