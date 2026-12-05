# Companion behavior and local interaction

BEAN LYF's first product is a personal creature living on the user's desktop, not a game or simulated 3D world.

The runtime has a persistent companion identity plus a small deterministic behavior state machine. Initial states include idle, attention, happy, curious, resting and speaking. Pointer, click, focus and completed conversation events may trigger finite validated transitions.

A behavior proposal from GIFTZ is untrusted data. It must be schema-validated, permission-scoped and reviewed by a deterministic policy layer. It cannot execute host commands, access arbitrary files, create network requests, install software or change permissions. Every allowed action is bounded, cancellable and auditable.

The 2D renderer is separate from the state machine. Idle animation and pointer reactions remain available without local AI models. A local model may suggest a reaction but cannot independently authorize side effects.
