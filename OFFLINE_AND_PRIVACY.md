# Offline and privacy

Normal BEAN LYF desktop use must not require a BEAN-hosted service, cloud inference, account, local HTTP server or network listener. No telemetry or analytics by default. User data and memories stay local by default; optional network actions require explicit user consent and disclosure.

The active desktop shell uses local SQLite storage and Tauri native commands. It does not start a loopback HTTP server. The Python AI core remains independently runnable and is intended to be connected through a private bounded process protocol.

Optional model downloads/imports must be explicit, with provenance, version and SHA-256 verification. A verified model file does not prove successful inference. Imported artwork must be distinguished from AI-generated artwork.

Verify offline use with network disconnected and outbound/listener monitoring. No such Windows acceptance result is claimed yet.
