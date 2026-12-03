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

### M.3 Executed verification, failed attempts and final automated evidence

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
| Official run `46355226099` at SHA `f0dd0f6` | Windows PowerShell/Pester/Python and standalone Godot phase passed. Integration produced 22 passes and one failure, only the cancellation callback's final status assertion. Inspection found `_poll_until_finished()` first set the intended cancellation message, then unconditionally replaced it with the service's generic `Generation was stopped.` error text. | Prevented the generic error field from overwriting the explicit terminal status; also limited the Stop handler's interim status to still-active requests |
| Official run `46355656944` at SHA `b5317af` | Passed: Windows PowerShell parsing, Pester (6/6), Python regressions, official Godot 4.7.2 import/parser/regression checks, RIISHE page callbacks, main-scene load, and the real Godot client↔Python RPC integration using the explicitly test-only fake provider. Both workflow jobs succeeded. | End-to-end fake-provider contract now verified; this is not model loading, Qwen inference, interactive/visual verification, or evidence of workstation runtime readiness |
| Direct official Godot 4.7.2 archive download from this sandbox | Failed before completion: redirected TLS connection to GitHub release-assets ended with `SSL_ERROR_SYSCALL` | No local binary obtained |

The workflow downloads the official 4.7.2 Linux x86-64 standard archive and verifies SHA-256 `cadd3204e728a35d3f13adb7fd0d7902636b79f6b95c40c265eb73b6c35329e4` (matched to GitHub release asset metadata inspected during this audit). The diagnostic run established that the existing main scene did not parse cleanly under the official engine: `Environment` aliases shadowed a native class, selected-index values were untyped, and a navigation dictionary key was used outside its loop. Narrow fixes renamed those aliases in `main.gd`, `simulation_engine.gd`, `repository.gd`, and `env_store.gd`, used typed `ItemList.get_selected_items()` values, and restored the navigation update to the loop. A direct parser check then found and fixed a missing indentation under an `if` in `simulation_engine.gd`. The next official-engine run passed that script check but exposed further compile blockers: `Animation` aliases shadow a native class; repository `source` inference is dynamic; `components.gd` calls a two-required-argument theme factory with one argument. Those were corrected. The following run then surfaced untyped `Vector2` inference in `preview.gd` (`pos`, handle points and rotation vectors), causing dependent preload failures. Explicit vector types are now declared and the preview script is checked directly before its dependents. That run passed preview and Forge parsing and exposed a reserved `trait` loop identifier in `creature_spec.gd`; it is now renamed to `trait_name`. The next run passed the direct creature-spec check and all earlier scripts, then failed parsing the cancellation test because it called the async send handler without `await` and treated its void result as a pending task. The test now starts the handler deferred and invokes stop after its initial async yield. The next run passed the RPC client script check and found the M2 regression script also used preload names `Animation` and `Environment`, shadowing native classes; these aliases and references are renamed `AnimationData` and `EnvironmentData`; a repository-wide search also found and fixed the same `Environment` alias in `foundation2_checks.gd` and `life_core_checks.gd` before the next run. That check set passed the M2 script, Foundation2, Forge regressions and RIISHE client/parser checks, then found a native `Engine` name collision in `life_core_checks.gd`; its preload alias and references are renamed `SimulationEngine`. The next run passed all parser checks and began runtime tests, but Foundation's expected directory-error test was accompanied by repeated camera `look_at()` errors because preview construction happens before tree attachment. The camera already sits on +Z and faces -Z toward the origin by default, so the premature call is removed. The next run passed Foundation runtime regressions, but `forge_checks.gd` then exceeded its 90-second check timeout. Progress markers are around that test's setup, store and UI phases. A repeated run confirmed the timeout but exposed a gap in the runner: `subprocess.TimeoutExpired` discarded the captured partial child output, hiding those markers. The runner now emits timeout stdout/stderr. The rerun showed blueprint, store and interpreter phases complete, then the Forge test's new creature lacked a body because the previously selected `eye` kind persisted across “New”; selecting `body` explicitly restores the intended fixture. That empty-animation test failure caused a later unchecked index and the 90-second timeout. This is a regression-test setup defect, not evidence of a production model/runtime problem. The corrected run progressed through Forge and M2; Foundation2 then raised an unhandled invalid access when it assumed a persisted life-profile reload always contained `profile`, obscuring the actual returned error and causing another timeout. The test now checks for an error/payload before dereferencing. The resulting diagnostic showed Godot JSON parsing returns integer-valued `tick`, `seed`, and `rng_state` as float variants; strict `LifeCore.validate_simulation()` then rejects the otherwise successful save. `LifeStore.read_json()` now converts only finite integral numeric fields to integers before validation, covering profile/simulation schemas, simulation counters, memory and behaviour ticks, and cooldown counters; fractional or non-finite values remain untouched and are rejected. The latest run progressed past Foundation2 and failed one `creature_studio_checks.gd` assertion: the test prompt requested original sounds, and the parser correctly recorded `movement_or_ambient_sfx`, but the assertion incorrectly expected an explicit voice request. The regression now checks the ambient-SFX requirement corresponding to the prompt. Godot also emits non-fatal legacy `wireframe` remap warnings during renderer checks; the engine output does not establish these as blockers. The next run passed that assertion and reached `life_core_checks.gd`, where paired seeded replay steps and resulting state/memory equality assertions failed. The test now captures the first pair's actual engine errors and stops the repetitive loop. The rerun exposed the root cause: `LifeCore.validate_simulation()` incorrectly required `rng_state >= 0`, although the engine's deterministic generator state is a signed integer bit-state and can become negative after seeded exploration; validation then aborted both exploration goal progress and replay steps. Validation still requires integer state and positive seed but no longer imposes a sign constraint on RNG state, with an explicit negative-state contract assertion. Official Godot run `46354517018` passed import/editor checks, all GDScript parser and regression checks, RIISHE page callbacks and main-scene load, but its end-to-end integration step failed. The follow-up `46354709452` exposed the precise frontend-test assertions: the test attempted cancellation before the async request lifecycle had settled, attempted saved-thread selection while cancellation was still active, and left its directly invoked consent dialog open before showing the delete dialog. The integration test now waits for the active request ID and terminal cancellation state and closes both confirmation dialogs when simulating their callbacks directly. These are test-harness sequencing/window-lifecycle corrections; do not infer that the integration passes until the next official run confirms it. Windows/Python and standalone Godot phases passed in run `46354709452`; end-to-end RPC and the overall Godot job did not. Run `46354981030` still failed integration: its check found the deferred send callback had not run before the bounded request-ID wait began, producing 18 passes and five failures; both other phases passed. The harness now explicitly yields one process frame after scheduling the deferred send callback, then waits for the active request ID and terminal cancellation state. Official run `46355226099` confirmed the cancellation request ID and saved-thread/list/delete callbacks proceed, reaching 22 passing frontend assertions; one final stop-status assertion failed. Inspection found `_poll_until_finished()` selected the intended user-facing cancellation status, then a later generic-error branch overwrote it with the service detail `Generation was stopped.`. Removed that redundant overwrite (the failed-state branch still displays its error), and kept the Stop callback's interim “Cancellation requested” status conditional on generation still being active. Official run `46355656944` then passed both workflow jobs: Godot 4.7.2 imports/parser/regression checks, RIISHE page callbacks, main scene, and Godot-to-Python RPC integration all passed; Windows Pester reported 6/6 and Windows/Python regressions passed. The RPC check uses deterministic test-only fake generation only, not a real model or inference.

The local Godot callback test `app/tests/riishe_page_checks.gd` instantiates the page in-engine and exercises session thread switching, confirmation-gated consent, consent-off behavior and refusal to synthesize output while unavailable. `app/tests/riishe_rpc_client_checks.gd` is the intended live integration test: real Godot UI page/client, authenticated RPC, invalid token and malformed-field rejection, streamed fake-provider output, history reads, saved-thread switching, confirmed deletion and client reconnect. Neither GDScript file has run in this local environment. The service CLI Python test does exercise orderly shutdown, connection-file deletion, health/auth, stopped endpoint, and a new service/token on restart.

### M.4 Scope, artifacts and current publication state

No screenshot was captured because no graphical Godot session ran. Official headless Godot 4.7.2 verification passed imports, parsing, regression scripts, RIISHE UI callbacks, main-scene startup and the live Godot↔Python test-only RPC path. This establishes headless runtime/integration behavior only, not visual rendering, Windows Godot compatibility, export readiness or interactive keyboard/mouse behavior. No Qwen download, llama.cpp build, model load, neural inference, office-PC access or office-PC command occurred. `bean-ai` remains independent of Godot.

Targeted audit changes are confined to the report, the Python service's Windows console-shutdown handling and its lifecycle test, the Godot check runner plus two RIISHE GDScript test scripts, a test-only Godot↔Python RPC integration harness, and the existing RIISHE CI workflow. Previously untracked AI foundation files, audit/docs and `artifacts/` were not staged or edited.

Audit commits `81c49e4` through `b5317af` were pushed by normal fast-forward to `arena/7fd2f066-bean-lyf`; run `46355656944` passed the official Windows and Godot jobs at `b5317af34375b82c1873ca81b30f5862353578ab`. The final report update is being prepared as a separate metadata commit; after pushing, independently query GitHub and report the final remote SHA. Only explicit RIISHE audit/report/runtime/test/workflow files were staged in these commits; previously untracked AI foundation/audit/docs/artifacts remain preserved. No force-push or merge was used. The one remaining evidence boundary is real model loading/inference and interactive/visual desktop verification, intentionally not attempted.

## M5.1-F local production chat — implementation status (2026-11-29)

M5.1-F remains **partially implemented; genuine inference is blocked and the milestone is not complete**. RIISHE's production path is wired to the Python local inference service and pinned `llama.cpp` adapter; the local API contract streams generated tokens, enforces authenticated loopback access and consent, applies model/process resource constraints, and surfaces missing/invalid/unavailable model states. Model acquisition is explicit and resumable, but only publishes the locked artifact after exact size, SHA-256, repository revision and GGUF metadata validation. Windows runtime scripts acquire/build only the pinned upstream source outside the repository and reject a version/commit mismatch. No fallback model, cloud provider, or production mock generation is used.

The locked third-party model identity is unchanged: `Qwen/Qwen3.5-9B` revision `c202236235762e1c871ad0ccb60c8ee5ba337b9a`; `SoAIHQ/Qwen3.5-9B-GGUF` revision `5032137e231885dbd88e43b118c87b804b461a61`; `Qwen3.5-9B-Q4_K_M.gguf`; expected size about 5.78 GB; SHA-256 `ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93`; conversion provenance `7fe450e19305b828c199d602c23a8337aaa1f03b`. This is a third-party artifact, not trained by BEAN; retain its upstream license/provenance.

