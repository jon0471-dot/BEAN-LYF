# BEAN LYF local AI platform architecture

The Python package in `bean_ai/` is an engine-independent local AI platform foundation. It owns model manifests and hash verification, runtime adapters, resource budgets, memory, bounded tools, training utilities and specialist routing. It does not import or require a desktop UI framework.

## Specialist ownership

- RIISHE: conversation, reasoning and instruction understanding (text).
- GIFTZ: programming, coding and technical execution (text).
- LAXII: image generation, editing and visual creation (image).
- JAZMII: video generation, editing and motion graphics (video).
- NIIKI: visual effects and compositing (image/video).
- GANGZII: sound generation, speech, sound design and audio processing (audio).

NIIKI is not a user-facing 3D modeller or authoring application. BEAN LYF's main product experience is lightweight 2D desktop companionship. Specialist routes remain unavailable unless a verified local model manifest declares the exact capability and modality, a compatible backend exists, and actual inference has been demonstrated. A small statistical text trainer is not production RIISHE/GIFTZ evidence.

## Desktop integration boundary

The active desktop application is Tauri 2 + TypeScript + Rust + SQLite. Its interface calls a small native command allowlist. The desktop shell does not start a local HTTP server or expose a network listener.

The Python AI runtime will be hosted as a local child process and connected through a private, bounded stdin/stdout JSONL protocol. The protocol must provide request IDs, strict schemas, body and output limits, cancellation, bounded concurrency, process supervision and deterministic shutdown. No shell command is ever derived from model text. Model output is untrusted and is passed to a separate policy validator before a permitted action can be applied.

Existing authenticated loopback RPC modules remain separate legacy/test tools and are not launched by the desktop application.

## Model and asset provenance

Every imported model requires a supported format, source, publisher, license, version and SHA-256. Hash verification proves the file matches its declared digest; it does not prove compatibility, safe behavior or successful inference.

A specialist may be described as operational only after a successful local inference proof for the exact installed model and backend. Image/video/audio assets must be validated for format, dimensions, duration, codec and size before storage. Owner-imported assets must remain distinguishable from AI-generated outputs.

## Offline guarantees

The desktop shell and routine companion experience use local storage and do not require a server, account, telemetry or cloud inference. Model downloads are explicit user actions. Normal companion behavior must remain available when all optional models are absent. Verify actual network isolation on Windows before release.


## Shared desktop specialist gateway

The desktop private JSONL protocol exposes a bounded \`specialists.list\` query and \`specialist.chat.start\` request. Both Pet Creation and Imagination Cloud use the same route, stream, cancellation and consent-gated conversation memory. Text chat is accepted only for specialists whose immutable ownership policy includes the text modality and whose exact local model/backend route is registered. RIISHE additionally retains the desktop's approved model lock. GIFTZ uses its own text route and system prompt. A completed inference records proof for the exact model/backend; configured-but-unproven routes are not described as operational. Non-text specialists are reported with their owned modalities but cannot be submitted through the text-chat endpoint.
