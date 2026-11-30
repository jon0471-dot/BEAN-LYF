# RIISHE Working Report — first desktop chat experience

**Implementation scope:** RIISHE product experience in the existing BEAN LYF Godot desktop shell, connected through the existing independent Python AI platform.
**Starting checkpoint:** `c4a084460e4ec3294a5fc7fd82cfcc7004321f34`
**Branch:** `arena/7fd2f066-bean-lyf`
**Inference boundary:** No Qwen weights were downloaded or loaded. Tests use deterministic fakes for generation; they establish the UI/backend contract, not neural inference.

## A. Executive summary

This milestone adds a dedicated RIISHE Chat destination to BEAN LYF's existing Godot navigation, a message/conversation interface, and a typed Godot client for the Python platform's authenticated loopback RPC. It also adds a `bean-ai serve` command so the independent Python platform can remain the owner of routing, model verification, inference, SQLite history, and the llama.cpp process.

The desktop page supports new conversations, session-local conversation switching, explicit opt-in to saved history, consent-gated display of saved conversations, confirmation before deletion, streamed token updates, stop/cancel, and visible runtime and error status. No canned assistant response is used. If a compatible local model/runtime is unavailable or inference fails, the interface reports that condition rather than supplying placeholder text.

The Python side adds bounded chat jobs over the existing local RPC server, status and conversation endpoints, cancellation delivery into the existing async chat stream, and bounded polling of token events. The actual generation path remains `LocalAIPlatform.stream_chat()` → `RiiSheConversationService` → `InferenceRuntime` → the configured backend. The Godot project is still optional; Python AI operation does not import or require Godot.

**What works now:** the new page is present in the existing app, and the loopback service, SQLite conversation APIs, consent checks, chat-job streaming/polling, cancellation, and error behavior are exercised with tests. **What is not established:** that a real model/runtime is installed or that neural generation works on any workstation. The Python service must be started separately and configured with model/runtime directories. Godot itself is not installed in the Arena environment, so the new GDScript has not been engine-compiled or visually launched here.

## B. Before versus after

| Before this milestone | After this milestone |
|---|---|
| The Python foundation had a CLI chat path and a local llama.cpp server adapter. | The existing desktop shell has a dedicated RIISHE Chat navigation page and UI for conversations. |
| The Python RPC server exposed status, hardware, models, and specialist information only. | It also exposes RIISHE runtime status, consent-gated conversation list/read/delete, and chat start/poll/cancel/close methods. |
| There was no desktop chat request path into Python chat orchestration. | The Godot client sends authenticated loopback RPC requests; Python routes them through the existing RIISHE conversation service. |
| SQLite APIs could save and read history, but the product had no desktop consent controls or conversation browser. | The UI asks for explicit consent before enabling saved history, shows consent state, and does not claim that disabling consent deletes prior records. |
| Model/runtime setup and inference remained unverified. | Runtime status is surfaced with distinctions between unavailable, configured, executable-present, loaded, and operational. These statuses do not claim inference merely because an adapter is registered. |

## C. UI changes

### Navigation and layout

- `app/scripts/main.gd` imports the new `app/scripts/ai/riishe_chat.gd` page, adds **11 RIISHE Chat** to the existing left navigation, registers the page in the existing page host, and adds its page title. Other destinations and app services are retained.
- `app/scripts/ai/riishe_chat.gd` builds the page using the tracked BEAN LYF theme tokens and shared components from `app/scripts/ui/theme.gd` and `app/scripts/ui/components.gd`.
- The page includes a conversation list, new-conversation action, saved-history refresh, history-consent control, status panel, message scroll area, multiline composer, send and stop controls, and a confirmed-delete dialog.
- User and RIISHE messages have distinct treatments. Generated text is appended as token events arrive; an empty state is shown before the first message. Enter sends; Shift+Enter inserts a line break.
- A new conversation receives a random 32-character hexadecimal ID. Session conversations are held in UI memory. Saved conversations are read from SQLite only after consent and are available again after the Python service/application restarts, subject to the same opt-in.

### Runtime and errors

The status area reports whether the local service is connected, whether an RIISHE route/model is registered and verified at service startup, whether the configured runtime executable is present, whether the pinned runtime identity has been checked, whether the model is loaded, and whether a generation is active. “Configured but not verified” is not presented as operational. A runtime identity is only checked when the server adapter probes it; an actual operational specialist proof still requires a successful non-empty inference stream.

If the service is missing, model routing is unavailable, or generation errors, the page displays an error/status message and does not make up assistant text. Recovery consists of starting/fixing the local service or runtime and refreshing status, or submitting a new request after the issue is resolved. The desktop page does not download models or launch an unconfigured runtime.

## D. Message execution flow

1. The user selects RIISHE Chat and types a prompt in `riishe_chat.gd`.
2. The page checks for non-empty text, enforces its UTF-8 byte limit, requires a current conversation ID, and passes the current session's explicit `consent` boolean to `riishe_chat_client.gd`.
3. The Godot client reads `user://ai/connection.json`. It accepts only a `http://127.0.0.1:<port>` URL and a bounded bearer token. It sends JSON-RPC requests with `Authorization: Bearer ...`; redirects are disabled and HTTP response bodies are bounded.
4. `bean-ai serve` starts `LocalAIPlatform`, opens the existing SQLite `MemoryStore`, registers the configured runtime (if supplied), and starts the existing `LocalRPCServer` on loopback. Its connection file contains a randomly generated token and is created exclusively rather than overwriting an existing file.
5. `LocalAIPlatform._rpc_chat_start()` validates allowed request fields, prompt encoding/size, conversation ID, token limit, explicit history-consent type, and route availability. It schedules a chat job on the platform's asyncio loop and returns a request ID.
6. The job consumes `LocalAIPlatform.stream_chat()` with that same ID and consent value. `RiiSheConversationService.stream_turn()` constructs the system/history/current-user messages and calls the shared runtime.
7. `InferenceRuntime` resolves the configured model/backend, rechecks model bytes before execution, reserves resources, and streams through the backend. For the M5.1 Qwen design this is the pinned `LlamaCppServerBackend` and its locally owned llama-server process.
8. Runtime token events are placed in the bounded job event list. The UI polls `riishe.chat.poll` (150 ms interval while generating), appends the returned token chunks to the RIISHE bubble, and continues draining batches until all events are consumed.
9. The conversation service persists the prompt/answer only after successful completion and only when the per-call consent was true and each record fits the existing 64 KiB memory record bound. The job reports terminal status and the UI updates its saved-history list when appropriate.