The runtime pin remains llama.cpp tag `b12854`, commit `9fcc40d3d4c42d8187e567243f840899985929e0`. A CPU-only Linux `llama-server` was reproducibly built from that exact source commit in temporary `/tmp/llama.cpp-m51f`; upstream `--version` reported `build 12854, commit 9fcc40d3d`, and the built executable SHA-256 was `c9648911ebad66b4c850730ae7b62386fa2ec69c3e6c12d147abb43aab8b8a81`. The adapter accepted the version and records/rechecks the executable hash before subsequent starts in its lifetime. This verifies source build identity and adapter version parsing only; it does not verify Windows/CUDA, model loading, token generation, or inference.

### Verification and limitations

- Combined focused suite after runtime verification changes: **43 passed, 1 skipped** (official Godot binary not configured). The checks include the pinned artifact/provenance, resumable downloader contract, adapter stream/version/binary hash, RPC status and consent, and UI contract; backend/process shutdown checks use mocks rather than a real llama-server lifecycle.
- Complete Python test discovery with `python -m unittest discover -s tests -p 'test_*.py' -v`: **95 passed, 1 skipped**. The skipped check requires official Godot; this does not substitute for Windows/Pester or model-backed inference.
- `python -m py_compile` on the edited Python modules/tests and `git diff --check` both passed after the latest edits. The separate adapter probe accepted the locally built pinned CPU/Linux executable and reported the recorded SHA-256 below.
- No model was downloaded; no full disk/RAM/network suitability check for the 5.78 GB model was performed. No genuine inference or real llama-server/model process lifecycle was exercised. In this sandbox, Windows/PowerShell/Pester, an installed Godot executable, Ruff, and CUDA were unavailable; the full Python test discovery ran, but not a Windows or Godot-engine suite. Do not treat cancellation tests based on mocks as proof of real OS-process cancellation.
- Therefore the milestone is **not complete**: genuine streaming tokens from the locked model on the pinned runtime remain unverified. Keep the model/runtime binaries out of Git and do not attempt large downloads on the business-reserved office PC.

## M5.1-F.1 Windows readiness and genuine inference gate (2026-11-29)

**Baseline:** `1db3a3b58dfd0e70b099159ab2f1c2311da67517` on `arena/7fd2f066-bean-lyf`. The lock remains unchanged: source and conversion pins are not modified.

### Exact pinned-source compatibility re-audit

The clean, full-history source checkout `/tmp/llama.cpp-m51f` is at `9fcc40d3d4c42d8187e567243f840899985929e0`, tree `240b2ec6828ead36be45c2b168aa486e41e97880`, tag `b12854`, with 12,854 commits in history. Source inspection confirms `qwen35` architecture registration/dispatch, Qwen3.5 dense model loader and hybrid GDN/full-attention graph, Qwen35-specific tokenizer pre-tokenization, embedded GGUF Jinja chat-template loading and Qwen3-Coder parser path used for Qwen3.5 formats. The pin includes relevant conversion/model-loader and GDN recurrent/ubatch fixes (including commits `3ba1ce0e2`, `d35dc4d9e`, `5d2d11be7`, `ccd360f06`, `9c11359ad`). Detailed file/line evidence is in `docs/M5_1_C_LLAMA_CPP_SOURCE_AUDIT.md`. **No source-level incompatibility was found, so no pin change is proposed.** This still cannot establish that this particular SoAIHQ converted GGUF loads or that its template behaves correctly; only a real artifact load/inference can do so.

### Runtime and actual process evidence

The retained external build is CPU-only Linux Release, built with `GGML_CUDA=OFF` and `LLAMA_BUILD_SERVER=ON`; it reports `build 12854, commit 9fcc40d3d`. Binary SHA-256 is `c9648911ebad66b4c850730ae7b62386fa2ec69c3e6c12d147abb43aab8b8a81`. `ldd -r` resolved all linked llama.cpp libraries from the external build tree and standard system libraries with no missing/undefined dependencies. `--list-devices` reports `(none)`. These are not Windows or CUDA build results.

A real backend-to-llama-server process check is now available as `BEAN_LLAMA_CPP_SERVER=/path/to/llama-server python -m unittest tests.test_m51_local_ai.LlamaServerAdapterTests.test_real_server_model_load_failure_is_reaped_and_restartable -v`. It ran twice against the actual executable with a deliberately synthetic, zero-tensor GGUF fixture; upstream rejected it for missing `qwen35.embedding_length` (exit 1), and the adapter reaped each child, released the model lock, cleared port/process state, then retried successfully as a controlled failure. `close()` left no child reference. This is **negative startup/cleanup/retry evidence only**. The fixture is not a compatible test model; it did not reach listening/health, `/props`, tokenization, generation, successful shutdown of a ready server, or real cancellation. The adapter's existing command tests assert `127.0.0.1` and port 0; no successful bind was observed in this run.

### Conservative defaults and resource gate

Changed `bean-ai infer`, `chat`, `serve`, and `LlamaCppServerConfig` defaults from 8192 to **4096 tokens**, preserving explicit caller override and fail-closed resource admission. Extended `Run-Riishe.ps1` to offer explicit CPU or CUDA selection (CUDA remains its default for compatibility); CPU requires `-GpuLayers 0`, CUDA requires a positive layer count and verified device, with no automatic fallback. Added Pester coverage for CPU argument forwarding and pinned runtime source/hash checks; those Pester tests are not executable in this Linux environment.

Measured here: Linux x86-64, 2 logical CPUs, total RAM 4,131,278,848 bytes (about 3.85 GiB), currently available RAM 3,797,360,640 bytes (about 3.54 GiB), zero swap, free disk 19,831,525,376 bytes (about 18.47 GiB), no CUDA device/toolkit, no Windows PowerShell, and no installed Godot. The locked GGUF is about 5.78 GB (decimal) before runtime/context overhead. Although disk space is sufficient for the file, current available RAM is smaller than the artifact itself and there is no swap/GPU; **no model download was attempted**. Do not use this environment for the large model inference gate.

### Tests and remaining gates

- Full Python discovery, with the pinned Linux executable enabled for the negative child-process test: `BEAN_LLAMA_CPP_SERVER=/tmp/llama.cpp-m51f/build/bin/llama-server python -m unittest discover -s tests -p 'test_*.py' -v` — **97 passed, 1 skipped** (Godot integration requires the official Godot binary). Existing fake-provider tests remain test-only and are not inference evidence.
- `python -m py_compile` for edited Python files, `git diff --check`, and a Linux-side static validation of the added Pester runtime-pin patterns all passed. PowerShell/Pester itself was unavailable.
- Windows CPU/CUDA builds, DLL/runtime validation on Windows, local PowerShell/Pester, Godot, Ruff, CUDA execution, model acquisition/checksum, successful Qwen loading, two-turn contextual inference, real RIISHE streaming, and healthy child-process shutdown/cancellation were unavailable or blocked here. Downloader integrity and resume behavior were exercised only by the existing mocked Python tests; no remote download occurred. Windows CI runs `46360491579` (SHA `d4b4260`) and `46360715365` (SHA `130078b`) reported the added CPU-mode Pester case as failed; the hosted annotations exposed only its test name and the log artifact could not be downloaded in this sandbox. The follow-up run `46361147684` at implementation SHA `2a30cb19f86c92e2f34b64f0c7fe581346a7ee88` passed: PowerShell parsing succeeded; Pester 5.6.1 reported **8/8 passed**; Windows/Python regressions succeeded; and official Godot 4.7.2 import/parser/regression, RIISHE callbacks/main scene, and Godot↔Python RPC integration succeeded. That Godot RPC test uses the explicitly test-only fake provider and is not inference evidence. The workflow did not build a Windows runtime or download/load Qwen; it records that its hosted runner has no queryable NVIDIA GPU and intentionally skips model/runtime acquisition. This confirms the PowerShell CPU launch contract against stubs, not Windows llama-server CPU execution.
- The next genuine-inference gate is for a **compatible personal Windows development machine**, never the reserved office PC: run `Preflight.ps1` (for example `-MinimumFreeDiskBytes 8589934592`, plus `-RequireCuda` only if NVIDIA CUDA is intended); install Python 3.11+, Git, CMake and VS 2022 C++ tools; run the documented `Build-Runtime.ps1 -Mode CPU` or `-Mode CUDA`; verify the output with `Verify-Runtime.ps1`; explicitly invoke `Resolve-Model.ps1` then `Install-Model.ps1` at the locked revision with measured RAM/VRAM requirements and license acceptance; run `Validate-Model.ps1`; then use the documented local `bean-ai serve --context-size 4096` / RIISHE chat flow for a new prompt and contextual follow-up, cancel if needed, and preserve verification logs. A CUDA build alone is not GPU execution evidence. Review the complete operator command sequence in `docs/M5_1_RIISHE_LLAMA_CPP.md`.

The M5.1-F milestone remains **incomplete** until the exact locked Qwen GGUF SHA is verified, the artifact loads on the pinned runtime, and genuine generated tokens (including a contextual follow-up) stream through the real RIISHE service. The final branch tip is reported with the publication results; this report's baseline above is fixed.

## M5.1-F.2 — pinned Windows packaging and acceptance harness

**F.2 baseline:** `f129a49c40e5156bc9d0f62d49b2698325e086e5` on `arena/7fd2f066-bean-lyf`.
**F.2 implementation snapshot:** `6f3595185e8014c5191d7e2f3c9ca800342c54cd` (scoped implementation commit; subsequent report-only metadata update is published separately).
**Model/runtime locks unchanged:** llama.cpp `9fcc40d3d4c42d8187e567243f840899985929e0`, tree `240b2ec6828ead36be45c2b168aa486e41e97880`, build `b12854`; GGUF repository revision `5032137e231885dbd88e43b118c87b804b461a61`, file `Qwen3.5-9B-Q4_K_M.gguf`, SHA-256 `ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93`. No pin or quantization was changed.

F.2 adds a Windows CPU-default pinned build recipe with an explicit CPU/CUDA mode, stable non-host-specialized CPU setting, bounded build jobs, source/tree/build-count evidence, and recorded CMake configuration. `Package-Runtime.ps1` builds a new external directory with `llama-server.exe` and adjacent DLLs, checks the packaged executable's pinned version/dependency load (and selected CUDA device enumeration for CUDA), and records hashes/byte lengths for every file. `Test-RuntimePackage.ps1` re-hashes all files, rejects missing/unrecorded payload, and deliberately marks model load/inference false. These scripts are authored and parsed/tested in CI; **no Windows llama.cpp runtime was actually built or packaged in this task**.

