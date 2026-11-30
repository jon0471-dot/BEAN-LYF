# M5.1-G — provider gateway, OVHcloud option, and privacy boundary

**Status:** implementation and simulated-provider tests are present; genuine hosted-provider acceptance and M5.1-F local exact-lock inference remain separate and incomplete. No real OVHcloud API request was made for this work.

## Provider routing and identity

`LocalAIPlatform` composes a typed `InferenceProvider`. `BEAN_RIISHE_PROVIDER` accepts only `local` (default) or `ovhcloud`; an API key by itself never changes routing. The local option continues through the existing registered RIISHE route and exact local model/runtime locks without cloud fallback. The optional OVHcloud route uses hosted model ID `Qwen3.5-9B`; this is a different service/model identity, not the locally locked GGUF and never evidence for M5.1-F.

OVHcloud configuration is server-side only:

- `OVH_AI_ENDPOINTS_ACCESS_TOKEN` — credential, read only by Python; do not place in Godot, `.env` committed to Git, logs, connection records, snapshots, or issue reports.
- `BEAN_RIISHE_PROVIDER=ovhcloud` — explicit operator selection. If omitted or set to `local`, routing remains local even if an access token exists.
- `BEAN_RIISHE_REMOTE_MAX_TOKENS` — optional integer, default 512, accepted range 1–4096. Requested output is clamped to this maximum.
- `BEAN_RIISHE_REMOTE_TIMEOUT_SECONDS` — optional number, default 120, accepted range 1–300 seconds.

The provider fixes the HTTPS host to `oai.endpoints.kepler.ai.cloud.ovh.net`, model ID `Qwen3.5-9B`, and `/v1/chat/completions`; configuration cannot redirect production credentials to an arbitrary host. A local loopback URL injection exists only for tests. No package dependency is needed. Construction, startup, status, and readiness checks make no network request.

The request uses the OpenAI-compatible chat-completions payload with `stream: true`, bounded `max_tokens`, and `stream_options.include_usage`. SSE chunks map to the existing `started`, `token`, and `done` `RuntimeEvent` contract and existing RIISHE polling contract. Provider authentication, rate-limit/quota, timeout, network, malformed-stream, response-size, and context errors are surfaced with sanitized messages. Error response bodies and headers are not returned. The gateway makes one POST per accepted generation; no retry or hidden alternate provider is attempted. A provider generation that has started may incur usage even if the client subsequently cancels. Cancellation closes the active socket where possible; shutdown aborts active provider requests.

Usage counts are accumulated and made visible in Python status only when OVHcloud returns valid token counts. Missing usage is reported as unreported; it is not estimated. The provider page currently displays example per-million token prices; actual current pricing, billing eligibility, quota, and account terms must be checked by the operator before remote use. No free-tier or zero-cost claim is made.

## Explicit remote consent and data scope

The Godot page remains a local loopback client: the token never crosses into Godot or browser-facing code. When the service is explicitly configured for OVHcloud, the UI displays a remote provider label and a separate **Activate remote session** confirmation. The disclosure identifies hosted processing, data leaving the device, provider terms/retention, active thread context, and session duration. Remote sends are disabled until the user confirms; unchecking deactivates future remote sends. Local-history consent remains a separate control and is not silently turned on by remote consent.

For each accepted remote generation, Python sends only:

1. RIISHE's built-in system instruction;
2. the current prompt; and
3. at most the most recent 32 user/assistant messages explicitly supplied from that active thread, with at most 64 KiB of context text. The current prompt is separately limited to 64 KiB; the general local/RPC prompt cap remains 1 MiB.

The server rejects system/developer/tool/file context, unapproved fields, oversized context, and remote-context parameters while local provider mode is selected. It does not query SQLite for remote history. The UI's transient active thread is the source of any supplied history. No other threads, full memory database, files, private artifacts, credentials, tool grants, or tool execution are sent. If local saved-history consent is on, the existing conversation service may save the current turn to the local SQLite store after completion under its existing rules; that is independent of remote processing consent.

The provider uses the documented `chat/completions` route, not the Responses API. OVHcloud's Responses documentation says `store: false` for that route's unsupported stateful mode; this implementation does not infer or promise zero retention from that setting. Remote processing necessarily exposes submitted text to the provider under its current service terms and policies. Review the current applicable terms/privacy/retention policy before activation; do not send sensitive content unless appropriate.

## Bounds and failure handling

- Output: configured limit, default 512 and hard maximum 4096 tokens.
- Concurrency: at most one hosted generation at a time per Python service instance; new requests are rejected as busy rather than queued or automatically retried.
- Request timeout: configured 1–300 seconds, default 120.
- Active-thread context: maximum 32 messages / 64 KiB; current remote prompt maximum 64 KiB (the general local/RPC prompt limit remains 1 MiB).
- Response: maximum 16 MiB and maximum 1 MiB per SSE event.
- Provider endpoint/model are fixed; authorization is a server-side bearer header over verified TLS.
- No startup/health probes, auto-retries, automatic failover, recurring jobs, or background generation.
- HTTP 401/403, 429, quota/account errors, timeout, and generic network/provider failure have honest distinct messages. Provider payload bodies are intentionally omitted to avoid leaking sensitive content or reflected tokens.
- Cancellation is best-effort once a request reaches the provider; cancellation cannot reverse already incurred provider processing/billing.

## Verification and acceptance labels

Run the deterministic simulated tests with:

```sh
python -m unittest tests.test_inference_providers tests.test_riishe_rpc tests.test_m51_local_ai tests.test_riishe_ui_contract -v
```

`tests/test_inference_providers.py` starts a local fake HTTP server and asserts payload, SSE token mapping, usage parsing, token cap, fixed endpoint, secret handling, cancellation, context bounds, missing-key behavior, status classification, and no retries. It never contacts OVHcloud and never demonstrates that the live model/API is available or billable. These results must be called **SIMULATED provider tests**, not hosted acceptance or local-model acceptance.

### Separate acceptance status

| Gate | Status |
|---|---|
| Python provider contract + fake-server behavior | SIMULATED; current local suite: 111 tests run, 3 skipped, 0 failures |
| Live OVHcloud auth, model availability, streaming, rate limits, and usage | NOT RUN; no test credential/use authorization supplied |
| Exact locked local Qwen GGUF through real Godot → authenticated RIISHE RPC → pinned llama.cpp | M5.1-F INCOMPLETE; requires the separate exact-lock host acceptance in `docs/M5_1_RIISHE_LLAMA_CPP.md` |

Never convert one gate into evidence for another. No billable generation was authorized or requested by this implementation.

## Official OVHcloud references checked (2026-11-29)

- [Qwen3.5-9B catalogue](https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog/qwen-3-5-9b/) lists the hosted identifier, the `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1` base, OpenAI-compatible `/chat/completions` example, `Qwen3.5-9B`, streaming capability, and published input/output token prices. These may change; this implementation deliberately does not embed prices.
- [AI Endpoints Responses API guide](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-responses-api) identifies Responses as a newer OpenAI-compatible route, says to use `store: false` because statefulness is not managed there, and notes route behavior can vary by model. The gateway instead uses the catalog's chat-completions path and does not equate `store: false` with zero retention.

Documentation verification was read-only. No hosted generation request, account API call, health probe, or credential test was made.
