# Offline and privacy — requirements only

Normal use must not require a BEAN-hosted service, cloud inference, account, local HTTP server or network listener. No telemetry/analytics by default. User data and memories remain local by default; optional network actions must be explicit and disclosed. Embedded inference or private process pipes are preferred for optional local models. Verify with network disconnected and outbound/listener monitoring, including loopback; [protocol](docs/WINDOWS_VERIFICATION.md). These are design requirements, not verified properties of a shipped app.