`Accept-Riishe.ps1` is the single-command post-install acceptance runner. It records explicit hardware-preflight, exact locked model/SHA/GGUF validation, package/dependency/pin validation, conservative measured resource admission, and genuine RIISHE two-turn/contextual follow-up, consent, timeout, cancellation, and server cleanup stages in structured JSON. It never resolves, installs, or downloads a model/runtime. CPU preflight requires measured available RAM of at least `max(manifest minimum, 1.5 × model bytes + 2 GiB)`; CUDA requires explicit measured model RAM/VRAM thresholds and an additional 1 GiB headroom on each. These planning margins are conservative gates, **not fit or quality guarantees**. The E2E harness now supports explicit CPU (`gpu_layers=0`) and CUDA (positive offload required and recorded); `Validate-Model.ps1` now applies mode-correct VRAM requirements (zero in CPU mode, positive in CUDA mode).

**F.2 tests/evidence:**

- Local `python -m unittest discover -s tests -p 'test_*.py' -q`: **99 passed, 2 skipped**. Skips: real pinned-server negative integration executable was not configured for this rerun; official Godot executable not configured locally. Both Python/AST compile checks and `git diff --check` passed.
- GitHub Windows workflow run `46362675088` for implementation SHA `6f3595185e8014c5191d7e2f3c9ca800342c54cd` succeeded. Windows PowerShell parser accepted all RIISHE scripts; Pester 5.6.1 reported **10/10 passed**; Windows/Python regression jobs passed. Official Godot 4.7.2 project parser/import/RIISHE callback and RPC integration jobs passed. The RPC provider is intentionally a fake test double. CI explicitly did **not** build llama.cpp, download model weights, or run inference; its hosted runner has no queryable NVIDIA GPU.
- No full model SHA was calculated because the locked Qwen file is absent. No model download, model load, real token generation, contextual Qwen response, actual CUDA offload, or real model child cancellation was performed. The earlier measured sandbox inventory remains Linux x86-64, 2 logical CPUs, total RAM 4,131,278,848 bytes (~3.85 GiB), available RAM about 3.54 GiB, free disk about 18.47 GiB, zero swap, no CUDA. The CPU heuristic for a 5.78 GB artifact would require over 10 GiB available RAM; this sandbox does not meet it. This is the blocker, not a failed model attempt.
- Hardware and acceptance activity here did not access, use, or request experiments on the office PC. The operator guide directs any future acceptance run to a suitable personal development machine, with model download remaining a separately reviewed and explicitly confirmed action.

**Capability distinctions:** successful source build/version/package dependency checks are not model compatibility or inference; CUDA compilation/device enumeration is not CUDA execution; mock-based unit/Godot RPC tests are not model tokens; only the acceptance E2E stage can record the exact locked artifact loading and generating actual RIISHE text with contextual follow-up. Consequently M5.1-F remains **incomplete** pending that real, authorized personal-machine acceptance.

## M5.1-F.3 — first genuine RIISHE inference attempt (environment blocked)

**Starting state:** branch `arena/7fd2f066-bean-lyf`; local HEAD and `git ls-remote` both matched baseline `e9330289d1e4b810545e078b7482d7f0e374dedd`. The tracked working tree was clean. Existing user untracked files (`BEAN_INTELLIGENCE_STABILIZATION_AUDIT.md`, `app/scripts/ai/*.gd`, `app/tests/local_ai_foundation_checks.gd`, `artifacts/`, and `docs/M5_NATIVE_LOCAL_AI_FOUNDATION.md`) were preserved. No implementation files were changed during F.3 because the acceptance preflight could not pass. The final code snapshot for this blocked assessment is the same `e9330289d1e4b810545e078b7482d7f0e374dedd`; only this report entry is being added.

**Execution environment measured in Arena:** Debian GNU/Linux 12 (bookworm), kernel `6.1.158+`, x86-64, virtualized under KVM; Intel Xeon Processor @ 2.60 GHz, 2 logical CPUs (1 core/2 threads reported); total RAM `4,131,278,848` bytes, latest `bean-ai hardware` available RAM `3,770,642,432` bytes (~3.51 GiB), no swap; free disk `19,830,833,152` bytes (~18.47 GiB). Python 3.11.2 and Git are present; GCC is present. Windows, PowerShell, MSVC `cl`, CMake, `nvcc`, `nvidia-smi`, NVIDIA device nodes, CUDA libraries/toolkit, and an installed Godot binary are absent. No compatible Windows runtime environment or existing GPU machine was accessible in this task. No hardware specification from a previous report was treated as available hardware.

Disk space is above the installer's approximate requirement (locked artifact about 5.78 decimal GB plus its 1 GiB margin). RAM is the blocking preflight: the existing conservative CPU acceptance estimate is `ceil(actual model bytes × 1.5) + 2 GiB` (about 10.8 GB using the locked 5.78 GB display size), versus 3.77 GB available here. No CUDA GPU/VRAM exists. Therefore the resource gate failed before any acquisition, as required. Session egress is restricted to GitHub, npm and PyPI hosts; the locked weights and immutable model metadata are on Hugging Face, which is not an available outbound host here. No download was attempted, and the real resumable transfer path was not exercised against its origin.

**Model lock audit:** there is no installed `*.bean-model.json` manifest or Qwen artifact in the checkout, home model roots, or `/tmp`. The repository's canonical immutable lock is `bean_ai/model_lock.py`, cross-checked against the Windows resolver/installer/validator and operator guide. It remains: original model `Qwen/Qwen3.5-9B`, revision `c202236235762e1c871ad0ccb60c8ee5ba337b9a`; conversion repository `SoAIHQ/Qwen3.5-9B-GGUF`, revision `5032137e231885dbd88e43b118c87b804b461a61`; file `Qwen3.5-9B-Q4_K_M.gguf`; expected SHA-256 `ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93`; original Qwen license Apache-2.0 and conversion license/provenance as recorded by the existing lock workflow. The artifact bytes were unavailable, so file size and checksum were **not** measured or verified here; there is no installed manifest. No model identity, revision, quantization, or license setting was changed.

**Runtime/model/inference evidence:** the pinned runtime identity remains llama.cpp commit `9fcc40d3d4c42d8187e567243f840899985929e0`, source tree `240b2ec6828ead36be45c2b168aa486e41e97880`, build `b12854`. Those are repository pins, not evidence of a Windows binary built in F.3. No Windows CPU/CUDA build, package, executable SHA check, DLL load test, llama-server launch, loopback health/readiness, or model load was possible. No model logs or ready-state metadata exist. Tests A–F were not executed against Qwen: no real prompts/responses, tokenizer/template runtime behavior, contextual follow-up, frontend RPC token chunks, independent real-model conversation, active generation cancellation, or post-cancel/restart inference recovery. No performance or resource measurements during model load/generation exist; token counts/rates and runtime RAM/VRAM remain **not measured**, not zero. No sanitized inference artifact is available. The previous CI Godot↔Python integration uses a fake test provider and remains separate from these unavailable real-inference checks.

**Tests, separated by result:**

- **Passed locally:** `python -m unittest discover -s tests -p 'test_*.py' -q` — 99 passed, 0 failed; Python sources compiled/parsed and `git diff --check` was clean. The suite includes mocked downloader recovery and fake-provider RPC tests; it does not establish real model execution.
- **Skipped locally:** 2 tests — pinned llama-server integration executable not configured; official Godot executable not configured.
- **Passed in existing CI for unchanged implementation SHA `6f3595185e8014c5191d7e2f3c9ca800342c54cd`:** Windows workflow `46362675088`, PowerShell parsing and Pester 5.6.1 **10/10**, Windows/Python regressions, and Godot 4.7.2 parser/import/page/RPC checks. Its Godot RPC uses a fake generation provider; CI did not build llama.cpp, obtain the model, or run neural inference. No Pester/PowerShell execution occurred in the Linux Arena container itself.
- **Failed:** no real model/runtime test was attempted; therefore there is no model-load failure diagnosis to report. The acceptance gate is **blocked/unavailable**, not passed or failed.

**F.3 outcome:** exact model acquired — **No**; checksum matched — **Not checked against bytes**; pinned Windows runtime loaded it — **No**; genuine Qwen generation — **No**; real streamed tokens into RIISHE frontend — **No**; contextual follow-up — **No**; cancellation/recovery — **Not tested**; actual model performance — **Not measured**. The precise blocker is this sandbox's insufficient available RAM, lack of Windows/MSVC/CMake and CUDA/GPU, absence of a model artifact, and unavailable Hugging Face egress. No office PC was accessed, used, or asked to run experiments. One additional acceptance gap is known: the F.2 PowerShell E2E helper invokes `bean-ai chat` through `RiiSheConversationService`, not the authenticated RPC/Godot frontend. It must not be represented as evidence for Test C (or the complete F.3 suite); real frontend streaming, conversation isolation, and post-cancel/restart recovery still need explicit real-model verification. M5.1-F.3 is **not complete**; the earlier CI results are not inference evidence.

## M5.1-F.3 continuation — explicit Integration and Real inference modes

**Branch and preservation:** continuation started on `arena/7fd2f066-bean-lyf`, baseline/local/remote SHA `8454c0a8bd95395e1a13c97907ef685e631bcd28`. The pre-existing untracked audit, foundation scripts/tests, artifacts, and foundation document remain untouched. No user/office computer was accessed. No model/runtime was downloaded and no production chat implementation, provider registration, model lock, specialist assignment, auth policy, or UI design was changed.

**Source trace (actual production route):** Godot `riishe_chat_client.gd` calls authenticated loopback JSON RPC; `riishe.chat.start` creates a job in `bean_ai/system.py`; the job calls `LocalAIPlatform.stream_chat`, then `RiiSheConversationService.stream_turn`, then `LocalAIPlatform.stream`, `InferenceRuntime.stream_specialist`/`stream`, and the manifest-selected backend (`LlamaCppServerBackend` for the locked manifest). Poll, cancellation, close, consent-gated history and orderly platform shutdown remain on these same paths. The old Godot harness replaced `conversations.stream_callback`, which skipped the router/runtime/backend. It now patches only the backend constructor at test setup so the explicitly named test-only fake enters through the regular `InferenceRuntime` backend registry; composition root, route resolution, request validation, conversation service, authenticated RPC, polling/events, and production Godot frontend are exercised. No such patch, fake, canned response, or alternate provider exists in production code.

