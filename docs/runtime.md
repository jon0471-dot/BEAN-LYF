# Runtime contract

## Processes

Godot owns the interface, microphone consent, permission controls, the visible rig and audio playback. It starts `worker.py agent` on launch and `worker.py creator` only when needed, using private, nonblocking redirected pipes. Both run from the project virtual environment. The creator does not import the desktop adapter. The agent loads approved records without calling the creator. The common modules supply identity storage, media tools and bounded design data.

Each worker has a control reader and a bounded serial queue. A stop signal invalidates running and queued requests. The child inference process is killed on cancellation or timeout. A Windows file lock serializes heavy local model calls across workers sharing one data directory. Model runtimes exit and release memory after a job. This favors low idle memory over cold-start latency. Multiple apps targeting different data directories have separate locks.

## Transport

Each request is one UTF-8 JSON object terminated by a newline. Each response is one ASCII-safe JSON object per line. Diagnostic messages use stderr. No TCP port is opened. The UI and its worker pipes are a trusted local interface. Generated text, application labels, file contents and reference metadata are never parsed as pipe commands.

| Worker | Request | Fields and effect |
| --- | --- | --- |
| Both | `stop`, `quit` | Interrupt the queue or close the worker and revoke grants |
| Creator | `create` | Supply `name`, `prompt`, optional `references`, `color`, `ai`, `concept`, `freeform`. With `parent`, choose `scope` from `traits`, `voice`, `concept`. Produces a draft |
| Agent | `state`, `preview` | Return active revision, catalog and recent history, or verify and inspect an `id` |
| Agent | `approve`, `select` | Approve a reviewed `id` or switch to an already approved version |
| Agent | `ask` | Active `id`, `text`, optional `speak`, `lang`, `redirect`. Route a direct task or a conversation |
| Agent | `conversation` | Same text interface with all action dispatch disabled |
| Agent | `listen`, `sample` | Record and transcribe an explicitly requested turn, or return an existing voice sample and amplitude envelope |
| Agent | `allow`, `ping`, `revoke` | Set session app IDs from the permission dialog, refresh the eight-second lease or clear it |
| Agent | `export` | Approved `id`, local `destination` and optional completed `project` UUID. Never includes private references |
| Agent | `forget` | Active `id` and literal `confirm: true` required to remove stored turns |

Events include `ready`, `progress`, `result`, `error`, `permission` and `stopped`. Only a checked result means that a task completed. A result with `ok: false` identifies output needing review. Unknown operations fail. The interface uses a single in-flight result per worker, with redirects replacing the current job. Direct command clients must serialize requests when they need unambiguous response matching.

## Identity schema 1

SQLite tracks immutable revision manifests, approval state, a single active pointer and an ordered message history per owner. Revision IDs and owner IDs are 32 lowercase hexadecimal characters. Asset folders are `identities/<owner>/<revision>/`. Each revision retains its original description, edit history, parent, rig parameters, personality, voice profile, movement parameters, reference copies, generated files, validation notes and SHA-256 asset hashes. The separate approval bit can change. A changed asset blocks verification. The SQLite record is authoritative.

The export schema `bean.bundle.v1` is a portable subset. Its manifest uses relative filenames and SHA-256 hashes. It does not grant permissions. Project outputs live under `projects/<owner>/<project>/`. Reports bind successful outputs to the original owner, revision and hashes. The agent reuses the approved design and writes new work in separate project folders. Runtime preferences and application grants are session-local.

## Configuration

| Environment variable | Purpose |
| --- | --- |
| `BEAN_HOME` | Override the private data directory, including the SQLite database |
| `BEAN_GODOT` | Path to a Windows Godot 4.7.2 executable |
| `BEAN_QWEN`, `BEAN_LLAMA` | Compatible Qwen ChatML GGUF and llama-completion executable |
| `BEAN_SD_MODEL`, `BEAN_SD_CLI` | Stable Diffusion 1.5 checkpoint and stable-diffusion.cpp executable |
| `BEAN_WHISPER_MODEL` | Local multilingual whisper.cpp model |

Only use administrator- or user-trusted executable paths. The app never accepts executable paths from a model.