Important function references: `bean_ai/__main__.py::_serve`; `bean_ai/system.py::start_rpc`, `_rpc_riishe_status`, `_rpc_chat_start`, `_create_chat_job`, `_run_chat_job`, `_rpc_chat_poll`, `_rpc_chat_cancel`, `stream_chat`, and `close`; `bean_ai/conversation.py::RiiSheConversationService.stream_turn`; `bean_ai/runtime.py::InferenceRuntime.stream_specialist`/`stream`; and `bean_ai/llama_server.py::LlamaCppServerBackend.stream`.

## E. Streaming and cancellation

The local inference backend already emits streamed runtime token events. The desktop bridge does not hold a single long-lived HTTP response open; it exposes a bounded job protocol: start, poll, cancel, and close. Poll returns up to 64 events and about 1 MiB of encoded event data per response. Large token deltas are split into 16 KiB text chunks. The UI drains terminal jobs until `has_more` is false, so a large output is not silently treated as complete after the first poll.

The UI Stop button calls `riishe.chat.cancel`. The RPC handler schedules setting the job's `asyncio.Event` on the platform loop. That event is passed through `stream_chat()` and `RiiSheConversationService` to the existing runtime/backend cancellation path. A cancelled turn may leave partial text visible in the current UI session but does not count as a successful completion and is not persisted by the conversation service. Platform shutdown stops RPC admission, signals active chat jobs, awaits their cleanup, then closes the inference runtime and resources.

Automated tests verify event batching with a large fake stream and cancellation propagation with a fake async generator. They do **not** show cancellation of real Qwen generation.

## F. Conversation management

- **IDs:** the Godot page generates a random hex ID for each new conversation and passes it unchanged in every request. The Python server validates the ID and SQLite queries use parameter binding.
- **Session threads:** messages in a thread are held in the Godot page's memory, allowing the user to create/switch among session threads without persistence. This session-only content is lost when the app closes; the UI does not claim otherwise.
- **Saved list:** `MemoryStore.list_conversations()` returns bounded summaries. The RPC endpoint only returns them if `history_consent` is true. Preview text is clipped to 256 characters.
- **Saved message display:** `riishe.conversations.get` requires consent and returns the latest 32 saved messages for display, with a truncation flag when older records exist. The conversation service may use up to 200 history messages when forming the model request.
- **Switching:** the UI can switch among in-session threads. When consent is enabled, it can load an existing saved thread through the RPC endpoint. The test suite verifies listing and retrieving separate conversation IDs; Godot interaction itself was not run in this environment.
- **Deletion:** the UI exposes deletion only for a selected saved conversation and asks for confirmation. The Python endpoint independently requires both consent and `confirmed: true`. Deletion removes rows using existing `MemoryStore.delete_conversation()`; there is no fake delete state.
- **Restart:** SQLite rows persist across service restarts while the database remains. After restart, saved conversations are hidden until the user enables consent again. Existing tests also exercise closing/reopening `MemoryStore`; no full Godot restart test was possible here.

## G. Memory and consent

Consent is **off by default** in the UI and is not saved as a “remember my consent” preference. Enabling it first displays a confirmation that describes local reads and writes. Once enabled, the boolean is sent on each chat call and every saved-history operation. The user can disable it at any time. Disabling prevents future history reads and turn persistence; it does not erase previously stored records. Browsing and deletion of saved history are unavailable while consent is off.

The existing SQLite database is used; this milestone introduces no second memory store. New `MemoryStore.list_conversations()` adds bounded summaries over the existing `conversation_messages` table. The lower-level database connection is protected by the store's lock for service/RPC threads. There is no general memory dashboard or bulk-delete UI in this milestone.

## H. Runtime lifecycle and connection setup

The AI service is deliberately a separately started Python process; the Godot application does not own or embed Python. Start it from the installed package or checkout with the appropriate user-selected model and runtime directories and set `--connection-file` to the path displayed in the RIISHE status area. Example shape:

```sh
python -m bean_ai serve \
  --data-dir <local-ai-data> \
  --model-dir <verified-model-directory> \
  --llama-server <pinned-llama-server-executable> \
  --device-mode cpu \
  --connection-file <BEAN-LYF-user-data>/ai/connection.json
```

Use explicit CUDA settings and a positive `--gpu-layers` only when the local pinned build and hardware support that mode. This report does not prescribe workstation-specific resource values. The service may be started without a llama-server adapter to report the platform as unavailable; it will not return a canned answer.

At startup, the Python platform opens SQLite, discovers manifests, initializes resource admission, and registers the server backend only if configured. The RPC server binds loopback and uses a random bearer token. On orderly service shutdown, it closes the platform, requests cancellation/cleanup of active chat work, stops the owned runtime process, and removes the connection record only if the file still contains its own token. An abrupt termination may leave a stale connection record; the current workflow refuses to overwrite existing connection files, so stale-file recovery is a documented operator limitation rather than silent replacement.

