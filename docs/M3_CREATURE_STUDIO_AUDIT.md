# M3 Creature Studio — implementation audit

Audit snapshot: 2026-11-29 UTC. BEAN-LYF main baseline verified at `dd754d9e96bd06f97b70b42857aae0a878fb4f9f`; PR #8 is **MERGED** into main. The assigned Arena branch was fast-forwarded to that baseline before M3 edits. Current BEAN-LYF branch remains `arena/7fd2f066-bean-lyf` (Arena binds this session to this branch; no alternate branch was created).

## Existing BEAN-LYF foundation

| Area | Verified implementation | M3 boundary |
|---|---|---|
| `core/` | App config, navigation/recent state, lifecycle-managed stores | New project store is registered with app services; no network service or credentials added |
| `ui/` | Shared dark theme tokens and component factories; 9-page shell | Existing shell extended with a distinct Creature Studio page; Forge is retained |
| `data/` | Snapshot stores, repository, migrations, local asset import | New versioned JSON creature-project snapshots are separate from existing v2 blueprint snapshots |
| `render/` | Renderer contract + working 2D blueprint renderer; no prior 3D renderer | M3 adds actual Godot 3D viewport generated from stored procedural data; no image-to-mesh claim |
| `forge/` | Blueprint schema v2, 2D hierarchy/animation, deterministic sampler, 2D Forge | Legacy blueprint remains embedded in the new project; its schema is not widened |
| `life/` | Identity/memory/behaviour contracts; simulation hooks not implemented | Studio does not claim Life Core execution or learning |
| `world/` | Environment data contract | Unchanged |

Architecture docs read: `docs/FOUNDATION_ARCHITECTURE.md` and `docs/RENDERER_ARCHITECTURE.md`. Skills read from the pinned skills checkout `c6ca6c41c839b68319ffc08430b99ab768debc32`: router, `godot-gdscript`, `godot-3d-essentials`, `godot-ui-control`, `godot-nodes-scenes`, `godot-resources`, `godot-animation`, `godot-gdscript-headless-testing`, `procedural-gen`, and `save-systems`.

## Accessible BEAN Intelligence repository

The accessible public repository `jon0471-dot/Bean-intelligence` was shallow-cloned for read-only inspection at `8e166bfb2ce625052c4c143ff086d40cced72704`. It describes an authenticated, separately deployed web platform. This audit did not access its production deployment, use an account, submit prompts, or run generation. No connected applications are configured in this session.

The current official role map is preserved by the M3 app registry exactly as requested: **RIISHE=chat, GIFTZ=coding, LAXII=image, JAZMII=video, NIIKI=3D/VFX, GANGZII=sound.** These are product roles, not claims that each endpoint is reachable.

| Official role | Accessible contract/evidence | What this does NOT establish |
|---|---|---|
| RIISHE — chat | `POST /api/riishe/chat` accepts `{message, conversationId?}`; JSON response or `?stream=1` SSE (`data: {delta}` then `{done}`). Requires BEAN session cookie. Server-side hosted LLM; exact checkpoint is undisclosed to tenants. | No BEAN base URL/session configured in BEAN-LYF; no inference was run. Prompt must not be sent without user consent. |
| GIFTZ — coding | `POST /api/code-giftz/tasks` accepts `{mode: generate|explain|review|plan, prompt, language?, codeContext?}` and can return task `files[]`. Requires BEAN session. Separate `/api/code-giftz/run` requires explicit `approval:true` and executes in the restricted server sandbox. | GIFTZ output is untrusted code; this does not permit execution inside Godot. No task was submitted. |
| LAXII — image | `POST /api/laxii/generate` accepts `{prompt≤4000,size∈7 documented presets}` and returns HTTP 202 with a job; authenticated poll/delivery routes provide completed JPEG. Hosted checkpoint is undisclosed; report records a measured image generation. | Current deployment health was not probed; no image was generated or attached. |
| JAZMII — video | Current source route accepts `prompt` (3–2000 chars), optional validated `imageUrl`, quality, audio, size (360–1920 bounds), duration (3–12s), fps (12–60), and `engine` selection. It returns a queued async job. Root API docs conflict by describing `NO_BACKEND`, while current source and later reports describe the hosted queue/text-to-video. Provider model identity and deployment health were not verified in this session. | No claim that JAZMII is available in the user's deployment; no video was generated. |
| NIIKI — 3D/VFX | `docs/ai/systems/NIIKI.md`, AI Studio registry and M50 handoff explicitly say NIIKI is planned and no implementation, API or model integration exists in this accessible revision. | No endpoint, request/response schema, supported formats, hardware, license or runtime availability can be claimed. |
| GANGZII — sound | `POST /api/gangzii/tts` accepts `{text,voice,speed,source?}` and queues speech synthesis; output is validated 24 kHz WAV. Hosted voice or optional local Kokoro path are voice-dependent. Music generation explicitly refuses with `NO_BACKEND`; no non-speech SFX generator contract was verified. | Speech synthesis does not prove arbitrary creature SFX/music generation; no audio was generated. |

BEAN Intelligence documents its model registry as server-only; model selection is internal, with capability routing, backend probes, license and hardware gates. Model Evaluation and Licensing reports identify an authorized hosted language/image arrangement but withhold undisclosed checkpoint identities. They list some open-weight candidates (including Qwen-family and FLUX.1-schnell) as candidates rather than deployed models; candidate license/hardware requirements are model-specific. The client model registry documents three measured client entries (MODNet image segmentation, small WebLLM RIISHE chat, browser Whisper ASR), none of which is a NIIKI 3D model. No candidate weights were installed or invoked here.

## Agents and bots

The accessible M41 agent architecture delegates image assets to LAXII, video assets to JAZMII, speech assets to GANGZII, and coding/document tasks to CODE GIFTZ through existing durable jobs and verification. The public Autobots catalog and M50 AI Studio docs deliberately omit NIIKI; NIIKI is explicitly planned. These are contracts in the separately deployed BEAN Intelligence app, not callable from this desktop project without an authenticated service connection. No agent or bot task was run. Other private repositories or deployments not present in the accessible GitHub inventory remain unverified; their endpoints are not invented.

## Local M3 increment and explicit limits

The in-progress increment implements a deterministic, explicitly non-AI prompt grammar; structured specification; seeded procedural construction definitions; actual Godot `MeshInstance3D` geometry and materials; a shaded/wireframe preview with camera orbit/zoom; a local bob/sway `AnimationPlayer`; transform/material edits, reset, approval, undo/redo; and versioned local project save/load/export. Existing 2D blueprints are embedded unchanged as a compatibility representation.

This increment is an offline procedural fallback and not the complete requested AI production workflow. It has no live RIISHE/GIFTZ/LAXII/JAZMII/NIIKI/GANGZII connector, no provider credentials, no imported GLB/glTF validation, no generated image/video/audio assets, no skeletal rig, no code execution sandbox, no external specialist task execution, and no Life Core simulation. UI status must retain these limitations rather than simulate progress.

Godot 4.7.2 is not installed in this sandbox. Official Godot binary acquisition was blocked in prior work by the sandbox's GitHub release-asset TLS restriction; no unofficial/custom binary will be substituted. Python/static checks can run here; Godot runtime, actual viewport appearance and Windows testing remain blocked pending an official 4.7.2 binary/environment.
