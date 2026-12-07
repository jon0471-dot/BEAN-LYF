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

The cloud calls the same private Tauri riishe_request / Python child-process bridge as the full-page Pet Creation experience. It uses the existing bounded chat start/poll/cancel/close protocol and does not claim a reply until local generation returns tokens.

This milestone establishes the floating chat surface and its RIISHE conversation path. It does not claim that GIFTZ, LAXII, JAZMII, NIIKI, or GANGZII production runtimes are connected to this interface yet. Those specialist capabilities must use the shared BEAN AI orchestration layer and be enabled only when their real local runtimes and actions are verified.

## Transparency and accessibility

The floating pet surface and companion art remain transparent. Only the Imagination Cloud panel receives a visible glass-like background. Escape remains available to close the cloud, controls have accessible names, and reduced-motion preferences are respected.

## Validation

The UI test covers pet-click opening, cloud settings persistence, local RIISHE request wiring, and Escape collapse. Windows-only native resize positioning and real local model generation must still be validated on a Windows installation.