A registered server executable is not the same as a verified runtime. The service can report whether its executable can be found, but the exact pinned version is probed on generation. The server/model are lazily started when a chat request reaches the backend. Status reports the currently loaded server model only when the adapter has loaded it and the process is still alive.

## I. Security and specialist boundaries

- Python RPC is bound to `127.0.0.1`, requires a random bearer token, caps request/response bodies, validates JSON-RPC shapes, does not log prompt payloads, and does not permit redirects through the Godot HTTP client.
- The Godot connection reader rejects non-loopback URLs, malformed ports, oversized connection records, and malformed/short tokens. The connection file is user-data content and must be protected by the user's OS account; Windows ACL behavior was not measured here.
- Chat API fields are allowlisted. Prompt size, max token count, conversation ID, request cursor, and event sizes are bounded. Errors shown to users are intentionally generic and do not reveal executable paths or internal process identifiers.
- The chat path does not invoke tools. No shell or arbitrary computer access is granted. Existing permissioned tools remain separate and are not connected to this UI.
- The official assignments remain unchanged: RIISHE conversation/reasoning; GIFTZ coding/programming; LAXII image work; JAZMII video/motion graphics; NIIKI 3D/VFX/animation; GANGZII sound/audio. This milestone implements no other specialist and adds no placeholder models.
- Local loopback authentication is not a hardened OS sandbox. Any configured Python handlers and child runtime binaries must still be trusted. No network egress, cloud fallback, or model download is added.

## J. Test evidence

### Commands and outcomes

| Command/check | Outcome | Evidence class |
|---|---:|---|
| `python -m unittest tests.test_riishe_rpc tests.test_riishe_ui_contract -v` (first combined run) | Exit 1; 7 passed, 1 errored. Polling a large fake stream returned HTTP 500 because `bean_ai/system.py` lacked the `json` import used for event-size accounting. The import was added. | Failure found and corrected during implementation |
| `python -m unittest tests.test_riishe_rpc tests.test_riishe_ui_contract -v` (final rerun) | Exit 0; 8 passed, 0 failed | RPC integration using a deterministic fake generation stream; static UI contract checks |
| `python -m unittest discover -s tests -v` (final run) | Exit 0; 89 passed, 0 failed, 0 skipped | Existing Python tests plus new RIISHE tests |
| `python -m py_compile bean_ai/system.py bean_ai/memory.py bean_ai/api.py bean_ai/__main__.py tests/test_riishe_rpc.py tests/test_riishe_ui_contract.py` (final run) | Exit 0 | Python syntax check |
| `python -m bean_ai --help` and `python -m bean_ai serve --help` | Exit 0; `serve` options were listed | CLI parser execution |
| `git diff --check` | Exit 0 | Whitespace/error-marker check |
| `python -m pytest --version` | Exit 1; `No module named pytest` | Pytest unavailable; used the repository's standard-library `unittest` suite |
| `command -v godot || command -v godot4` | No executable found | Godot compilation/headless GUI tests unavailable |
| `python -m ruff --version` | No executable/module found | Ruff formatting/lint unavailable |
| Godot `app/run_checks.py` / headless script checks | Not run: no `godot`/`godot4` executable was available | Not verified |
| `python -m pytest --version` | Not available: `pytest` is not installed; the repository's standard-library `unittest` suite was used | Environment check, not a test run |
| Ruff/lint | Not run: Ruff is not installed in this environment | Not verified |

### What the automated integration tests actually execute

- Start a real Python `LocalAIPlatform` and authenticated loopback RPC server; read status and verify unavailable/no-model behavior.
- Start the actual `python -m bean_ai serve` process with an empty model directory, read the generated loopback connection file, make authenticated and unauthenticated requests, send shutdown, and verify orderly connection-file cleanup. This tests service lifecycle and RPC only, not model execution.
- Exercise API chat-job start/poll/close and event batching using a deterministic fake async stream. The fixture emits a large delta to check chunking/poll continuation.
- Exercise cancellation propagation with a fake stream waiting on the supplied cancellation event.
- Exercise consent-gated list/read/delete endpoints against SQLite, with explicit delete confirmation.
- Existing Python tests cover SQLite persistence across store reopen, conversation consent, model/request integrity, resource cleanup, and n-gram training/generation.
- Static Python checks verify navigation registration and GDScript contract markers. These do not compile GDScript or exercise the controls in Godot.

### Not performed

No model was downloaded, opened, or loaded; no Qwen output was generated; no GPU or office PC was accessed; no Windows/Godot desktop build was run; and no UI screenshot was captured. No inference test in this report should be read as neural-model evidence.

## K. Actual limitations and remaining work

1. The local Python service must be started separately. The Godot app does not automatically locate a Python installation, launch the service, package it, or manage its lifetime.
2. Godot is absent in the Arena environment. The new page/client are not yet engine-compiled, rendered, keyboard-tested, or exercised through real Godot HTTPRequest signals. The app's headless regression suite remains a required follow-up on an environment with Godot.
3. No real model/runtime installation or inference was tested. The service may be configured while the runtime build is incompatible; the exact pin is checked on first generation. “Operational” still requires successful inference evidence.
4. Saved history display is bounded to 32 latest messages per loaded conversation and 200 conversation summaries; older messages are not displayed by this UI call, although existing stored rows are not deleted and the model orchestration may load up to 200 past messages.
5. The connection record is exclusive and removed on orderly shutdown. If the service is killed abruptly, stale-file recovery is not automatic.
6. No title editing, search, export, or bulk memory management is provided. There is no tool execution or agent coordination in RIISHE chat.
7. No screenshots are included because the UI could not be run in this environment; no visual evidence has been fabricated.