**Two modes, kept separate:**

1. **Integration mode (fake backend; not inference evidence):** `tests/test_riishe_godot_rpc.py` with `app/tests/riishe_rpc_client_checks.gd`. The fake is injected only into the `llama.cpp-server` backend constructor inside the test. The harness checks bearer-auth rejection and malformed HTTP/request fields, real frontend streaming of multiple events, explicit consent, contextual follow-up (including the runtime request's actual message history), independent conversation isolation, consent-denied history, deletion, cancellation without persistence, malformed empty backend completion with an honest failure and no invented assistant text, client disconnect/reconnect, and orderly service shutdown. Fake output is labeled test-only. This is not a model-output pass.
2. **Real inference mode (no fake provider):** `tests/test_riishe_godot_real_inference.py` and `app/tests/riishe_real_inference_checks.gd`. The Python harness requires pre-existing `RIISHE_REAL_GODOT_BIN`, `RIISHE_REAL_MODEL_ROOT`, and `RIISHE_REAL_LLAMA_SERVER`; it never downloads anything. It fails closed unless one manifest exactly matches the locked Qwen revision/provenance, the exact GGUF filename and measured byte size, and the full expected SHA-256. It uses the production `LlamaCppServerBackend` class with explicit CPU mode and the pinned context. Resource admission is checked before any server/model load. Real Godot calls use the production authenticated RPC client. The Godot script requires actual generated text from a unique prompt, a completed contextual follow-up, an isolated second thread, and a live token before cancellation, then requires a fresh genuine request after cancellation cleanup. The Python acceptance additionally verifies the pinned llama.cpp build/commit and executable SHA, server health/readiness and loaded model identity, then shuts down and recreates the service/runtime and requires a second genuine Godot generation and recovery. A configured fake/substitute backend is explicitly rejected by exact runtime type. Runtime/model identity and each run's output/count are printed as acceptance evidence.

**Run commands on an already provisioned, preflight-passing personal machine:**

```powershell
$env:RIISHE_GODOT_BIN = 'C:\path\to\Godot_v4.7.2-stable_win64_console.exe'
python -m unittest tests.test_riishe_godot_rpc -v

$env:RIISHE_REAL_GODOT_BIN = $env:RIISHE_GODOT_BIN
$env:RIISHE_REAL_MODEL_ROOT = 'C:\path\to\installed-model-root'
$env:RIISHE_REAL_LLAMA_SERVER = 'C:\path\to\pinned-runtime\llama-server.exe'
python -m unittest tests.test_riishe_godot_real_inference -v
```

The real acceptance is deliberately CPU-only (`gpu_layers=0`) and enforces the already documented conservative RAM floor. This is a test harness, not an installer or runtime packager; its environment variables must point to an independently verified, already installed exact lock. `app/run_checks.py` now parser-checks the new real-inference Godot script, and the official Godot CI job's Integration step is explicitly named as a fake-runtime Integration check.

**Verification in this Arena continuation:**

- `python -m unittest discover -s tests -p 'test_*.py' -q`: **100 passed, 3 skipped, 0 failed**. The added Integration test skipped because no official Godot executable is installed/configured here. The separate Real inference test skipped because its three acceptance variables were not configured. The remaining skip is the existing pinned llama-server integration test. The suite does not establish a Godot run or Qwen inference.
- Python `py_compile` on the modified runner and both Python harnesses passed; `git diff --check` passed.
- Godot parser/engine checks and authenticated Godot↔RPC Integration were **not run locally** (no Godot binary). Official workflow run `46364665447` for this commit `c6842e61312c07ba8b54acff5efaf5f227b58b0c` succeeded: the Godot 4.7.2 parser/import/page/main-scene step and explicitly fake-runtime Integration step both passed; the Windows PowerShell/Pester/Python regression job also passed. This is valid Integration-mode evidence only, not Qwen inference evidence. CI did not configure the separate real-mode environment or build/download/run the pinned model/runtime.
- **Real inference: unavailable/not attempted.** No model SHA was computed in this environment for this continuation, no pinned runtime was launched, and no model load, readiness, generated Qwen tokens, contextual Qwen answer, Godot real streaming, cancellation, restart, or recovery was observed. Previously measured available RAM (~3.77 GB) remains below the existing >10 GB conservative CPU requirement; no CUDA/GPU is present, no exact model artifact is staged, and this environment is prohibited from downloading the ~5.78 GB weights. Thus the acceptance harness's resource preflight cannot pass here. This is unavailable, not a model/runtime test failure.

**Result:** the authenticated frontend-to-runtime integration gap is now addressed in source and a separate exact-lock real acceptance harness is available. The fake integration evidence remains explicitly separate from genuine model output. No run has yet proven actual locked Qwen tokens through Godot. M5.1-F/F.3 therefore remains **incomplete** pending a passing Real inference acceptance on a suitably provisioned machine.

## M5.1-F.3 final acceptance attempt — no compatible execution host

**Inspection and exact starting state (2026-11-29 UTC):** branch `arena/7fd2f066-bean-lyf`; local HEAD `4ba1fdc15b4cc664dd51b09d6036f600277b5d91`; `git ls-remote` for the same branch returned the identical SHA. The tracked tree was clean. The existing unrelated untracked audit, foundation scripts/tests, artifacts, and foundation document were left untouched. The latest F.3 Integration/Real inference sections and both test harnesses were reviewed. Production route remains Godot `riishe_chat_client.gd` → authenticated loopback RPC `riishe.chat.start` → `LocalAIPlatform._run_chat_job` / `stream_chat` → `RiiSheConversationService.stream_turn` → `LocalAIPlatform.stream` → `InferenceRuntime.stream_specialist`/`stream` → exact manifest-selected `LlamaCppServerBackend`. Integration injects a test backend only at test composition; Real inference requires the production backend class and exact lock. No acceptance or inference process was started.

**Fresh execution-host inventory:** this Arena sandbox is Debian 12/Linux x86-64, 2 logical CPUs, total RAM `4,131,278,848` bytes, currently available RAM `3,797,803,008` bytes, swap `0`, and free disk `19,830,489,088` bytes. No NVIDIA device nodes, `nvidia-smi`, CUDA Toolkit/`nvcc`, PowerShell, MSVC, CMake, Godot, or llama-server executable are present. No RIISHE real-acceptance environment variables are configured. The only `*.bean-model.json` discovered in the checked workspace/cache/runtime/temp locations is an unrelated training-test manifest; the exact locked Qwen GGUF, its manifest, the pinned Windows runtime, and Godot executable are absent. The documented conservative CPU floor for a 5.78-GB file is approximately `10.82` decimal GB (computed from the displayed size as `ceil(5.78e9 × 1.5) + 2 GiB`), well above this sandbox's measured available RAM. Disk is not the blocker; RAM, OS/toolchain, model and runtime are.

A Windows-hosted GitHub Actions job did run for the preceding implementation commit and passed its Windows/Python regressions plus Godot/Fake Integration. Its workflow reports no queryable NVIDIA GPU; it did not install/load Qwen or run Real inference. Querying the repository's self-hosted-runner inventory returned HTTP 403, and retrieving the hosted-runner evidence archive failed with `EOF` at the external artifact-storage redirect. Thus no compatible personal Windows host or currently measurable/usable authorized runner was established. Hosted-runner free RAM, VRAM, driver/CUDA versions and toolchain suitability are **unknown**, not inferred. No office PC was accessed, used, or asked to run tests.

**Decision:** stop before model acquisition. No `Resolve-Model.ps1`, `Install-Model.ps1`, model download, runtime build, model SHA computation, server start, model load, or prompt was attempted in this continuation. The exact lock remains unchanged: `SoAIHQ/Qwen3.5-9B-GGUF` revision `5032137e231885dbd88e43b118c87b804b461a61`, `Qwen3.5-9B-Q4_K_M.gguf`, SHA-256 `ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93`; llama.cpp remains `9fcc40d3d4c42d8187e567243f840899985929e0` / build `b12854`. Real inference is **blocked/unavailable**, not failed. M5.1-F remains **incomplete**.

### Windows first-run handoff (personal development machine only)

Do not use the office PC. On a compatible x64 personal Windows machine, use the existing scripts and a CPU-only path first. Prerequisites: enough *measured available RAM* to satisfy `max(operator minimum RAM, ceil(exact model bytes × 1.5) + 2 GiB)`; model-volume free space for the exact GGUF plus the installer's 1-GiB margin and the acceptance preflight's 8-GiB free-space gate; Python 3.11+, Git, CMake, Visual Studio 2022 C++ build tools/Windows SDK in an x64 Developer PowerShell; and official Godot 4.7.2 console binary. CUDA is optional; this handoff uses CPU (`minimum_vram_bytes=0`, `gpu_layers=0`) and makes no GPU claim. Keep all model/build/package files outside the checkout.

1. From the repository root, activate an isolated Python 3.11 environment and inventory the actual target host. `Resolve-Model.ps1` reads immutable repository metadata only; it does **not** download weights. Before the installer is invoked, compare the snapshot to the exact LFS size and stop if either disk or RAM fails:

```powershell
$Repo = (Get-Location).Path
$ModelRoot = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\models'
$ModelDir = Join-Path $ModelRoot 'riishe-qwen35-9b-q4km'
$PackageDir = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\runtime-packages\llama-cpp-b12854-cpu'
$venv = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\python'
py -3.11 -m venv $venv
& (Join-Path $venv 'Scripts\Activate.ps1')
python -m pip install .
.\tools\windows\riishe\Preflight.ps1 -ModelRoot $ModelRoot -MinimumFreeDiskBytes 8589934592
.\tools\windows\riishe\Resolve-Model.ps1
$lockPath = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification\model-lock-5032137e231885dbd88e43b118c87b804b461a61.json'
$lock = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
$hwPath = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification') -Filter 'hardware-preflight-*.json' |
  Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
$hw = Get-Content -LiteralPath $hwPath.FullName -Raw | ConvertFrom-Json
$requiredRam = [long][Math]::Ceiling([double]$lock.expected_bytes * 1.5) + 2GB
if ([long]$hw.available_ram_bytes -lt $requiredRam) {
  throw "STOP: CPU model preflight failed; need $requiredRam available RAM bytes, measured $($hw.available_ram_bytes). No weights have been installed."
}
$minimumPreInstallDisk = [long]$lock.expected_bytes + 1GB + 8GB
if ([long]$hw.model_volume_free_bytes -lt $minimumPreInstallDisk) {
  throw "STOP: need model size + 1-GiB install margin + 8-GiB post-install acceptance reserve ($minimumPreInstallDisk bytes); no weights have been installed."
}
"PASS: pre-download RAM/disk gate; required RAM=$requiredRam; measured available RAM=$($hw.available_ram_bytes); disk free=$($hw.model_volume_free_bytes)"
```

Review the resolver's recorded model-card/license/provenance before consenting to this third-party conversion. If that gate passes, use an x64 Visual Studio Developer PowerShell for the pinned CPU build/package, then explicitly install only the fixed revision. Do not use these steps on a host that failed the gate:

```powershell
.\tools\windows\riishe\Build-Runtime.ps1 -Mode CPU -BuildJobs 4
$sourceExe = Join-Path $env:LOCALAPPDATA 'BEAN-LYF\runtime-source\llama.cpp-b12854\build\bin\Release\llama-server.exe'
.\tools\windows\riishe\Package-Runtime.ps1 -Executable $sourceExe -Destination $PackageDir -Mode CPU
.\tools\windows\riishe\Test-RuntimePackage.ps1 -PackageDirectory $PackageDir -Mode CPU
$revision = '5032137e231885dbd88e43b118c87b804b461a61'
.\tools\windows\riishe\Install-Model.ps1 -RepositoryRevision $revision `
  -MinimumRamBytes $requiredRam -MinimumVramBytes 0 -ModelRoot $ModelRoot `
  -InitialContextSize 4096 -AcceptThirdPartyLicense
.\tools\windows\riishe\Validate-Model.ps1 -ModelDirectory $ModelDir -DeviceMode CPU -ContextSize 4096
```

2. First run the existing staged **CLI** real acceptance (it records hardware/resource data, actual CLI answers, token/performance metrics, runtime logs, timeout/cancellation and shutdown). Manually disconnect external networking only after setup is complete. This CLI check is not Godot/RPC evidence:

```powershell
.\tools\windows\riishe\Accept-Riishe.ps1 `
  -PackageDirectory $PackageDir -ModelDirectory $ModelDir `
  -DeviceMode CPU -GpuLayers 0 -ContextSize 4096 -ConfirmNetworkDisconnected
```

Expected CLI evidence is a saved `riishe-acceptance-*.json` with `status: passed`, capability `genuine-local-inference-acceptance-passed-for-this-run`, every stage `passed`, plus a linked `riishe-e2e-*.json` containing the locked model/runtime identity and measured per-turn resource/performance fields. Review actual text, hashes, stage statuses, and cleanup; a build/package pass alone is not inference.

3. Separately execute the **Real inference Godot/RPC** test with the same installed artifact and package; do not run the fake Integration test as evidence for this stage:

```powershell
$env:RIISHE_REAL_GODOT_BIN = 'C:\Tools\Godot_v4.7.2-stable_win64_console.exe'
$env:RIISHE_REAL_MODEL_ROOT = $ModelRoot
$env:RIISHE_REAL_LLAMA_SERVER = Join-Path $PackageDir 'llama-server.exe'
python -m unittest tests.test_riishe_godot_real_inference -v 2>&1 |
  Tee-Object -FilePath (Join-Path $env:LOCALAPPDATA 'BEAN-LYF\verification\riishe-godot-real-inference.txt')
```

A pass must show `OK` (one acceptance test), locked model/runtime identity, `REAL_ACCEPTANCE_FIRST_RUN=passed`, and `REAL_ACCEPTANCE_RESTART_RECOVERY=passed`; the Godot script internally requires a unique genuine response, streamed token text, contextual follow-up, independent conversation, live cancellation, and a successful post-cancel request. The Python runner then closes/recreates the platform and demands another generation. Any skip (especially the resource-preflight skip), fake backend, zero generated characters, missing loaded status, SHA/build mismatch, or failed assertion is **not** a pass. The current Python wrapper captures Godot child output and does not retain the raw Godot transcript or per-turn memory metrics; preserve the CLI acceptance's measured-resource artifacts separately, and do not claim Godot-path resource measurements that were not recorded.

**Common diagnostics:** `Preflight.ps1` reports measured CPU/RAM/disk/GPU/driver/CUDA and stops on insufficient disk or incomplete CUDA prerequisites. The explicit pre-download gate above stops before `Install-Model.ps1` on insufficient available RAM. `Resolve-Model.ps1` must resolve the exact immutable model/base/converter revisions and licenses; it states no weights are downloaded. `Install-Model.ps1` refuses a different revision, pre-existing target directory, mismatched LFS size/SHA, or invalid GGUF identity; an incomplete/corrupt transfer is not an installed model. `Build-Runtime.ps1` requires Git/CMake/MSVC and the exact source/tree/build count; `Test-RuntimePackage.ps1`/`Verify-Runtime.ps1` report dependency, executable SHA, build identity, and CUDA enumeration mismatches. `Accept-Riishe.ps1` writes a `blocked-or-failed` structured record with the failing stage/error. The Godot Real inference unittest reports model-lock/resource/runtime assertions; inspect the captured unittest transcript and the acceptance logs. Never weaken a lock, lower a resource threshold, or substitute an artifact to turn a failure into a pass.

No production or test code was modified during this final acceptance attempt. Only this report entry records the current measured blocker and first-run handoff. No inference or model acquisition was attempted; M5.1-F stays **incomplete** until a compatible authorized personal host passes the exact authenticated Godot-to-RIISHE Real inference test.

## M5.1-G — typed provider gateway and optional OVHcloud route (2026-11-29)

M5.1-G adds the provider-independent typed contract in `bean_ai/providers.py`, keeps local runtime routing as the default, and adds an explicitly selected OVHcloud Qwen3.5-9B streaming provider. Provider selection is strict (`BEAN_RIISHE_PROVIDER=local|ovhcloud`); a credential alone cannot activate cloud routing. The optional server-side `OVH_AI_ENDPOINTS_ACCESS_TOKEN` is not exposed to Godot or RPC responses. Provider config bounds remote output tokens and timeout; endpoint/model are fixed. The provider makes no startup/readiness calls, performs no automatic fallback or retry, maps HTTP SSE into the existing RIISHE event flow, accumulates provider usage only when valid counts are returned, and attempts socket cancellation/abort on cancel/shutdown.

The separate Godot remote-session confirmation discloses that prompts and up to 32 recent user/assistant messages of the active thread (max 64 KiB context) are sent to OVHcloud, and explicitly does not promise zero retention or no cost. Remote consent is independent of local saved-history consent. Python rejects remote calls without explicit per-request consent and never queries local SQLite for remote context. No unrelated conversations, files, database, credentials, tool permissions, or tools are included. Error messages distinguish authentication, rate-limit/quota, timeout, and network/provider failures without returning response bodies.

The official OVHcloud Qwen3.5-9B catalogue and Responses API guide were fetched read-only on 2026-11-29. The catalogue confirms the hosted `Qwen3.5-9B` identifier, OpenAI-compatible `/v1/chat/completions` example and streaming capability; the guide documents Responses API behavior and says `store: false` for unsupported statefulness there. This implementation uses chat completions and makes no zero-retention inference from `store: false`. Published prices are not embedded or guaranteed; current prices and account terms require operator review. **No live endpoint/health/auth request or billable generation request was made.**

`tests/test_inference_providers.py` uses only a local fake HTTP server. These are **SIMULATED provider tests**, not hosted API or exact local inference acceptance. See `docs/M5_1_G_PROVIDER_PRIVACY.md` for configuration, scope, test command, references, and acceptance table. M5.1-F remains **incomplete** until a separate genuine exact-lock GGUF / pinned llama.cpp / Godot-to-RIISHE Real inference acceptance passes on a suitable authorized personal machine. No office PC was accessed, used, or asked to run tests.

### M5.1-G finalization and publication

The reviewed M5.1-G implementation was committed on `arena/7fd2f066-bean-lyf` as `8c985cc9291fa9a1e00871c60ebfa717ee41c8f3` (`feat(riishe): add optional consent-gated OVHcloud provider`). The push was a normal fast-forward from baseline `38953cd09b8178f076fc8def7bf710b97d343427`; no force-push, branch change, or main merge occurred. CI found a Godot static-type parse error in the remote context byte count. The one-line, proven correction was committed as `20df1cc8dc7638c4376be2966e027c4ac815116f` (`fix(riishe): type remote context byte count for Godot`) and pushed normally. The implementation commit plus this parser correction are both part of the published M5.1-G result.

**CI evidence:** [RIISHE Windows Verification run 46368722918](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46368722918) completed successfully against head `20df1cc8dc7638c4376be2966e027c4ac815116f`. Both configured jobs passed: Windows PowerShell/Pester/Python regressions, and official Godot 4.7.2 imports/parser/regressions/page callbacks/main scene plus authenticated-RPC fake-runtime Integration. This run—not prior baseline run `46365453687`—covers the implementation and parser fix. CI Integration uses a fake runtime and is not genuine model inference.

**Local verification:** the full Python suite ran with `111` tests discovered/run, `3` skipped, and `0` failures; the provider-specific local fake HTTP server suite passed all `11` tests. `py_compile`, the configured Ruff rules over changed Python files, and `git diff --check` passed. The three local skips are the pinned llama-server process check, Godot RPC integration requiring an engine executable, and exact-lock Godot Real inference. Godot 4.7.2 CI later parsed the changed UI successfully after the correction.

Only the 11 intended M5.1-G files were staged for the implementation commit. Pre-existing unrelated untracked files and artifacts were not staged, modified, or deleted. Immediately before the separate report-only publication, local HEAD and `git ls-remote` both matched `20df1cc8dc7638c4376be2966e027c4ac815116f`. The report-only update was then committed and pushed as a normal fast-forward; final branch-tip verification is recorded in the closeout response.

**Separate acceptance status:** M5.1-G hybrid gateway implementation is published and CI-covered. Genuine OVHcloud API acceptance was not tested, no live or billable API request was made, and no credential was requested or exposed. Exact-lock local Qwen inference and genuine Godot-to-local-Qwen inference remain pending; M5.1-F remains **incomplete**. No office PC was accessed, used, or asked to run tests.

## M5.2 creature platform boundary update (2026-12-01)

M5.2 adds a separate creature-owned Life Core and owner-controlled knowledge/skill records. It does **not** connect those records to the RIISHE chat service, automatically share creature memory, invoke a model, or authorize RIISHE to mutate a creature. The standalone Python `CreaturePlatform` is SQLite-backed and model-independent; its cognitive cycle explicitly identifies itself as deterministic policy. The Godot care UI currently uses local GDScript LifeStore and safe in-app actions. No conversation history, files, credentials or other application data are ingested into creature memory. A future RIISHE-to-creature advisory integration would need a separately designed, explicit per-request consent and read-only boundary; none is included here. See [M5.2 creature-centric platform report](M5_2_CREATURE_CENTRIC_PLATFORM.md). M5.1-F exact local inference and M5.1-G genuine hosted-provider acceptance statuses are unchanged by this work.

## M5.2.2 — canonical living 3D projection (2026-11-29)

Implementation work adds typed blueprint schema 2 with appearance schema 1/versioning, safe schema-1 migration, deterministic bounded native Godot morphology, and a 3D viewport/habitat in the existing Life Core page. The saved typed blueprint remains the canonical appearance and reuses the Forge/Life Core creature UUID. The editor stages owner corrections and projects the same saved appearance into the existing 2D Forge contract; save uses revision checks and attempts a 2D rollback if the typed archive refuses its write. This is not a cross-store transaction. Animations are read-only projections of the Life Core profile or accepted safe care/task actions; a separate owner sleep-presentation preference is persisted as a boolean identity attribute, never as need/health/trust mutation. The 2D Forge, conversation, care, knowledge, training, memory and RPC architecture are otherwise unchanged.

A new `app/tests/living_creature_checks.gd` is registered in `app/run_checks.py` for migration, mapping, deterministic morphology, multiple plans, actual mesh surfaces, Life Core action boundaries, habitat, save/reload, Forge synchronization and switching cleanup. At this report entry, gdtoolkit 4.5.0 `gdparse` accepted the changed GDScript and Python compileall/py_compile passed. The repository Python suites passed: 117 repository tests (4 prerequisite skips) and 12 app-runner tests. `pytest` is not installed; the project uses `unittest`. A direct attempt to obtain the official Godot 4.7.2 Linux binary failed at the GitHub release-asset redirect. The official workflow nevertheless downloaded the pinned engine and ran against commit `9a0a0e5a16d49a795f8199d6d6ec1b1798f4577b`; its Windows/Python job passed, while Godot failed at static compilation before runtime with three uninferable animation booleans and one `Variant`-inferred dimension alias. The boolean locals and alias were given explicit types in `ef818f0`; that run then surfaced one more uninferable `part_budget` integer in morphology. The integer is now explicitly typed locally and awaits another official run. No screenshot or application UI/persistence acceptance has yet been demonstrated. The workflow includes the new living-creature suite; its corrected run remains pending. See [M5.2.2 living creatures](M5_2_2_LIVING_CREATURES.md) for exact data contract, test coverage, known limits and remaining acceptance. Current status: **in progress; engine/runtime verification pending**.

### M5.2.2 follow-up — official Godot run 46564393458 (2026-11-29)

Retrieved the failed job annotations for commit `b1f36c06d62a4aac2b618bb083475f8b50d2db93`. Windows/Python passed. Godot 4.7.2 imported the project and reached runtime regressions; the earlier typed parse blockers are cleared. Creature-studio and RIISHE page callbacks passed (12/12). The Life Core suite failed its reviewed-creature projection at `life_core_checks.gd:263`: Forge `Blueprint.validate()` rejects custom property values that are not strings, while `CreatureReview.to_forge_blueprint()` stored integer `appearance_version`. Its next line dereferenced the absent `blueprint` result, then the runner timed out after 90 seconds. This is now fixed by serializing appearance version as text; the M5.2.2 regression asserts this legacy Forge contract. The same renderer test emitted non-fatal Godot 3.x `wireframe` remapping warnings; these were not the failed assertion. The artifact log endpoint returned EOF, so only the annotations are available. This is a targeted, unverified correction: no new official run yet; no verified M5.2.2 runtime completion, user-visible UI/persistence acceptance, or screenshot. Preserve all unrelated untracked files. Run parser/diff and Python regressions, then push this fix for official Godot 4.7.2 CI; inspect the next exact diagnostic before any further edits.

### M5.2.2 follow-up — official Godot run 46564829351 (2026-11-29)

The Windows/Python job passed. Godot 4.7.2 project import/parser completed, M3 creature-studio checks passed, and RIISHE page callbacks passed 12/12. Life Core advanced beyond the fixed Forge property contract and then reported one failure: `CreatureTypedCatalog.load_creature()` rejected persisted aquatic anatomy because JSON integral count values decode as floats; the archive loader normalized schema/version/eyes, but not anatomy counts. The catalog loader now normalizes only finite whole-number values for supported anatomy count keys, and `life_core_checks.gd` checks that the restored count has integer type and preserves its value. This latest fix is not verified until another official run. The output still includes existing invalid-directory diagnostics from the M1 suite and Godot 3.x wireframe remapping warnings; the failed Gate assertion was specifically the typed archive reload. M5.2.2 is incomplete; actual UI/persistence acceptance and screenshot are still absent.

### M5.2.2 follow-up — official Godot run 46565151533 (2026-11-29)

This run did not reach runtime tests: Godot 4.7.2 `--check-only` caught a parse error (`Expected statement, found "Indent"`) in the newly added assertion at `life_core_checks.gd:280`. The cause was one extra indentation level on that assertion and its guard, introduced in the archive-count regression edit. Both lines have been aligned with the surrounding block. Windows PowerShell/Pester/Python passed; official Godot project verification failed at parsing. The archive normalization correction remains unverified; rerun CI before proceeding to any further product changes.

### M5.2.2 follow-up — official Godot run 46565420131 (2026-11-29)

Windows PowerShell/Pester/Python passed. Godot 4.7.2 imports and `--check-only` passed; runtime progressed into `living_creature_checks.gd` and exposed failures in the anatomy-budget fixture, real appearance save/Forge synchronization, page reload, and cleanup. The anatomy fixture's bounded counts plus its default body-plan anatomy did not exceed 72 rendered parts; it now includes speckle geometry to ensure the accepted max counts actually cross the budget. Root cause for both appearance-save assertions: `Color.to_html(false)` supplied a bare hex value while canonical validation requires `#RRGGBB`; the UI now normalizes a leading hash. Runtime logs also showed unresolved animation tracks because `clear_creature()` freed generated descendants before stopping the player; the player is now stopped first. The test itself accessed a property on the freed `MainApp`; it now retains the renderer reference before queue-free and inspects disposal through that retained RefCounted object. The output log/artifact download again failed at GitHub's external blob redirect, so diagnostics are from job annotations. These corrections are not yet validated by a new official run. The M5.2.2 in-engine UI/persistence gate remains open.

### M5.2.2 verification result — official Godot run 46565790375 (2026-11-29)

Both jobs succeeded for `789aab2b56cbbd4bbed78312187548fdd47fb2d4`: the Windows PowerShell/Pester/Python job passed, and the official pinned Godot 4.7.2 job passed import/parser, all registered Godot regression suites, RIISHE page callbacks, main-scene loading, and the Godot client↔Python authenticated RPC fake-integration mode. The living-creature runtime suite includes deterministic morphology across seven body plans, actual `MeshInstance3D` surfaces in a SubViewport, Life Core visual/state separation and care actions, typed archive save/reload, stable identity, canonical-to-Forge projection, MainApp customization and care controls, reload reconstruction, switching, and disposal. This run was prompted by fixes for Forge string-only properties, integral JSON anatomy normalization, canonical hash-prefixed color serialization, the over-budget fixture, renderer animation-stop ordering, and test disposal access. The previous local Python suite results remain 117 repository tests passed/4 skipped plus 12 app tests passed; py_compile and whitespace checks passed. The full CI logs/artifact could not be downloaded because the GitHub external storage redirects returned EOF; the official job success is queryable through `gh run view`. **Limit:** this was headless engine/runtime evidence, not an interactive screenshot or manual visual sign-off. Earlier runs emitted non-fatal wireframe-remapping warnings; wireframe rendering was not separately visually inspected. M5.2.2 now has passing automated runtime acceptance; visual inspection remains unverified.

## M5.2.3 acceptance continuation — RPC recovery and failure-injection tests

Continued from the published M5.2.3 implementation baseline `b06c1f39f63d3442f084d844a8b17be584968329` on branch `arena/7fd2f066-bean-lyf`. Reconciled local, origin, and advertised GitHub branch state before edits; preserved the unrelated untracked files and the existing safe checkpoint. Added focused disposable-data regressions: the Python service restart test now persists a creature snapshot and knowledge event, restarts the actual `python -m bean_ai serve` process against the same temporary SQLite store, replays the unacknowledged event ID, and asserts duplicate acknowledgement, sequence 2, and exactly one knowledge row. A Python SQLite trigger aborts event receipt insertion to verify the enclosing event transaction rolls back both brain state and receipt, then verifies successful retry and idempotent replay.

The Godot↔Python integration script now additionally obstructs the outbox `.bak` path after Python commits, verifies Godot retains the exact pending event and reports retryable cleanup, removes only its disposable obstruction, and retries to confirm one persisted knowledge record and stable sequence. A separate `.tmp` directory obstruction verifies a failed durable enqueue is rejected before a remote brain is created. The Studio suite now also creates a disposable habitat lock that forces the approval path to fail after staged Forge and typed-catalog writes, then asserts the new records are compensated and no placement is persisted. These are boundary-specific best-effort recovery checks, not distributed-transaction proof. Local focused Python tests passed; the full local Python suite passed **118 tests with 4 prerequisite skips**, the app runner suite passed **12**, and `git diff --check` passed. Godot tests were not locally available. The RPC restart and SQLite rollback tests were committed as `c63fffe42f597977d39eb4aa5cf5dda5b15c5b6c` and pushed as a normal fast-forward to the existing branch. Official workflow run `46577837466` for that commit completed successfully in both jobs: Godot 4.7.2 headless and Windows/Pester/Python. The subsequent Studio approval-lock rollback assertion was added in `b54b88dcf84f5477cbe3bff13194e7c34207dffe`, pushed normally, and was not part of that run. Its official run `46578026319` passed Windows/Pester/Python but failed Godot `--check-only` on an uninferred `failure_lock_path` GDScript type before runtime; explicit String annotations have now been added locally. The correction was committed and pushed as `4f4016c3025e3e4bc4a9601677eefdf9f766a584`. Official run `46578244862` passed both jobs for this exact commit: Godot 4.7.2 headless project imports/regressions/main-scene checks and authenticated client↔Python RPC integration; Windows PowerShell parsing, Pester (**10 passed**), Python repository and app suites also passed. This includes the added isolated approval habitat-lock compensation check. The latest workflow success is automated/headless evidence only.

No Godot executable, graphical display, or virtual display is available in this workspace. Therefore the graphical inspection/screenshot criterion remains unmet; no screenshot has been fabricated. The Python service's actual process shutdown/restart against the same temporary SQLite data and the RPC event replay passed; however, a complete Godot application shutdown/relaunch paired with Python, verifying the durable Godot outbox and Studio draft/permanent state under isolated user storage, has not been executed. Approval cross-store fault coverage now includes targeted SQLite, outbox acknowledgement, pre-enqueue, and habitat-lock cases, but does not exhaust all rollback boundaries and does not establish distributed atomicity. M5.2.3 remains **in progress and not accepted** pending genuine graphical runtime inspection/screenshots and full Godot+Python app lifecycle acceptance; the precise blocker is that this workspace has no graphical Godot/display environment. Broader approval rollback coverage remains a known limitation.

### M5.2.3 follow-up — official graphical run and paired-process lifecycle (2026-11-29)

Branch `arena/7fd2f066-bean-lyf` advanced to `4381bf9764c5edc42b29bcd0741eff23995bf88c`. The workflow update emits bounded JPEG previews of the actual graphical acceptance captures as check annotations while retaining the original PNGs in the uploaded Godot evidence artifact. Official run [46582889074](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46582889074) passed both workflow jobs: official Godot 4.7.2 checks including graphical capture and the paired-process restart harness, plus Windows PowerShell/Pester/Python regression checks. The previous full run [46582567789](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46582567789) also passed both jobs at `b0cdb1789e9d0c6b75629d84451338fe049be4b6`.

Six authentic image previews were retrieved from run 46582889074 check annotations and stored under `artifacts/m523-ci-46582889074-genuine-screenshots/`. I inspected the initial, edit/camera, wireframe, undo, redo and approved-life-habitat images. The captured frames show only a shallow top strip of UI with most of the frame flat gray; the creature and its anatomy/material/markings are not visibly inspectable. Thus the CI establishes that the graphical capture path emitted non-empty frames, **not** that visual acceptance passed. Treat graphical sign-off as failed/incomplete until useful full-window captures show the actual preview and habitat. Full artifact ZIP retrieval still failed with EOF; the available previews are downsized from captured engine PNGs, not recreated or fabricated.

The isolated restart harness did execute actual Python and Godot processes across separate boundaries: saved/revised draft, both processes shut down and verified exited, restart and recovery/approval, second restart, and final permanent-identity/habitat verification. It recorded PIDs/boundaries and final Python SQLite identity/event uniqueness. This satisfies paired-process lifecycle automation for the tested happy path; it is not in-process-only reload. It does not establish distributed transaction guarantees.

The approval failure matrix remains incomplete. Passing injection covers callback/pre-approval rejection with draft retained and a target-habitat save lock after staged new Forge/typed writes with best-effort compensation and no placement. Neighboring integration tests cover event-store rollback/retry, outbox ack failure/retry and pre-enqueue rejection. Not yet covered as an approval recovery matrix: typed-catalog write failure after Forge, Life Core save failure after habitat commit, old-habitat detach failure during move, duplicate approval/retry idempotency, termination between approval store writes, and reconciliation after restart for each interrupted stage. Keep compensation claims best-effort; the file stores and Python SQLite are not an atomic distributed transaction.

Run 46582889074 does not close all user-requested verification: the approval failure/recovery matrix is unfinished, the screenshots fail visual inspection, and the latest run does not explicitly evidence every named M5.2.3/M5.2.2/M5.2.1 suite independently. M5.2.3 remains **in progress and not accepted**. Preserve the working tree/untracked artifacts and checkpoint stash; no reset/clean/drop is permitted.

### M5.2.3 visibility and approval follow-up — 2026-11-29

Preserved branch `arena/7fd2f066-bean-lyf`, its checkpoint stash, unrelated untracked local AI foundation and all prior artifacts. The blank/cropped approved-habitat evidence was captured by a zero-sized bare Control rather than the shipped full-rect main scene. The acceptance harness now instantiates `res://scenes/main.tscn`, ensures the Life Core SubViewport is actually in view, and asserts ID linkage, habitat placement, 3D mesh surfaces, active scene/camera, cull layers, camera fit, framebuffer body pixel and original screenshot dimensions. No production renderer defect has yet been established, so no speculative production change was made.

Official run [46586931964](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46586931964) passed both jobs: registered M5.2.1/M5.2.2/M5.2.3 Godot 4.7.2 checks, actual Xvfb/Mesa GUI, paired separate-process Godot/Python draft→approval→reopen, RPC integration, Windows PowerShell/Pester/Python. The paired process verifies the canonical archive SHA-256 is byte-identical and active renderer receives the same saved blueprint, with 42 attached native mesh surfaces and body pixels after restart. Isolated approval injections now include target habitat, typed-catalog index after Forge save, old-habitat detach, Life Core persistence, stale duplicate and current-revision retry. Partial-save compensation remains best-effort.

Genuine screenshot originals were uploaded to CI but their artifact ZIP download fails at the external blob redirect (EOF). Check-annotation JPEGs in `artifacts/m523-ci-46586605026-annotation-previews/` show the native multi-head creature but are truncated to the top of the frame by GitHub's 4096-character annotation limit. Updated official run [46587272976](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46587272976) passed both jobs and emits complete, size-bounded genuine derivatives. The inspected copies at `artifacts/m523-ci-46587272976-complete-previews/` **do show the creature in the full Life Core window both before and after process restart**, together with Studio anatomy/material and wireframe-state previews. They are only ~233–320 pixels wide and cannot establish fine mesh/material/wireframe quality at original resolution. Full-resolution original visual review remains blocked pending a retrievable PNG, and crash between approval writes plus deterministic post-crash reconciliation remain untested. **M5.2.3 stays in progress and not accepted.** No screenshots or local AI artifacts were committed.

### M5.2.3 final two-gate evidence and unresolved crash gate

Official `gh run download` on the original Actions evidence returned EOF at the external blob storage redirect. An additional dedicated CI artifact (`m523-original-pngs-46588906321`, artifact ID `15458137234`) was uploaded. Because GitHub truncates check annotations at ten per step, a GitHub-API-accessible fallback published unreferenced Git blobs of the exact original PNG bytes. Retrieval via `gh api` passed logged SHA-256, PNG CRC and dimensions checks; the eight original images were inspected at 1280×800 or native 705×380/684×587 resolution. Official run [46588906321](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46588906321) passed Godot 4.7.2 GUI/headless, Python and Windows. Follow-up [46589188616](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46589188616) passed both jobs and provided **matched** original 1280×800 pre/post-restart Life Core frames of the same creature, plus native viewport originals. They show the approved creature fully visible with stable geometry and markings across the process boundary. The UI's right-edge label wraps vertically and the large top spacer persists. See `docs/M5_2_3_FULL_RES_VISUAL_INSPECTION.md`; evidence copies remain untracked.

The approval write order is Forge → typed file/index → target habitat → old habitat detach → Life Core → outbox/Python ack → Studio draft link. There is no durable approval intent or automatic startup reconciliation. A hard crash at an intermediate write skips the best-effort rollback path and may leave an orphan Forge snapshot, missing habitat, dual placement, stale Life Core location, or draft retry with a second permanent identity. These are **potential consistency windows identified by source inspection**, not measured crash outcomes. The requested deterministic abrupt-process-kill matrix, Python restart/reconciliation, SQLite integrity and repeated idempotence checks have **not** been run; success of the happy-path paired restart does not establish them. A journaled, revision-checked idempotent recovery path is needed before claiming safe crash recovery. Keep valid approved blueprints and surface ambiguous conflicts; no distributed atomicity claim. **M5.2.3 remains in progress** until that recovery is built and proved.

### Actual crash probe (one unsafe boundary, not final gate)

Official run [46590928834](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46590928834) passed Godot 4.7.2, graphical and paired-process suites and the new isolated approval-crash diagnostic. The diagnostic persisted the Forge snapshot, recorded its real post-write marker and had the independent controller **SIGKILL the live Godot process** (exit `-9`). It stopped/restarted Python with token rotation, inspected from two new Godot processes, and checked SQLite integrity. The observed result is **an orphan Forge creature**, without the typed catalog, habitat or saved Life Core state. The CI artifact contains the machine-readable `approval-crash-diagnostic/crash-probe-matrix.json`, explicitly marked `recovered: false` and `manual_repair_required: true`. This is one of ten requested boundaries; it proves an inconsistency window, not successful reconciliation. No production approval journal has been installed, so a startup cannot safely infer the missing immutable intent/target habitat/draft link. Do not delete the Forge record to hide this. The safe journal-and-reconciliation design described above remains required; M5.2.3 remains in progress.

### M5.2.3 staged approval journal: verification is not crash acceptance

Godot-side Studio approval now stages a versioned intent and immutable blueprint/plan checksums before calling the forward replay path; startup scans pending intents and reports conflicts without deleting valid approved records. This is a staged implementation, not proven power-loss durable, concurrent-approval safe or distributed-atomic. The Godot compile failure in run 46593086179 was corrected; run 46593451881 passed official Godot 4.7.2 and Windows regressions, including an isolated journal integrity check. The plan-digest follow-up also passed official Godot and Windows jobs in run 46593760470. The only actual owner-process kill evidence remains the **historical pre-journal Forge orphan** from run 46591299330, not successful recovery. `docs/M5_2_3_CRASH_MATRIX.json` distinguishes the historical diagnostic from ten **not-run** current crash checkpoints and separately enumerates untested retry/concurrency/corruption cases. No current checkpoint has proven recovery, and the user's final crash gate remains open. M5.2.3 stays **in progress**; do not advance to M5.3 or interpret a green CI job as recovery acceptance.

### M5.2.3 journaled Forge SIGKILL result (one of ten)

Run [46594516573](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46594516573) passed the independent hard-kill probe after the new journaled Forge write: restarted Python with token rotation, reconciled from two fresh Godot processes, preserved one identity/one revision per store/one placement/one linked draft/one event, verified SQLite integrity and retried approval without duplication. The actual per-restart records are in the check-run annotation and `docs/M5_2_3_CRASH_MATRIX.json`. The prior pre-journal Forge SIGKILL still demonstrated an orphan; it is not a recovered checkpoint. The current implementation has **one proven recovery checkpoint out of ten**; nine and the adversarial cases remain untested. No power-loss-grade directory-sync or cross-process uniqueness guarantee is established. M5.2.3 remains **in progress**, not accepted.

### M5.2.3 ten genuine kills / second-recovery interruptions (still in progress)

[Official run 46598932577](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46598932577) passed the nine remaining independently SIGKILLed approval-write boundaries (intent, typed, index, target, Life Core, old detach, outbox enqueue, acknowledgement, Studio link), retaining the earlier Forge kill result from 46594516573. Fresh Python and twice-fresh Godot processes converged, with SQLite integrity and no extra identity, revision, placement, event or draft link. Three additional runs killed the **recovery** owner at typed, target and outbox stages and then twice restarted it successfully. Two simultaneously released Godot processes attempted the same draft/revision and produced one logical operation using an atomic filesystem-directory claim; the losing process reported a retryable conflict. Structured check-run annotations are embedded in `docs/M5_2_3_CRASH_MATRIX.json`, which keeps the original pre-journal orphan distinct. CI's deliberately torn JSON fixture initially emitted a parser error in 46598623244; switching to a non-logging parser restored passing Godot and Windows jobs in 46598932577.

The claim is scoped to **one draft revision** and protects the operation through outbox acknowledgement. It does not serialize separate drafts touching one creature. Bounded journal files are flushed and atomically renamed/read back; there is **no directory fsync or power-loss proof** and no distributed transaction with the authoritative Godot stores or Python SQLite. An interrupted claim reclaimer or missing owner metadata is preserved as a visible repair condition, not silently replaced. Existing suite coverage includes offline/lost-ack outbox and repeat-delivery idempotence; targeted tests also cover missing catalog index, invalid checksum, partial JSON, stale draft and conflicting habitat plan. M5.2.3 remains **in progress** until remaining review and final regression evidence justify acceptance, not merely because the ten-process-kill matrix is green.

### M5.2.3.1 audit: final hardening gate remains open

Audit of the unchanged production approval journal identifies unpersisted draft base-creature revisions, no shared lock across different drafts editing one creature, uncertain ownership if killed between atomic claim-directory creation and owner-metadata flush, an interrupted reclaimer directory that blocks takeover, PID reuse ambiguity, and no explicit journal states or process-restart test for offline/remote-ack-before-local-mark delivery. These are **open risks**, not passed tests or observed data losses. The original 10/10 SIGKILL and 3/3 second-crash records remain intact in the machine-readable matrix; its new `m5231_hardening` section lists the requested new tests as not run. Existing cross-store transactions remain non-atomic. M5.2.3 remains **in progress**, not accepted.

### M5.2.3.1 actual implementation, isolated race and post-ack SIGKILL

Run [46802260521](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46802260521) passed the original 10 approval kills and three recovery kills plus eight new claim/reclaimer real kills, independent live-owner/two-reclaimer contention, a two-process cross-draft race with one revision-2 winner, durable `REPAIR_REQUIRED` loser, explicit revision-3 rebase preserving both original drafts, and offline event delivery interrupted by independent SIGKILL **after** Python's remote acknowledgement and before local outbox cleanup. Restarted sender/receiver converged at one SQLite event with `PRAGMA integrity_check=ok` and stable ID; repeated reconciliation did not append revisions. The matrix keeps each structured checkpoint and PID. Draft base revision is persisted, a same-creature claim spans the approval, and the receiver's SQLite event receipt deduplicates repeated deliveries. Claim metadata and guarded reclaimer metadata are committed before their atomic directory publication; Linux PID/start ticks distinguish live owners and PID reuse. This is process-kill evidence on Linux, **not** proof of power-loss durability, Windows PID-reuse safety or a distributed transaction. The current acceptance decision remains in progress pending whether those untested conditions are required; no M5.3 work began.

### M5.2.3.2 Windows identity and durability follow-up (pending Windows CI)

Windows claim ownership now probes process creation time and uses a random
per-claim token; unverified PID-only ownership fails closed. Native child-process
and deterministic PID-reuse tests were added to the Windows CI workflow, but
results must be taken from the completed run, not inferred from Linux tests.
SQLite WAL now explicitly requests FULL synchronous commits; a local rollback
fault-model test verifies uncommitted write loss across two database reopenings.
This does not prove OS crash or physical power-loss durability. No disposable VM
or supported fault hardware is accessible here. The M5.2.3 gates remain open;
see `docs/M5_2_3_CRASH_MATRIX.json` and the durability audit above.

CI run [46804708918](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46804708918)
passed both jobs: Windows Pester 13/13 (including 3 native process-instance
cases), Windows Godot deterministic identity simulation and Python suites;
Linux Godot import/runtime, paired restart and all historical SIGKILL,
contention, cross-draft and offline-ack steps passed. A further real Windows
Godot owner termination/restart case has been queued for the next revision;
this run alone does not establish that case or either OS/power-loss gate.

Final Windows process-identity follow-up: CI
[46807123547](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46807123547)
passed both jobs. Windows Pester 13/13 and the native Godot identity simulation
passed. A real Godot child was force-terminated after a live-owner checkpoint;
two fresh Godot processes recovered and repeated reconciliation with stable
operation ID/digest, `COMPLETED`, zero pending and no claim. The Windows console
launcher PID differs from the game child PID; the harness explicitly verifies
and kills the marked child. Earlier runs 46805191183, 46805830919 and
46806471365 failed the initial Windows harness, not the Linux regressions;
they must not be counted as passing. Natural PID reuse, whole-OS shutdown and
real power loss remain untested. Python local: 119 repository tests (4 skipped),
12 app tests; Windows Pester 13/13. M5.2.3 remains in progress.

### M5.2.3.3 isolated crash/storage discovery

The read-only preflight found no QEMU emulator/image utility, disposable guest
image or accessible isolated block fault target. An opt-in disposable qcow2
VM controller and in-guest Godot/Python checkpoint/replay harness were added
but **not run**; they require separately provisioned resources. A Linux
boot-ID-bound claim owner fix and deterministic file staging fault checks await
official Godot CI. SQLite rollback is simulated volatile-write loss only.
The required whole-OS and power-loss gates remain BLOCKED/UNTESTED; see
`docs/M5_2_3_3_ISOLATED_DURABILITY.md` and the crash matrix.

Official [run 46810052064](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46810052064)
passed both jobs: Windows native identity/owner restart and Python suites;
Linux Godot import/runtime/graphical, historical SIGKILL and reconciliation,
boot-ID simulation, and staged journal/outbox fault models. The diagnostic
runs 46809147617, 46809439708 and 46809713559 failed a new boot-identity
check; the latter exposed the child-only behavior of Godot's Unix
`OS.is_process_running()`, which was fixed before 46810052064. A follow-up
fixture adds proven-dead legacy PID verification; no real guest reboot or
power loss has been run.

Final M5.2.3.3 regression on
[46810539140](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/46810539140):
both official jobs passed, including the live/different-boot/legacy-live-and-dead
owner identity check and Godot staged-file fault model. Local Python suites:
123 repository tests (4 skipped) and 12 app tests. VM and real cache-loss
harnesses have not executed; these required gates remain BLOCKED/UNTESTED.

### M5.2.3.4 hosted-disposable investigation

A non-enabled, opt-in Ubuntu Actions template and read-only/isolated-loop
capability probe were prepared. Actions permissions, variables and billing
API calls returned HTTP 403; a visible run count is not an available budget.
No extra hosted runner was dispatched and no budget-gated workflow was enabled.
An externally prepared, pinned disposable guest artifact is still needed.
QEMU TCG guest crashes, dm-flakey application write-loss, flush-aware volatile
cache loss and actual power loss remain BLOCKED/UNTESTED. See
`docs/M5_2_3_4_CI_DURABILITY.md`; M5.2.3 stays in progress.

### M5.2.3.5 self-provisioned QEMU guest experiment (pending official result)

The existing verification workflow now has a gated manual-only standard
Ubuntu 24.04 TCG job with preflight and self-provisioned guest modes. The
cloud image and Godot archive are checked against official sums and pinned
digests before guest execution. No external guest artifact, paid runner or
model is required; disks and keys remain temporary. The exact triggering
checkout is cloned publicly inside the guest. This is implementation, **not**
evidence of a completed guest OS crash; the first hosted capability run and
all guest tests remain to be recorded. The older process-SIGKILL evidence,
storage simulations and historical pre-journal failure are unchanged. M5.2.3
remains in progress, including physical power-loss and any unexecuted guest
fixtures.

### Private checkout remediation status

Guest provisioning no longer tries to clone the private repository from inside
QEMU. Only the host Actions checkout uses the job-scoped read token; it does
not persist credentials. A tracked-only source archive and manifest with the
exact triggering SHA and archive digest are passed via the disposable local
NoCloud seed and revalidated on guest boot/reboot. See
`docs/M5_2_3_4_CI_DURABILITY.md`. Previously observed provisioning failures
are not counted as guest OS-crash successes. Cross-draft, claim/reclaimer,
offline acknowledgement, isolated storage loss and physical power loss gates
remain untested until their own actual interruption evidence is available.

Hosted private-archive handoff has now reached the disposable guest and passed
its digest check, package install and verified Godot binary startup. Guest
project import under TCG exceeded the original 30-minute preparation deadline
in run `46852680188`; the bounded deadline is being extended separately from
the 180-minute job limit. Earlier QEMU first-checkpoint interruption did not
establish a completed nine-row recovery matrix. The whole-OS, independent
guest safeguards, isolated storage and physical power-loss gates remain open.

**Measured OS-crash failure:** On the private-source handoff workflow run
`46874678402`, a QEMU crash/reboot of the first approval checkpoint left the
approval intent truncated or invalid for the fresh Godot inspector. This is
not a passing guest matrix and must not be counted as nine recovered stages.
No independent guest cross-draft, claim/reclaimer or offline-ack result exists.
The app durability layer requires investigation before any whole-OS gate can
be closed; the physical power-loss gate remains separate and blocked. M5.2.3
is still in progress; M5.3 has not started.

**M5.2.3.5.1 read-only reproduction:** hosted run `47020014687` captured three
fresh first-checkpoint QEMU interrupts. Two originally valid ~18 KiB published
approval intents reopened as **0 bytes** on the same overlays, before any
reconciliation. This supports an unsynced file-data/rename publication race;
Godot 4.7.2 `FileAccess.flush()` is only `fflush()`. A narrow durable-intent
publication helper and orphan-evidence guard are implemented; see
`docs/M5_2_3_5_1_INTENT_FORENSICS.md`. This repair is **not accepted** until
three independent whole-guest first-checkpoint recoveries pass, followed by
all nine approval cases. Other guest safeguards, isolated storage loss and
physical power loss remain separate open gates. M5.2.3 remains in progress.