## L. Files changed and publication

The implementation commit staged only the following explicit milestone files; other existing untracked work was preserved and excluded:

- `app/scripts/main.gd` — RIISHE navigation and page registration; correct the shell's AI-service status note.
- `app/scripts/forge/creature_studio.gd` — clarify RIISHE chat is a separate local workspace, not a Creature Studio tool integration.
- `app/scripts/ai/riishe_chat.gd` — new desktop chat experience.
- `app/scripts/ai/riishe_chat_client.gd` — new authenticated local RPC client.
- `app/run_checks.py` — add new GDScript modules to the existing Godot check list.
- `bean_ai/__main__.py` — new `serve` command and connection-file lifecycle.
- `bean_ai/system.py` — RIISHE status/conversation/chat job RPC and shutdown cleanup.
- `bean_ai/memory.py` — bounded conversation summaries over the existing SQLite table.
- `bean_ai/api.py` — update API boundary description.
- `docs/AI_PLATFORM_ARCHITECTURE.md` — document the new client/service boundary.
- `tests/test_riishe_rpc.py` — real local service/RPC tests with fake generation.
- `tests/test_riishe_ui_contract.py` — static UI integration checks.
- `docs/RIISHE_WORKING_REPORT.md` — this report.

| Publication field | Result |
|---|---|
| Starting SHA | `c4a084460e4ec3294a5fc7fd82cfcc7004321f34` |
| Product implementation commit | `0780bad6abf63ea2aee8946e798e36c6428ef1b5` |
| Implementation push result | Normal fast-forward push succeeded on `arena/7fd2f066-bean-lyf` |
| Remote branch SHA after implementation push | `0780bad6abf63ea2aee8946e798e36c6428ef1b5` |
| Report metadata update commit / final branch SHA | This final metadata-only commit is reported in the completion summary. A report cannot embed its own commit hash without changing that hash. |
| Final push result | The report metadata update is pushed normally to the same assigned branch; final remote SHA is reported in the completion summary. |
| Unrelated files preserved | Yes: the pre-existing audit, AI foundation files, test, docs, and `artifacts/` remain unstaged and unchanged by this milestone |

No screenshots or model artifacts are included in the publication. Only the explicit milestone file list above is to be staged.

## M. M5.1-E — RIISHE runtime verification & integration audit (2026-11-29 UTC)

This section records a new audit of implementation commit `0780bad6abf63ea2aee8946e798e36c6428ef1b5`, starting from report checkpoint `08c031d1265e8b6eb21faf8ac9585e8ccf961fb2` on the assigned branch. The earlier sections above are the implementation checkpoint and are not M5.1-E evidence.

### M.1 Exact runtime path verified by source inspection

1. `app/project.godot` selects `res://scenes/main.tscn`. `app/scripts/main.gd` imports `res://scripts/ai/riishe_chat.gd`, registers the page under `pages["riishe"]`, and exposes the existing navigation destination. `RiisheChat._ready()` creates `RiisheChatClient`, builds the page controls, creates a session conversation ID, then starts service status refresh.
2. `RiisheChat._on_send_pressed()` checks active state, prompt emptiness, service connection and model availability; it appends the user's message to the current in-memory thread and calls `client.start_chat(current_id, prompt, consent)`. It refuses to send when the model is unavailable rather than inventing assistant text.
3. `RiisheChatClient.load_connection()` reads `user://ai/connection.json`, schema 1, requires `http://127.0.0.1:<1..65535>` and a 32–256 character token. `_rpc()` sends `POST /rpc`, `Authorization: Bearer <token>`, JSON-RPC `{id, method, params}`, has an 8-second timeout, disables redirects and caps responses at 16 MiB. Chat request methods are `riishe.status`, `riishe.chat.start`, `.poll`, `.cancel`, `.close`, and `riishe.conversations.list`, `.get`, `.delete`.
4. `bean_ai.__main__._serve()` composes `LocalAIPlatform`, starts RPC on an ephemeral port by default, publishes `{schema:1,url,token}` exclusively to the operator-supplied connection file, and removes that file on orderly shutdown only if it still contains the same token. The connection URL is generated by the RPC server from its fixed `127.0.0.1` host.
5. `LocalRPCServer` in `bean_ai/api.py` rejects non-loopback bind addresses at construction, accepts only authenticated `POST /rpc`, compares the bearer string with `hmac.compare_digest`, bounds request and response bodies, validates the JSON/RPC envelope, returns generic handler failures, and suppresses HTTP request logging. `GET /health` is unauthenticated and returns only `alive` plus `model_inference: not_implied`; it does not disclose the token or claim inference.
6. `LocalAIPlatform._rpc_chat_start()` allowlists fields, validates explicit boolean consent, prompt encoding/1 MiB size, conversation ID, max tokens and route availability; it returns `accepted` plus a 32-character request ID. `_create_chat_job()` registers an asyncio task. `_run_chat_job()` consumes `stream_chat()` events and stores bounded `{kind,text,error,model_id,metadata}` event dictionaries. Deltas over 16 KiB are split. `.poll` returns a cursor, up to 64 events/about 1 MiB, `has_more`, and `running`/terminal status. `.cancel` sets the same asyncio event passed into the conversation/runtime; `.close` only discards terminal jobs.
7. `stream_chat()` resolves the unique registered RIISHE route through `SpecialistRouter` against the registry and backend IDs. `ModelRegistry` verifies model file hash against the manifest. The actual backend is selected by the model's declared runtime; for the pinned Qwen configuration this is `LlamaCppServerBackend`, which does local pinned-runtime/model identity checks and emits token/done events. `RiiSheConversationService.stream_turn()` assembles system + consent-approved history + current prompt and forwards runtime events. No model weights were loaded in this audit.
8. The Godot `_poll_until_finished()` consumes event batches in order; `_append_token()` concatenates actual token text into the assistant label. On completion it reads `memory_persisted` metadata, marks session state and refreshes history/status. Failed, cancelled and unavailable paths show status and do not create a fallback answer.

Production contains no canned/test-only response provider. The fake streams in existing `tests/test_riishe_rpc.py` and the new `tests/test_riishe_godot_rpc.py` fixture are test-only injections; the latter uses a clearly named test-only fixture model file that is never parsed or loaded, and an injected deterministic stream. These are contract/integration-test output, not neural inference.

### M.2 Consent, history, deletion and security findings

- `_require_chat_consent()` accepts only the literal boolean `true`. List and get handlers refuse reads without it; `RiiSheConversationService` reads past messages only when that request's consent is true. Successful turns are persisted only when the same consent is true and prompt/output fit the 64 KiB per-record limit. Turning consent off does not delete earlier rows.
- `riishe.conversations.delete` independently requires consent and `confirmed is True`; it calls `MemoryStore.delete_conversation()`, which uses a parameterized SQL `DELETE` and commits. This proves logical row removal, not forensic erasure from SQLite free pages, WAL files, filesystem snapshots or backups. No secure-erasure claim is made.
- RPC binds IPv4 loopback only; the default token is 32 random URL-safe bytes; protected methods reject bad bearer tokens. Server request logs suppress headers and payloads. The CLI prints service address and connection-file path, not the token. The connection record is atomically/exclusively created; POSIX `mkstemp` mode is restrictive by default, but Windows ACLs and operator-selected file placement were not measured. `--connection-file` itself does not enforce containment under Godot's user-data directory. Protect the selected path with the OS account.
- Localhost bearer auth is not an OS sandbox and does not protect against a malicious process running as the same OS user. No penetration test, cross-user ACL test, or remote-network test was performed. User history is ordinary SQLite content, not encrypted at rest by this code.
- Official specialist ownership is unchanged. This path routes RIISHE conversation only; it does not grant GIFTZ shell access or implement other specialist providers.

### M.3 Executed verification, failed attempts and pending automated evidence

| Check | Result in this audit | Evidence class |
|---|---|---|
| `python -m unittest tests.test_riishe_rpc tests.test_riishe_ui_contract tests.test_riishe_godot_rpc -v` | Exit 0: 8 passed; 1 skipped because `RIISHE_GODOT_BIN` is not configured | Real Python RPC/service tests; static UI contract; gated engine integration not run locally |
| `python -m unittest discover -s tests -v` | Exit 0: 90 discovered, 89 passed, 1 skipped (official Godot client integration) | Full Python repository suite |
| `python -m unittest tests.test_riishe_rpc -v` | Exit 0: 3 passed | Real Python loopback server/CLI; test-only fake streams; health/auth/malformed request, streaming/cancel, consent/delete and service restart |
| `python -m py_compile bean_ai/__main__.py tests/test_riishe_rpc.py tests/test_riishe_godot_rpc.py app/run_checks.py` | Exit 0 | Python syntax only |
| `git diff --check` | Exit 0 at audit checkpoint | Whitespace check |
| PyYAML parse of `.github/workflows/riishe-windows-verify.yml` | Parsed; jobs `windows-riishe`, `godot-official-linux`; six Godot job steps | Workflow syntax structure only, not a GitHub Actions run |
| Search for installed `godot`/`godot4` and executable files | None found | Engine unavailable in local sandbox |
| Direct official Godot 4.7.2 archive download | Failed before download completed: redirected TLS connection to GitHub release-assets ended with `SSL_ERROR_SYSCALL` | No binary obtained; no local engine claims |
| Existing hosted Windows run `46347450905` at starting report SHA | Failed in repository tests: 88 passed, service lifecycle test returned child exit code 1 on Windows when terminated | Actual CI failure; led to Windows `SIGBREAK`/signal-handler shutdown fix and a graceful restart assertion |
| Windows job in new run `46348447250` at `81c49e4ebafad5b6731e8a919351461e70eea773` | **Succeeded**: workflow reports Windows environment/Pester/PowerShell/Python regression steps all passed; Pester was 6/6 | Actual Windows hosted workflow result; GitHub artifact logs remain inaccessible from this sandbox |
| Official Godot job in run `46348447250` at SHA `81c49e4` | Official archive download, pinned SHA-256 verification and version check passed; `app/run_checks.py` exited 1; integration step was skipped. Generic runner annotation only. | Official engine verification failed/incomplete |
| Official Godot job in diagnostic run `46348677940` at SHA `0cd6f02` | Failed in the same `app/run_checks.py` step. Its annotation fix did not surface the log because GitHub's shell `-e` exited on the pipeline before the reporting code. | Failed; diagnostic step itself needed correction |
| Official Godot job in run `46348871272` at SHA `8622986` | Official archive/hash/version passed, then `app/run_checks.py` failed. Engine output identified parse errors in `main.gd`: failed `simulation_engine.gd` preload, native `Environment` name collision, three uninferable `collection_list.selected` indexes (lines 450/464/478), and `nav[key]` out of loop scope (line 1221). | Actual engine errors; targeted fixes committed in `ad58fb8` |
| Official Godot job in run `46349211824` at SHA `ad58fb8` | Official archive/hash/version passed; after the targeted main-scene fixes, `main.gd` still reported unresolved `simulation_engine.gd` preload, with no root diagnostic because that script had not yet been checked directly. Windows/Python job passed. | Main parse blockers reduced, but engine suite still fails |
| Official Godot job in run `46349414991` at SHA `c9f616c` | Direct script check exposed `simulation_engine.gd:369`: `Expected indented block after "if" block`; the existing `return object` was not indented under the condition. Windows/Python job passed. | Actual parse failure identified; one-line indentation fix applied |
| Official Godot job in run `46349609338` at SHA `92becba` | Simulation parser passed; app compile next found native `Animation` alias collision in `forge.gd`, `repository.gd` untyped `source`, `components.gd` one-argument `style_box()`, plus unresolved `creature_spec.gd` preload. Windows/Python job passed. | Three direct blockers corrected |
| Official Godot job in run `46349852831` at SHA `b2bd2aa` | Windows/Python passed. Godot cleared the prior three root issues, then exposed untyped `Vector2` values (`pos`, `resize_handle`, `rotate_handle`, `to_start`, `to_now`) in `preview.gd`; dependent preload failures followed and the RPC integration step was skipped. | Added explicit types and moved the preview script earlier in parser checks |
| Official Godot job in run `46350091541` at SHA `2b63553` | Preview, Forge, and prior checks passed. Direct `creature_spec.gd` check then found a parser error at line 290: loop variable `trait` is reserved in this engine. Windows/Python passed; RPC integration skipped. | Renamed loop variable to `trait_name` |
| Official Godot job in run `46350290257` at SHA `71928a4` | Direct `creature_spec.gd` check passed. Remaining Godot checks found `riishe_rpc_client_checks.gd:88` calls coroutine `_on_send_pressed()` without `await` and tries to hold its void return; integration step was skipped. Windows/Python passed. | Changed cancellation test to start the callback deferred then stop it |
| Official Godot job in run `46350461251` at SHA `85b3bbd` | RPC client check now parses. `m2_checks.gd` then failed because its `Animation` and `Environment` preload aliases shadow native classes. Windows/Python passed; RPC integration skipped. | Renamed aliases and uses to `AnimationData` and `EnvironmentData` |
| Official Godot job in run `46350749109` at SHA `69f0e2c` | M2, Foundation2, and other previous script checks passed. `life_core_checks.gd:6` failed because preload alias `Engine` shadows a native class. Windows/Python passed; Godot↔Python RPC integration skipped. | Renamed alias/references to `SimulationEngine` |
| Official Godot job in run `46350944310` at SHA `c58ad3a` | Parser checks passed through all scripts; Foundation runtime regression then failed due to repeated `Node not inside tree` errors when `creature_3d_renderer.gd` called `Camera3D.look_at()` during detached scene construction. Expected blocked-directory diagnostics were also present, but these extra engine errors caused rejection. Windows/Python passed; RPC integration skipped. | Removed premature `look_at()`; default camera -Z faces the origin from its +Z position |
| Official Godot job in run `46351313485` at SHA `a3d7c34` | Foundation runtime suite passed with only its two expected blocked-directory diagnostics; the next `forge_checks.gd` invocation exceeded its 90-second per-check timeout. Windows/Python passed; RPC integration skipped. | Added progress markers, but the runner discarded captured output on timeout |
| Official Godot job in run `46351668422` at SHA `ce80633` | Reproduced the same Forge test timeout. Phase markers were not visible because `run_checks.py` reported only the timeout exception and discarded its partial stdout/stderr. Windows/Python passed; RPC integration skipped. | Runner now preserves partial child output when timed out and has a regression test for that diagnostic path |
| Official Godot job in run `46351957394` at SHA `2639899` | Timeout diagnostics showed Forge blueprint, store and interpreter tests passed; UI workflow then failed to create/select the Bob preset and indexed the empty animation array. The test's new draft retained the prior `eye` kind selection, so its intended body+eye fixture was actually two eyes; the subsequent unhandled index error left Godot running until timeout. Windows/Python passed; RPC integration skipped. | Explicitly select `body` before creating the new test creature's first component |
| Official Godot job in run `46352597634` at SHA `3493c0f` | Forge checks progressed past the prior fixture issue. M2 passed; Foundation2 then attempted `reloaded_life.profile` without checking its result and raised an invalid Dictionary access at line 71, timing out before useful assertion output. Windows/Python passed; RPC integration skipped. | Guarded the read and made the test report the actual reload error instead of aborting |
| Official Godot job in run `46352925088` at SHA `9b0135a` | The guarded Foundation2 check exposed a persisted profile validation failure: `Latest snapshot cannot be read: Simulation tick or random seed is invalid.` Serialized `tick`, `seed`, and `rng_state` were all JSON `TYPE_FLOAT` variants despite integer-valued content. Windows/Python passed; RPC integration skipped. | Identified JSON numeric type normalization as the required fix |
| Official Godot job in run `46353267548` at SHA `06e0b1a` | All script/parser checks, Forge checks and M2 passed. Foundation2 recorded 39 passes and 2 failures: persisted integer-valued tick/seed/rng fields parsed as floats and strict validation rejected the life snapshot; a restart assertion failed for the same reason. Windows/Python passed; integration skipped. | Identified JSON number normalization as the needed fix |
| Official Godot job in run `46353554719` at SHA `93c405b` | Life profile normalization and Foundation2 progressed past the prior persisted-number failure; the run reached `creature_studio_checks.gd` and failed its unexpected-error-output guard. The visible tail included Godot 3.x `wireframe` remap warnings. Windows/Python passed; integration skipped. | Improved CI annotation to put engine errors and failed assertions ahead of the tail |
| Official Godot job in run `46353814329` at SHA `c998827` | New diagnostics showed only `FAIL: voice requirement recorded, not generated` in `creature_studio_checks.gd`; its prompt asks for original sounds but not a voice, while the parser correctly records ambient SFX. Godot also emits non-fatal legacy `wireframe` remap warnings. Windows/Python passed; integration skipped. | Changed the regression assertion to check the ambient-sound requirement actually requested |
| Official Godot job in run `46354032352` at SHA `183d416` | Creature-studio assertion passed, then `life_core_checks.gd` reported failed exploration/goal and deterministic replay steps. | Added error details and a first-failure stop in the replay test |
| Official Godot job in run `46354279006` at SHA `6a776e3` | Diagnostics pinpointed `LifeCore.validate_simulation()` rejecting the RNG state after seeded exploration with `Simulation tick or random seed is invalid`; initial seed/tick remained valid while the RNG advances into a signed 64-bit state. Goal/replay steps then fail because validation aborts each step. Windows/Python passed; RPC integration skipped. | Removed the invalid nonnegative restriction on integer RNG state, retained strict integer typing and positive seed/tick checks, and added a negative-state contract test |
| Official Godot job in run `46354517018` at SHA `be8bd2b` | Official Godot imports/editor checks, script parsing, engine regression suites, RIISHE page callbacks and main-scene load all passed. The subsequent real Godot client↔Python service integration step failed; test output was not surfaced in annotations. Windows/Python passed. | Workflow diagnostics were amended to emit the integration log tail on failure |
| Official run `46354709452` at SHA `49d267c` | The improved annotation revealed 18 frontend RPC assertions passed and four failed: stop cancellation and selecting/rendering saved history were tested before the frontend's async cancellation lifecycle settled; a directly invoked consent dialog was left open, causing an exclusive-child-window warning when opening delete confirmation. Windows PowerShell/Pester/Python passed; standalone Godot phase passed. The service startup/auth/stream path proceeded far enough to reach these frontend callback assertions, but end-to-end integration is not passing. | Wait for a valid active request ID and cancellation completion; explicitly close dialogs when simulating confirmation callbacks |
| Official run `46354981030` at SHA `c1e3034` | Windows PowerShell/Pester/Python and standalone Godot phase passed. Integration produced 18 passes and 5 failures: the test's bounded cancellation wait began before the deferred send callback had run, so it immediately found no active request ID and cancellation/history-selection assertions cascaded. | Yield one Godot process frame after scheduling deferred send before awaiting the request ID |
| Official run `46355226099` at SHA `f0dd0f6` | Windows PowerShell/Pester/Python and standalone Godot phase passed. Integration produced 22 passes and one failure, only the cancellation callback's final status assertion. Inspection found `_poll_until_finished()` first set the intended cancellation message, then unconditionally replaced it with the service's generic `Generation was stopped.` error text. | Prevented the generic error field from overwriting the explicit terminal status; also limited the Stop handler's interim status to still-active requests. Official rerun pending |
| Direct official Godot 4.7.2 archive download from this sandbox | Failed before completion: redirected TLS connection to GitHub release-assets ended with `SSL_ERROR_SYSCALL` | No local binary obtained |

The workflow downloads the official 4.7.2 Linux x86-64 standard archive and verifies SHA-256 `cadd3204e728a35d3f13adb7fd0d7902636b79f6b95c40c265eb73b6c35329e4` (matched to GitHub release asset metadata inspected during this audit). The diagnostic run established that the existing main scene did not parse cleanly under the official engine: `Environment` aliases shadowed a native class, selected-index values were untyped, and a navigation dictionary key was used outside its loop. Narrow fixes renamed those aliases in `main.gd`, `simulation_engine.gd`, `repository.gd`, and `env_store.gd`, used typed `ItemList.get_selected_items()` values, and restored the navigation update to the loop. A direct parser check then found and fixed a missing indentation under an `if` in `simulation_engine.gd`. The next official-engine run passed that script check but exposed further compile blockers: `Animation` aliases shadow a native class; repository `source` inference is dynamic; `components.gd` calls a two-required-argument theme factory with one argument. Those were corrected. The following run then surfaced untyped `Vector2` inference in `preview.gd` (`pos`, handle points and rotation vectors), causing dependent preload failures. Explicit vector types are now declared and the preview script is checked directly before its dependents. That run passed preview and Forge parsing and exposed a reserved `trait` loop identifier in `creature_spec.gd`; it is now renamed to `trait_name`. The next run passed the direct creature-spec check and all earlier scripts, then failed parsing the cancellation test because it called the async send handler without `await` and treated its void result as a pending task. The test now starts the handler deferred and invokes stop after its initial async yield. The next run passed the RPC client script check and found the M2 regression script also used preload names `Animation` and `Environment`, shadowing native classes; these aliases and references are renamed `AnimationData` and `EnvironmentData`; a repository-wide search also found and fixed the same `Environment` alias in `foundation2_checks.gd` and `life_core_checks.gd` before the next run. That check set passed the M2 script, Foundation2, Forge regressions and RIISHE client/parser checks, then found a native `Engine` name collision in `life_core_checks.gd`; its preload alias and references are renamed `SimulationEngine`. The next run passed all parser checks and began runtime tests, but Foundation's expected directory-error test was accompanied by repeated camera `look_at()` errors because preview construction happens before tree attachment. The camera already sits on +Z and faces -Z toward the origin by default, so the premature call is removed. The next run passed Foundation runtime regressions, but `forge_checks.gd` then exceeded its 90-second check timeout. Progress markers are around that test's setup, store and UI phases. A repeated run confirmed the timeout but exposed a gap in the runner: `subprocess.TimeoutExpired` discarded the captured partial child output, hiding those markers. The runner now emits timeout stdout/stderr. The rerun showed blueprint, store and interpreter phases complete, then the Forge test's new creature lacked a body because the previously selected `eye` kind persisted across “New”; selecting `body` explicitly restores the intended fixture. That empty-animation test failure caused a later unchecked index and the 90-second timeout. This is a regression-test setup defect, not evidence of a production model/runtime problem. The corrected run progressed through Forge and M2; Foundation2 then raised an unhandled invalid access when it assumed a persisted life-profile reload always contained `profile`, obscuring the actual returned error and causing another timeout. The test now checks for an error/payload before dereferencing. The resulting diagnostic showed Godot JSON parsing returns integer-valued `tick`, `seed`, and `rng_state` as float variants; strict `LifeCore.validate_simulation()` then rejects the otherwise successful save. `LifeStore.read_json()` now converts only finite integral numeric fields to integers before validation, covering profile/simulation schemas, simulation counters, memory and behaviour ticks, and cooldown counters; fractional or non-finite values remain untouched and are rejected. The latest run progressed past Foundation2 and failed one `creature_studio_checks.gd` assertion: the test prompt requested original sounds, and the parser correctly recorded `movement_or_ambient_sfx`, but the assertion incorrectly expected an explicit voice request. The regression now checks the ambient-SFX requirement corresponding to the prompt. Godot also emits non-fatal legacy `wireframe` remap warnings during renderer checks; the engine output does not establish these as blockers. The next run passed that assertion and reached `life_core_checks.gd`, where paired seeded replay steps and resulting state/memory equality assertions failed. The test now captures the first pair's actual engine errors and stops the repetitive loop. The rerun exposed the root cause: `LifeCore.validate_simulation()` incorrectly required `rng_state >= 0`, although the engine's deterministic generator state is a signed integer bit-state and can become negative after seeded exploration; validation then aborted both exploration goal progress and replay steps. Validation still requires integer state and positive seed but no longer imposes a sign constraint on RNG state, with an explicit negative-state contract assertion. Official Godot run `46354517018` passed import/editor checks, all GDScript parser and regression checks, RIISHE page callbacks and main-scene load, but its end-to-end integration step failed. The follow-up `46354709452` exposed the precise frontend-test assertions: the test attempted cancellation before the async request lifecycle had settled, attempted saved-thread selection while cancellation was still active, and left its directly invoked consent dialog open before showing the delete dialog. The integration test now waits for the active request ID and terminal cancellation state and closes both confirmation dialogs when simulating their callbacks directly. These are test-harness sequencing/window-lifecycle corrections; do not infer that the integration passes until the next official run confirms it. Windows/Python and standalone Godot phases passed in run `46354709452`; end-to-end RPC and the overall Godot job did not. Run `46354981030` still failed integration: its check found the deferred send callback had not run before the bounded request-ID wait began, producing 18 passes and five failures; both other phases passed. The harness now explicitly yields one process frame after scheduling the deferred send callback, then waits for the active request ID and terminal cancellation state. Official run `46355226099` confirmed the cancellation request ID and saved-thread/list/delete callbacks proceed, reaching 22 passing frontend assertions; one final stop-status assertion failed. Inspection found `_poll_until_finished()` selected the intended user-facing cancellation status, then a later generic-error branch overwrote it with the service detail `Generation was stopped.`. Removed that redundant overwrite (the failed-state branch still displays its error), and kept the Stop callback's interim “Cancellation requested” status conditional on generation still being active. This targeted runtime fix has not yet been exercised by official CI.

The local Godot callback test `app/tests/riishe_page_checks.gd` instantiates the page in-engine and exercises session thread switching, confirmation-gated consent, consent-off behavior and refusal to synthesize output while unavailable. `app/tests/riishe_rpc_client_checks.gd` is the intended live integration test: real Godot UI page/client, authenticated RPC, invalid token and malformed-field rejection, streamed fake-provider output, history reads, saved-thread switching, confirmed deletion and client reconnect. Neither GDScript file has run in this local environment. The service CLI Python test does exercise orderly shutdown, connection-file deletion, health/auth, stopped endpoint, and a new service/token on restart.

### M.4 Scope, artifacts and current publication state

No screenshot was captured because no graphical Godot session ran. The upcoming Godot job is headless, so its results will establish import/parse/scene/callback behavior only, not visual rendering, Windows compatibility, export readiness or interactive keyboard/mouse behavior. No Qwen download, llama.cpp build, model load, neural inference, office-PC access or office-PC command occurred. `bean-ai` remains independent of Godot.

Targeted audit changes are confined to the report, the Python service's Windows console-shutdown handling and its lifecycle test, the Godot check runner plus two RIISHE GDScript test scripts, a test-only Godot↔Python RPC integration harness, and the existing RIISHE CI workflow. Previously untracked AI foundation files, audit/docs and `artifacts/` were not staged or edited.

Audit commit `81c49e4ebafad5b6731e8a919351461e70eea773` was pushed normally to `arena/7fd2f066-bean-lyf`; at this checkpoint local HEAD and `origin/arena/7fd2f066-bean-lyf` both matched that SHA. Only the eight explicitly staged milestone files were committed; the previously untracked AI foundation/audit/docs/artifacts remain untracked and preserved. Windows CI passed, but the official Godot job failed inside `app/run_checks.py`; the exact engine failure is not yet known. A diagnostic workflow change is being prepared; the publication summary must be updated again after that rerun, with final local/remote SHA and exact remaining blockers. No force-push or merge is authorized.
