# BEAN LYF — M0.1 Final Development Specification

**Document ID:** BLYF-M0.1-SPEC  
**Version:** 1.1  
**Date:** 28 November 2026  
**Status:** Owner-approved product baseline; current execution is M0.2 IN PROGRESS — GATE NOT PASSED  
**Implementation status:** M0.2 feasibility work has started; production application implementation remains gated  
**Authorization:** The owner has authorized M0.2 feasibility work and an in-progress M0.2 publication to a dedicated branch and pull request in the existing private repository. The M0.2 gate has not passed. Production application milestones beyond M0.2 remain gated pending M0.2 evidence and further milestone authorization. No merge to main, public release, deployment, purchase, or paid service is authorized.

---

## 1. Executive definition

**BEAN LYF is a local-first AI digital-life platform for Windows desktop.** It allows a user to imagine and create completely customizable digital entities, manually edit every detail of their appearance and configuration, give each entity a role and environment, and observe it remember, decide, learn, interact, and develop within permissions set by the user.

The user may create a pet, companion, explorer, guardian, experimental organism, abstract entity, or any other role they define. The product must not force users into predefined species or a single pet-game use case.

The creature editor and 2D/3D graphics are supporting capabilities. The central product is the **BEAN LYF Life Engine**: the local intelligence, memory, behaviour, learning, autonomy, and safety systems that make each entity persist and act independently.

### Product promise

> Imagine it. Create it. Let it evolve.

### Official product name

**BEAN LYF**

### Product category

Local Artificial Life Platform / Digital Lifeform Creator.

### Primary release target

Windows desktop first, designed for low-spec computers before high-end graphics systems.

---

## 2. Owner-locked product decisions

The following decisions were explicitly selected and are locked as the M0.1 product baseline. A later change requires a documented owner decision and an updated decision log.

| Decision area | Locked decision |
|---|---|
| Product name | **BEAN LYF** |
| Product independence | Independent BEAN product, not a feature or dependency of another BEAN product |
| Product type | Downloadable desktop application |
| Initial platform | Windows desktop first |
| Target hardware | Low-spec compatibility is a primary design constraint |
| Creature design | No fixed species; completely customizable digital entities |
| Creation workflow | Both natural-language description and manual, detailed customization |
| User-defined purpose | Both familiar roles (pet, companion, explorer, etc.) and any role the creator defines |
| Environments | Both 2D and 3D are part of the product vision |
| Graphics priority | Lightweight, stylized, performance-conscious graphics; 2D first, low-poly 3D later |
| Autonomy | Entities may act independently inside creator-controlled, enforceable permissions |
| Operation | Local-first and offline-capable |
| BEAN-hosted servers | None; no BEAN-hosted runtime, inference, memory, simulation, account, or synchronization server |
| Cloud AI | Not required; no mandatory external AI API |
| Persistence | User data, identities, memories, worlds, and saves remain on the user's device by default |
| Business model | Paid download / one-time core license, with optional early/founder plan and optional subscription for separately defined ongoing content or benefits |
| Coding status | M0.2 feasibility work is in progress; full product implementation remains gated until M0.2 passes |

### Interpretation of “no servers ever”

For this product, “no servers ever” means **BEAN LYF must not require or operate a BEAN-hosted server for application functionality**. The application must not rely on a remote BEAN backend, cloud database, cloud inference, remote simulation, online account, or always-on connection.

The installed application should run as a native desktop program. Its core engines communicate in-process or through local process pipes where needed. They must not require a listening HTTP service, local web server, or network endpoint for normal operation.

Software distribution, payment processing, optional content downloads, and optional license renewal may use a third-party storefront or payment provider. Those commercial services must remain outside the runtime architecture. A purchased core application and existing local creations must remain usable offline under the product's license terms.

---

## 3. Product vision and principles

### 3.1 Vision

Give people a creative environment in which they can create original digital beings and experience their development over time, without needing a powerful gaming PC, a cloud account, or a permanent internet connection.

### 3.2 Product principles

1. **Creation without species limits:** no required cat, dog, humanoid, robot, or other predefined species.
2. **Intelligence before decoration:** an entity's behaviour, memory, and agency are more important than its visual complexity.
3. **Manual control and assisted creation:** users can describe an entity, edit every supported setting, or combine both workflows.
4. **Persistent identity:** every entity has a stable identity and independently managed history.
5. **Bounded autonomy:** the entity can propose and perform only actions explicitly allowed by the application policy engine.
6. **Local ownership:** user creations and memories are stored locally and are exportable.
7. **Low-spec first:** routine behaviour cannot depend on continuous large-model inference or expensive rendering.
8. **2D/3D separation:** simulation state is independent of its visual renderer.
9. **Observable behaviour:** important decisions and actions have inspectable event records.
10. **Honest AI claims:** the product describes computational behaviour, simulated states, and learning accurately; it must not claim consciousness or genuine feelings.
11. **User control:** pause, resume, reset, export, backup, and delete controls are always available.
12. **No hidden network dependency:** offline functionality is tested, not merely advertised.

---

## 4. Product scope

### 4.1 In scope

- Downloadable Windows desktop application.
- Local project and user-data storage.
- Custom entity creation without fixed species.
- Natural-language-to-creature-blueprint workflow.
- Detailed manual creature customization.
- Creature roles, capabilities, personality parameters, goals, and permissions.
- Local AI and lightweight autonomous behaviour systems.
- Individual identity and persistent memory.
- Experience history and configurable learning/adaptation.
- 2D habitats and world simulation.
- Lightweight 3D habitats and entities in a later milestone.
- Multiple entities and controlled interactions.
- Local save, backup, restore, export, and import.
- Performance settings for low-spec systems.
- Optional local model support, with no mandatory cloud provider.
- One-time core purchase and optional separately defined commercial extras.

### 4.2 Out of scope for the initial release

- Cloud-hosted lifeforms or cloud simulation.
- Multiplayer or public shared worlds.
- BEAN-hosted user accounts or synchronization.
- Mandatory web browser access.
- Mandatory external AI APIs.
- Unrestricted autonomous access to the host operating system.
- Arbitrary code execution by entities.
- Self-modifying executable code.
- Photorealistic rendering or high-end AAA graphics.
- Guaranteed biological evolution, genuine consciousness, sentience, or real emotions.
- Mandatory generative 3D mesh reconstruction from text.
- Marketplace, social network, or creator economy in the first release.

### 4.3 Later possibilities, not launch commitments

- More advanced local language and vision models.
- Optional local voice input and speech output.
- Expanded procedural body systems and animations.
- More sophisticated 3D environments.
- Entity-to-entity societies and group experiments.
- Optional downloadable asset packs and habitat packs.
- Community sharing through user-controlled file exchange.

---

## 5. Target users and primary use cases

### 5.1 Target users

- People who enjoy creating and caring for digital creatures.
- Digital artists and character creators.
- Simulation and virtual-world enthusiasts.
- AI and artificial-life hobbyists.
- Educators and learners exploring agents and simulation.
- Users with ordinary or older computers who want a lightweight experience.

### 5.2 Primary use cases

1. A user describes an imaginary creature and receives an editable starting blueprint.
2. A user builds a completely custom creature manually from body components and visual parameters.
3. A user combines a description-generated blueprint with manual edits.
4. A user assigns a creature a purpose such as pet, companion, explorer, guardian, or a custom role.
5. A user configures personality tendencies, goals, capabilities, memory, and permissions.
6. A user places one or more entities into a 2D habitat.
7. An entity independently explores and interacts with approved objects.
8. An entity records experiences and uses relevant memories in later decisions.
9. A user reviews activity, memory, and behavioural development.
10. A user pauses, exports, backs up, restores, or deletes an entity.
11. A user later opens the project offline and resumes the saved world.

---

## 6. Product structure and navigation

The desktop application should use a compact, professional navigation structure. Navigation labels may be refined during UI design, but the following functional areas are required.

| Area | Responsibility |
|---|---|
| Home | Local overview, recently used entities, worlds, and application status |
| My Creatures | Browse, search, create, edit, duplicate, archive, and delete entities |
| Creature Forge | Natural-language creation and detailed manual customization |
| My Habitats | Create and manage local 2D/3D environments |
| Life Studio | Personality, goals, abilities, learning, and autonomy settings |
| Evolution | Review experience-driven changes and version history |
| Memories | Search and inspect entity memories and experiences |
| Activity Monitor | Observe current activity, decisions, actions, and resource use |
| Library | Manage local visual assets, templates, and user-created packs |
| Settings | Performance, models, storage, privacy, backups, licenses, and accessibility |

No section should be presented as implemented until the corresponding functionality exists and has passed verification.

---

## 7. Creature Forge specification

Creature Forge is a central creation tool, but it is not the whole product.

### 7.1 Creation mode A: Describe it

The user writes a natural-language description, for example:

> A small floating creature with three eyes, two translucent wings, a glowing tail, a soft turquoise body, and a curious but cautious personality.

The system converts the description into a **structured, editable creature blueprint**. The user reviews and edits every generated field before saving.

The description workflow must not be represented as unrestricted text-to-3D generation. Initial implementation may translate text into supported procedural visual components and configuration values. Unsupported details must be identified as suggestions or limitations, not silently fabricated as completed assets.

### 7.2 Creation mode B: Build it manually

Users must be able to edit all supported fields, including:

- Body form and proportions.
- Body-part count and arrangement.
- Eyes, sensors, appendages, wings, tails, and other optional components.
- Colour, gradients, materials, patterns, and glow parameters.
- Animation style and movement profile.
- Size and movement speed.
- Visual effects within the selected quality level.
- Identity, description, and creator-defined role.
- Personality parameters, goals, abilities, and permissions.

The component system must be extensible so that an entity is not limited to a humanoid skeleton or conventional animal anatomy.

### 7.3 Combined workflow

Users can generate a starting blueprint from a description and then manually edit any field. Manual edits must not be overwritten by later description processing unless the user explicitly requests a new generation or accepts a suggested change.

### 7.4 Creature blueprint

A creature blueprint should include:

- Stable entity UUID.
- Display name and optional alias.
- Creator description and purpose.
- Visual configuration.
- Component/appendage configuration.
- Animation and movement configuration.
- Personality parameters.
- Goals and priorities.
- Capabilities.
- Memory policy.
- Learning policy.
- Autonomy configuration.
- Permission profile.
- Preferred habitat/environment requirements.
- Blueprint schema version.

### 7.5 Creation acceptance criteria

- A user can create an entity without selecting a predefined species.
- Manual creation works without an AI model installed.
- A description can produce an editable blueprint when the selected local interpretation capability is available.
- The same description and model/configuration version produce a reproducible or traceable result where deterministic processing is possible.
- Users can edit the generated result before saving.
- Saving and reopening preserves the configuration.
- Export/import preserves supported configuration and referenced assets.
- Unsupported description details are disclosed.

---

## 8. Entity identity, roles, and lifecycle

### 8.1 Identity

Every entity has a stable UUID and a persistent identity record. Its appearance can change without changing its identity. Its role can be edited by the creator without forcing a new species or a new entity.

### 8.2 Flexible roles

Built-in role presets may include:

- Pet.
- Companion.
- Explorer.
- Guardian.
- Observer.
- Helper inside the simulated world.
- Experimental organism.
- Custom role.

These are starting configurations, not species restrictions. Users can create a custom role name and define its objectives and permitted capabilities.

### 8.3 Lifecycle states

The entity lifecycle should support:

- Draft — being configured and not active.
- Active — eligible for scheduled autonomous behaviour.
- Paused — no autonomous actions are executed.
- Sleeping — retains state while routine execution is suspended or greatly reduced.
- Archived — retained for reference but not scheduled.
- Deleted — removed according to the user's deletion and backup-retention choice.

### 8.4 Identity preservation

The application must distinguish permanent identity fields from mutable behavioural state. Evolution or configuration changes must not silently replace the entity UUID or erase history.

---

## 9. BEAN LYF Life Engine — core AI specification

The Life Engine is the main product differentiator. It must not be reduced to a chatbot or a static animated character.

### 9.1 Required logical modules

| Module | Responsibility |
|---|---|
| Perception | Convert world observations and events into structured inputs |
| Attention | Prioritize relevant observations and internal state |
| State Manager | Maintain current entity state and lifecycle |
| Goal Manager | Track creator-defined and system-provided objectives |
| Planner | Generate possible next actions or action sequences |
| Decision Engine | Select a proposed action based on goals, state, and policy |
| Behaviour Engine | Execute lightweight routine behaviour and state transitions |
| Memory Engine | Store, retrieve, and summarize relevant experiences |
| Learning Engine | Update approved parameters based on outcomes |
| Communication Engine | Handle permitted user and entity interactions |
| Self-model | Maintain a structured record of capabilities, state, and limits |
| Policy Engine | Independently authorize or deny proposed actions |

These are logical modules. The initial implementation should use a compact local architecture rather than many independent services.

### 9.2 Intelligence tiers

**Tier 1 — Lightweight native intelligence**

- State machines, behaviour trees, utility scoring, and event-driven logic.
- Handles movement, idle activities, basic exploration, object interaction, routine needs, and simple goals.
- Must run without a language model or GPU.
- Must remain deterministic or testable where practical.

**Tier 2 — Local adaptive intelligence**

- Experience-based parameter adaptation.
- Goal prioritization.
- Memory retrieval.
- Behaviour selection influenced by history.
- No remote service.

**Tier 3 — Optional local language-model intelligence**

- Natural-language interpretation for creature descriptions.
- More flexible reasoning and communication.
- Optional reflective planning.
- Optional local conversational interaction.
- Runs using a user-selected or separately installed local model.
- Must not be required for routine simulation or core save/load.

### 9.3 Model runtime constraints

- No cloud model provider is required.
- No model runtime may open a network listener as a requirement of BEAN LYF.
- Prefer an embedded local inference library or a local child process using standard input/output or private process pipes.
- If a runtime technically requires a local server, it is not acceptable as the default architecture; it may only be evaluated as an explicitly optional, disabled-by-default integration after owner approval.
- Model files must be local, versioned, and accompanied by source, license, and integrity information.
- Model licenses must be reviewed before bundling or redistributing weights.
- Model selection must be benchmarked on low-spec hardware; do not select a model solely by parameter count or marketing claims.
- CPU inference must be supported for optional local language-model functions; GPU acceleration is an enhancement, not a requirement for core operation.

### 9.4 Autonomous decision cycle

1. Observe the world and internal state.
2. Identify relevant events and needs.
3. Retrieve relevant memories.
4. Evaluate current goals and priorities.
5. Generate candidate actions.
6. Submit the proposed action to the Policy Engine.
7. Execute only an authorized action.
8. Record the outcome.
9. Update permitted state and learning parameters.
10. Schedule the next decision according to resource limits.

The AI model may propose an action. It must not authorize itself, expand its own permissions, or directly execute host operations.

### 9.5 Behavioural parameters

Configurable parameters may include curiosity, sociability, caution, persistence, exploration preference, playfulness, independence, cooperation, and adaptability. They are computational tendencies, not claims of genuine emotions.

Users must be able to inspect the starting values and view permitted changes over time.

### 9.6 Honest learning claims

The product must distinguish between:

- Remembering an event.
- Retrieving stored information.
- Adapting a parameter.
- Acquiring a reusable skill.
- Updating a language-model weight.

The first four may be supported by application-level systems. Model-weight training must not be implied unless separately implemented, verified, and disclosed. The initial product should not require continuous model training.

---

## 10. Memory and experience specification

Each entity must have an isolated memory namespace.

### 10.1 Memory categories

- Identity memory — stable creator-provided identity and origin.
- Episodic memory — events and interactions with timestamps.
- Semantic memory — extracted facts or learned information.
- Procedural memory — learned or configured ways to perform actions.
- Social memory — interactions with other entities and the user.
- Environmental memory — observations about approved habitats and objects.

### 10.2 Memory record metadata

Each memory should support:

- Memory UUID.
- Owner entity UUID.
- Memory category.
- Content or structured payload.
- Creation time and source event.
- Confidence or provenance where applicable.
- User-editable status.
- Retention and deletion status.
- Optional embedding reference for semantic retrieval.
- Schema version.

### 10.3 Memory rules

- Entity A cannot read Entity B's private memory unless an explicit, narrowly scoped sharing action is authorized.
- Memory retrieval must be relevance-limited; do not inject an entire history into every model prompt.
- Inferences must be distinguishable from directly observed events.
- Users can inspect, export, correct, and delete memories.
- Memory updates must be recoverable through backups or snapshots.
- A model-generated memory is untrusted data and cannot become executable instructions.

---

## 11. Learning and evolution specification

Evolution means controlled changes to an entity's state or behaviour based on experiences. It does not imply biological evolution or consciousness.

### 11.1 Supported initial evolution dimensions

- Behavioural adaptation.
- Knowledge accumulation.
- Goal progress and preference adjustments.
- Skill/procedure improvement within supported rules.
- Social relationship history.

### 11.2 Versioning

Significant changes to a creature configuration or learning state must be recorded with:

- Previous version reference.
- New version reference.
- Change category.
- Triggering event or user action.
- Changed fields.
- Timestamp.
- Reversibility status.

### 11.3 Restrictions

- No self-modifying executable code.
- No modification of the Policy Engine or global security settings by an entity.
- No automatic removal of user restrictions.
- No destructive changes to identity or memory without user authorization.
- Rollback must be available for supported configuration changes.

---

## 12. World and habitat simulation

### 12.1 Shared simulation model

The 2D and 3D environments must use the same underlying world-state and simulation contracts. The renderer is a presentation layer; it must not be the authoritative store for entity identity, memory, or simulation state.

Closing a visual viewport must not corrupt or reset the saved state. Whether a world continues running while the application is minimized or closed is controlled by explicit application settings and resource policies. No hidden, always-running background service is permitted.

### 12.2 2D first

Initial 2D features:

- Habitat creation and selection.
- Lightweight backgrounds and tile/object placement.
- Spawn points and safe boundaries.
- Basic physics/collision where appropriate.
- Navigation and movement.
- Interactive objects.
- Simple environmental events.
- Day/night or ambience settings if performance allows.
- Multiple entities within configured limits.

### 12.3 Lightweight 3D later

3D features should be added after the core entity and world model is stable:

- Low-poly or stylized models.
- Basic spatial movement.
- Simple materials and lighting.
- Limited particles and effects.
- Collision and object interaction.
- Quality presets and compatibility renderer.

No photorealistic rendering requirement is established.

### 12.4 Simulation/renderer separation

The simulation core owns entity position, state, object relationships, and events. The 2D and 3D renderers display and submit validated user interactions against that state. A transition between renderers must not create a second, conflicting world state.

---

## 13. User experience and visual direction

### 13.1 Brand presentation

**BEAN LYF** should feel like a premium futuristic digital-life laboratory: creative, playful, expressive, and technically credible. It must not look like a generic AI landing page or a conventional 3D modelling suite.

### 13.2 Initial palette

| Token | Colour | Hex |
|---|---|---|
| Void Black | Primary background | `#080D16` |
| Deep Space | Secondary surface | `#142231` |
| Ion Cyan | Primary accent | `#39E6D0` |
| Plasma Violet | Secondary accent | `#9278FF` |
| Life Green | Positive/evolution accent | `#C6F36A` |
| Mist White | Primary text | `#EDF3F8` |

### 13.3 Visual rules

- Use crisp, readable desktop layouts.
- Use dark surfaces with restrained neon accents.
- Avoid excessive gradients, glow, blur, glass effects, and decorative clutter.
- Let the creatures and habitats provide expressive colour.
- Use clear information hierarchy and high text contrast.
- Provide a reduced-effects and reduced-motion option.
- Keep editing controls discoverable and keyboard-accessible.
- Design for common desktop resolutions and resizable windows.

### 13.4 Product UI is not a creature editor alone

The home experience must expose entity activity, habitats, memories, and the Life Engine. The creature editor is one major workflow, not the whole application identity.

---

## 14. Local-first technical architecture

### 14.1 Architecture decision

Use a **native local desktop application with a modular in-process architecture**. Do not build a website-first application, cloud backend, microservice system, or local HTTP-server architecture for the first release.

### 14.2 Proposed technology baseline

| Layer | Proposed technology | Notes |
|---|---|---|
| Desktop application and UI | Godot 4.x | Pin an exact stable release after M0.2 compatibility testing |
| Main application logic | GDScript | Native Godot application logic |
| 2D renderer | Godot 2D | Initial priority |
| 3D renderer | Godot 3D Compatibility renderer | Add after 2D and simulation foundations |
| Persistent database | SQLite | Local database; migration-controlled schema |
| Data/config format | JSON for portable configuration; SQLite for authoritative structured state | Validate imported data |
| Local assets | Application-managed user-data directory | No dependence on cloud file storage |
| Optional local model runtime | Embedded/local-process inference adapter | No network listener; model choice pending benchmark and license review |
| Packaging | Windows desktop installer | Preserve user data on normal upgrades/uninstall flow |
| Automated testing | Godot tests plus external test harness where necessary | Exact framework selected during technical spike |

Godot is the recommended baseline, not yet a validated build. M0.2 must verify Windows packaging, integrated-graphics support, database integration, local inference options, and performance before the exact engine/runtime versions are frozen.

### 14.3 Architecture modules

- Application Shell and Navigation.
- Creature Forge.
- Creature Identity and Configuration.
- Life Engine.
- Perception and World Events.
- Memory and Experience Store.
- Learning and Evolution.
- Goal and Planning Manager.
- Permission/Policy Engine.
- 2D World Simulation.
- 2D Renderer.
- 3D Renderer.
- Local Model Adapter.
- Storage and Backup Manager.
- Import/Export Manager.
- Resource and Performance Monitor.
- License/Entitlement Reader.

These modules should initially live in one desktop application codebase and communicate through defined internal interfaces. Do not split them into network services.

### 14.4 Local data directories

The installed program and user data must be separate. Proposed logical layout:

```text
BEAN-LYF/
  application/             # Installed application binaries
  user-data/
    database/              # SQLite database and migrations metadata
    creatures/             # Creature configuration and visual assets
    habitats/              # World definitions and assets
    models/                # Optional local models and manifests
    exports/               # User-created export packages
    backups/               # User backups and snapshots
    cache/                 # Rebuildable cache only
    logs/                  # Local application and audit logs
    settings/              # User settings
```

The actual Windows paths must follow platform conventions and be documented during implementation. Uninstall must not silently delete user-data. Users must be offered a clear preserve/delete choice.

---

## 15. Database design

SQLite is the initial authoritative store. The schema must be versioned and migrated with backups. JSON should not replace relational constraints for core ownership, identity, permissions, and lifecycle relationships.

### 15.1 Proposed logical tables

| Table | Purpose / key fields |
|---|---|
| `app_settings` | Local application preferences and configuration |
| `creatures` | `id`, `name`, `role`, `lifecycle_status`, `created_at`, `updated_at`, `schema_version` |
| `creature_identity` | `creature_id`, origin, description, creator-defined purpose |
| `creature_visuals` | `creature_id`, visual blueprint, animation profile, asset references |
| `creature_components` | `id`, `creature_id`, component type, transform, properties |
| `personality_profiles` | `creature_id`, configurable behavioural tendencies |
| `creature_goals` | `id`, `creature_id`, goal, priority, state, origin |
| `creature_capabilities` | `id`, `creature_id`, capability name, configuration, enabled state |
| `creature_permissions` | `id`, `creature_id`, action scope, allowed state, limits |
| `creature_memory` | `id`, `creature_id`, memory category, content, provenance, timestamp |
| `memory_embeddings` | Optional embedding data and memory reference; only if local semantic search is enabled |
| `experiences` | Events and outcomes relevant to a creature |
| `behaviour_state` | Current or checkpointed internal behavioural values |
| `evolution_events` | Versioned, inspectable changes and rollback metadata |
| `habitats` | World definitions, renderer mode, configuration and owner |
| `world_objects` | Objects, positions, capabilities, and world ownership |
| `world_state` | Authoritative simulation state/checkpoint references |
| `world_events` | Events generated inside a habitat |
| `creature_habitat_membership` | Creature/world assignment and per-world state reference |
| `relationships` | Explicit relationships between creature UUIDs |
| `communications` | Local entity interaction messages/events |
| `activity_events` | Auditable activity and action records |
| `permission_audit` | Proposed action, authorization result, reason, timestamp |
| `snapshots` | Restore points and snapshot metadata |
| `model_registry` | Local model path, version, source, license, hash, capabilities |
| `asset_registry` | Local assets, type, source, license, hash |
| `resource_metrics` | CPU, memory, inference duration, simulation workload samples |
| `license_entitlements` | Locally stored signed entitlement metadata, if required |

### 15.2 Data integrity requirements

- Use UUIDs for persistent entity and world identities.
- Enforce foreign keys and ownership relationships.
- Use transactions for state changes that must be atomic.
- Add indexes for owner, creature, world, timestamp, and memory-category lookups.
- Version all serialized blueprints and portable packages.
- Keep migrations ordered and reversible where technically possible.
- Back up before destructive migrations.
- Treat imports as untrusted input and validate every field.
- Keep secrets and payment credentials out of the database and application logs.

### 15.3 Portable creature package

Define a versioned `.lyfpack` export format. It should contain a manifest, creature blueprint, permitted assets, optional memory/history selected by the user, schema version, checksums, and provenance/license metadata.

The package must not contain executable scripts or autorun code. Import must validate size limits, paths, schema, asset types, and checksums. Users must be able to export a creature without exporting private memories unless they explicitly select them.

---

## 16. Local hardware and performance requirements

The following are **engineering targets to validate**, not verified compatibility claims.

### 16.1 Proposed baseline targets

| Resource | Minimum target | Recommended target |
|---|---|---|
| Operating system | Windows 11 64-bit initial support target | Current supported Windows 64-bit system |
| RAM | 8 GB | 16 GB or more |
| CPU | Modern 4-core CPU | Modern Ryzen 5 / Intel Core i5 class or better |
| GPU | Integrated graphics for 2D | Integrated or dedicated GPU; dedicated GPU improves 3D and optional inference |
| VRAM | No dedicated VRAM requirement for core 2D | Dedicated VRAM helpful, not mandatory for core product |
| Storage | SSD with space for app, saves, and optional assets | SSD with additional space for local models and world assets |
| Internet | Not required after installation for core functionality | Not required for core functionality |

Windows 10 support, if desired, is a separate compatibility decision and must be verified against the selected Godot version and packaging toolchain before being promised.

### 16.2 Performance targets for test planning

Initial targets to validate on a representative 8 GB RAM integrated-graphics system:

- Main UI and basic 2D habitat should remain responsive.
- 2D rendering target: 30 FPS or better at the defined baseline test resolution with a small test scene and a small number of active entities.
- Recommended hardware target: 60 FPS in the same or equivalent lightweight scene.
- Initial low-spec concurrency target: at least 3 active lightweight entities in one 2D habitat.
- Recommended-system concurrency target: at least 10 lightweight entities in a defined test habitat.
- Optional language-model inference must not block UI rendering or basic simulation.
- 3D performance must be measured separately and may require reduced resolution, effects, entity count, or quality settings.

These values are acceptance targets for benchmarking, not a guarantee that every computer will achieve them. M0.2 must define the exact benchmark scene, resolution, duration, and measurement method.

### 16.3 Resource-saving strategy

- Separate rendering frame rate from simulation decision frequency.
- Use event-driven and scheduled decision cycles rather than calling an LLM every frame.
- Use lightweight rules for routine behaviours.
- Queue optional model inference requests.
- Limit concurrent model requests and context size.
- Reduce simulation frequency for distant or inactive entities.
- Support sleep and pause states.
- Use level-of-detail and reduced-effects settings in 3D.
- Expose CPU, RAM, GPU, and inference usage where available.
- Prevent background activity from silently consuming resources after the app closes.

### 16.4 User's known development machine

The previously shared development machine is an RTX 5060 Ti 16 GB GPU, Ryzen 7 CPU, 32 GB RAM, and 1 TB storage. This is a useful development and benchmarking machine, but the product must not be designed only for that configuration. A lower-spec reference machine is required for honest compatibility testing.

---

## 17. Security, privacy, and autonomy boundaries

### 17.1 Security principle

**Entities are simulated autonomous agents, not trusted programs.** Their proposed actions are untrusted input and must be validated by the application.

### 17.2 Default-deny policy

Default permissions:

| Action | Default |
|---|---|
| Move within assigned habitat | Allow |
| Observe approved habitat objects | Allow |
| Interact with explicitly interactable habitat objects | Allow |
| Read own permitted memory | Allow |
| Write to own permitted memory | Allow within quotas |
| Change approved behavioural parameters | Allow within configured bounds |
| Communicate with another entity | Deny until interaction policy allows it |
| Read another entity's private memory | Deny |
| Change another entity's configuration | Deny |
| Change own permission profile | Deny |
| Access host file system | Deny |
| Execute shell/terminal commands | Deny |
| Execute arbitrary code or scripts | Deny |
| Install software or models | Deny |
| Access internet/network | Deny by default |
| Modify application security settings | Deny |
| Delete permanent identity or backups | Require creator action |

### 17.3 Policy enforcement

- All actions must be represented by a finite, documented action schema.
- The Policy Engine must validate action type, target, scope, quotas, entity state, and current permissions.
- The AI model must never issue raw operating-system commands.
- The AI model must never write directly to the database.
- Model output must be parsed and schema-validated before use.
- Invalid, ambiguous, oversized, or unauthorized actions must be rejected safely.
- Authorization decisions should be logged with a reason.
- A model prompt or memory record must never override the policy engine.

### 17.4 Emergency controls

Provide:

- Pause one creature.
- Pause one habitat.
- Pause all autonomous execution.
- Stop optional inference jobs.
- Stop simulation scheduling.
- Save a consistent state where possible.
- Emergency stop control accessible without navigating through multiple menus.

The emergency stop must be implemented outside the AI model and must not rely on model cooperation.

### 17.5 Privacy and network rules

- No telemetry by default.
- No analytics by default.
- No remote memory storage.
- No hidden network calls.
- Bind no network listener for normal application functionality.
- Optional online activity must be explicit, disclosed, and limited to a specific purpose such as download, payment, update, or license refresh.
- Log network activity locally when optional network features are used.
- Provide an offline mode that blocks nonessential outbound connections.
- Test core operation with Wi-Fi disabled and no network interface available where practical.

---

## 18. Commercial model and licensing

### 18.1 Core application

The preferred core business model is a paid download with a one-time license. The buyer must be able to use the core application and existing local creations without an ongoing subscription.

### 18.2 Founder / early plan

A founder or early-access offer may be a discounted one-time purchase with clearly defined included updates and benefits. Entitlements must be disclosed before purchase. Do not promise lifetime features or updates unless the terms explicitly support that promise.

### 18.3 Optional LYF+ subscription

A monthly or annual optional membership may provide separately defined benefits such as new asset packs, habitat packs, templates, themes, or other downloadable content. Core creature creation, local memories, existing habitats, and basic simulation must not be disabled when a subscription expires.

### 18.4 No-BEAN-server commercial approach

- Use a third-party storefront/payment provider for checkout where appropriate.
- Deliver signed license or entitlement files through the storefront or a user-initiated download.
- Keep license verification local and cryptographic where possible.
- Do not add a BEAN-hosted licensing API.
- Subscription renewals or new content downloads may require occasional third-party or storefront access; core offline functionality must remain available.
- Explain that a subscription is not guaranteed to renew offline without any entitlement refresh.
- Never require login to access locally saved creatures.

Pricing, payment provider, taxes, refund policy, regional distribution, and exact update entitlements remain commercial decisions and are not fixed by M0.1.

---

## 19. Installation, updates, backups, and portability

### 19.1 Installation

- Provide a signed Windows installer when release packaging is ready.
- Keep program binaries separate from user data.
- Do not require administrator rights unless installation location or a specific documented operation requires them.
- Do not install an always-running system service.
- Do not add startup persistence without explicit user opt-in.

### 19.2 Updates

- Updates should be user-initiated or clearly configurable.
- The app must disclose update source and version.
- Update installation must not delete or overwrite user data.
- Database migrations must back up data before destructive changes.
- The app must support importing/exporting user data across supported versions.

### 19.3 Backup and restore

- Provide manual backup and restore.
- Provide optional scheduled local backups only while the app is running and only when enabled.
- Include database, creature configs, habitat configs, and user-selected assets.
- Allow users to exclude private memories or selected creatures from an export.
- Verify backup integrity and provide a restore preview.

---

## 20. Quality, testing, and release gates

No milestone may be declared complete based only on a visual preview or a successful build.

### 20.1 Required test categories

- Unit tests for entity configuration, state transitions, and policy rules.
- Persistence tests across application restarts.
- Memory isolation tests between entities.
- Import/export compatibility and malicious-package validation tests.
- Model adapter failure and timeout tests.
- Offline operation tests.
- Resource-budget and concurrency tests.
- 2D/3D state consistency tests.
- Backup/restore and migration tests.
- Installer upgrade/uninstall data-preservation tests.
- UI tests for core workflows.
- Permission bypass and prompt-injection-resilience tests.

### 20.2 Required evidence for a milestone report

- Starting and ending Git SHAs, where a repository exists.
- Scope authorized and files changed.
- Database/schema migration status.
- Commands and tests actually executed.
- Test results, including failures and skipped tests.
- Screenshots or recordings for UI changes.
- Hardware, OS, resolution, and scene details for performance claims.
- Security findings and unresolved risks.
- Known limitations and incomplete requirements.
- Local preview/run instructions and actual verified launch result.
- Explicit statement of features not implemented.

### 20.3 Honest completion language

Do not claim “AI learning,” “autonomy,” “offline,” “low-spec support,” or “3D support” solely because a button or mock screen exists. Each claim must have a corresponding working implementation and test evidence.

---

## 21. Implementation roadmap

The roadmap is the owner-approved delivery sequence. M0.2 feasibility work is currently authorized and in progress. Full product implementation must not begin until the M0.2 exit gate is passed and the next milestone is authorized. The current publication authorization is limited to an accurate in-progress M0.2 branch and pull request; it does not authorize merging.

### M0.1 — Final product and development specification

**Scope:** Documentation and design decisions only.

Deliverables:
- Owner-locked product decisions.
- Product scope and non-goals.
- Functional requirements.
- Local-first architecture.
- AI Life Engine specification.
- Creature Forge specification.
- Data model proposal.
- Security and permission model.
- Hardware targets.
- Business model constraints.
- Milestone and test strategy.

**Exit gate:** Owner reviews and approves the specification. No code is required or authorized.

### M0.2 — Technical feasibility and benchmark plan

- Verify Godot version and Windows packaging options.
- Verify SQLite integration and migration strategy.
- Prototype performance tests only after explicit authorization.
- Benchmark 2D rendering on integrated graphics.
- Evaluate lightweight 3D compatibility renderer.
- Evaluate local model runtime options that do not require a network listener.
- Review model licenses and redistribution rights.
- Define a reference low-spec test machine.

**Exit gate:** Evidence-backed stack freeze and resource budget.

### M1 — Desktop foundation

- Native Windows application shell.
- Navigation and design system.
- Local settings and SQLite database.
- Data directory and backup conventions.
- No network listener or remote service dependency.

**Exit gate:** Application launches, saves settings locally, and works offline.

### M2 — Creature Forge

- Manual creature builder.
- Flexible component system.
- Creature blueprint and schema versioning.
- Natural-language description interpreter adapter.
- Editable generated blueprint.
- Local save/load and `.lyfpack` export/import.

**Exit gate:** Users can create and reopen original entities through both creation workflows, within declared capabilities.

### M3 — Life Engine foundation

- Entity lifecycle and state manager.
- Behaviour engine.
- Goals and priorities.
- Perception/event inputs.
- Action proposals and policy checks.
- Activity monitor.

**Exit gate:** An entity can execute tested autonomous behaviour without continuous user prompting and without a cloud service.

### M4 — Memory and learning

- Isolated memory store.
- Experience recording and retrieval.
- Behavioural adaptation.
- Memory inspection and deletion.
- Version history and rollback.

**Exit gate:** Memory persists across restarts and learning changes are measurable, inspectable, and reversible where supported.

### M5 — 2D habitats

- 2D world editor and habitat templates.
- Movement, navigation, objects, and interaction.
- World state and events.
- Performance mode and scheduler.

**Exit gate:** Entities act within 2D habitats and retain consistent state after restart.

### M6 — Local AI enhancement and autonomy expansion

- Optional local model runtime.
- Natural-language interpretation and flexible reasoning.
- Model resource queue and CPU/GPU fallback.
- Strict structured action output and policy validation.

**Exit gate:** Optional local AI functions work without remote inference or a network listener; application remains usable if the model is absent or fails.

### M7 — Multiple entities and social interaction

- Multiple entities in one habitat.
- Permissioned communication.
- Relationships and social memories.
- Resource budgets and scheduler fairness.

**Exit gate:** Multiple entities interact without memory leakage or permission bypass.

### M8 — Lightweight 3D environments

- 3D renderer and low-poly assets.
- Spatial interaction and basic physics.
- Shared simulation-state integration.
- Graphics quality settings.

**Exit gate:** 2D and 3D render the same authoritative simulation data without state divergence.

### M9 — Windows packaging and release candidate

- Installer and update process.
- License and entitlement handling.
- Data preservation.
- Security review.
- Offline verification.
- Hardware compatibility matrix.
- Documentation and support materials.

**Exit gate:** Release candidate passes defined functional, security, recovery, offline, and performance tests.

---

## 22. Initial acceptance criteria for the product

The first meaningful product release must satisfy all of the following:

1. It installs and launches as a Windows desktop application.
2. Core functionality runs without an internet connection.
3. No BEAN-hosted server or remote AI API is required.
4. The app does not require a local HTTP server for normal operation.
5. Users can create entities without choosing a fixed species.
6. Users can manually customize all visual and configuration fields supported by the release.
7. Users can use a description workflow when the selected local interpretation capability is installed or available.
8. Users can define the entity's purpose and role.
9. Entities have persistent identities and individually scoped data.
10. The Life Engine performs actual autonomous behaviours; it is not merely an animation loop or chat interface.
11. Routine behaviour works without a large language model.
12. Optional model output cannot bypass the Policy Engine.
13. Users can inspect activity and relevant memory records.
14. Users can pause and stop autonomous execution.
15. Local data survives application restart and normal application update.
16. Users can back up, restore, export, and import supported creations.
17. Core usage does not require a recurring subscription.
18. Performance claims are supported by tests on a declared low-spec reference system.
19. Unsupported capabilities and limitations are visible and accurately described.
20. No feature is labelled complete without implementation and verification evidence.

---

## 23. Repository documentation required before implementation

The private repository already exists at `https://github.com/jon0471-dot/BEAN-LYF.git`. Do not create a duplicate repository. The following documentation package is the required repository baseline and should be added or updated incrementally without deleting existing work:

- `README.md` — product overview, installation, local operation, and documentation map.
- `PRODUCT_VISION.md` — purpose, positioning, users, and product principles.
- `MASTER_PRODUCT_SPEC.md` — canonical product requirements derived from this document.
- `SYSTEM_ARCHITECTURE.md` — modules, data flow, local process boundaries, and dependencies.
- `CREATURE_FORGE_SPEC.md` — description workflow, manual editor, blueprint schema, and asset rules.
- `LIFE_ENGINE_SPEC.md` — perception, goals, planning, behaviour, memory, learning, and decision cycle.
- `WORLD_SIMULATION_SPEC.md` — shared world state, 2D/3D renderer contracts, and simulation rules.
- `DATABASE_DESIGN.md` — SQLite schema, constraints, indexes, migrations, and data ownership.
- `AUTONOMY_AND_SECURITY.md` — permissions, action schema, isolation, emergency controls, and privacy.
- `LOCAL_HARDWARE_GUIDE.md` — tested hardware tiers, model requirements, and performance configuration.
- `OFFLINE_AND_NETWORK_POLICY.md` — explicit network boundaries and offline test requirements.
- `INSTALLATION_AND_BACKUP.md` — Windows packaging, user-data preservation, backup, and restore.
- `LICENSE_AND_COMMERCIAL_MODEL.md` — core license, founder plan, optional subscription, and entitlement boundaries.
- `TESTING_STRATEGY.md` — test matrix, performance benchmarks, and release gates.
- `MILESTONE_ROADMAP.md` — authorized milestone plan and acceptance criteria.
- `AI_DEVELOPMENT_GUIDE.md` — mandatory instructions for coding agents.
- `DECISION_LOG.md` — owner decisions, rationale, dates, and superseded decisions.

### Mandatory AI development-agent rules

The future `AI_DEVELOPMENT_GUIDE.md` must instruct coding agents to:

- Read the product specification and applicable module documentation before changes.
- Implement only the milestone and scope explicitly authorized by the owner.
- Make minimal targeted changes and avoid unrelated refactoring or redesign.
- Preserve working functionality, saved user data, and existing configuration.
- Never introduce a BEAN server, cloud AI dependency, web server, telemetry, or network listener without explicit owner approval.
- Never add an external AI provider as a silent fallback.
- Never claim tests, previews, performance, offline operation, or security checks passed unless actually executed and verified.
- Never execute destructive migrations or delete user data without explicit approval and tested backups.
- Report changed files, commands, test evidence, failures, risks, and unimplemented items honestly.
- Do not create another repository. The owner has authorized publishing the existing M0.2 progress snapshot to `milestone/m0.2-feasibility-progress` and opening an unmerged pull request against `main`. Do not merge it. Any publication outside this specifically authorized M0.2 snapshot, and any deployment or public release, requires further owner authorization.

---

## 24. Open decisions intentionally deferred

The product direction is locked, but the following implementation/commercial details require evidence or a later owner decision:

1. Exact Godot 4.x patch version and export template.
2. Exact SQLite integration and migration tooling.
3. Whether the first text-to-blueprint interpreter uses a compact local language model, a custom parser, or a hybrid of both.
4. Exact local inference runtime and supported model formats.
5. Model selection, quantization, redistribution rights, and download process.
6. Exact minimum Windows version after compatibility testing.
7. Exact low-spec benchmark scene, resolution, and performance thresholds.
8. Whether the initial release includes any 3D mode or adds 3D after the first 2D release.
9. Exact entity-count targets by hardware tier.
10. Pricing, founder entitlement, subscription content, storefront, taxes, refunds, and update policy.
11. Installer signing and distribution method.
12. Whether optional voice features are included in the first release.

These open items do not change the locked product identity or the local-first/no-BEAN-server requirements.

---

## 25. M0.1 completion record

| Item | Status |
|---|---|
| Product name and positioning | Defined and owner-selected |
| Independent product boundary | Defined |
| Creature creation: text + manual | Locked |
| User-defined entity purpose | Locked |
| Windows first | Locked |
| Low-spec first | Locked |
| 2D and 3D product direction | Locked; 2D-first implementation sequence |
| Local-first operation | Locked |
| No BEAN-hosted servers | Locked |
| No mandatory cloud AI | Locked |
| AI Life Engine as core product | Defined |
| Architecture | Proposed; exact versions await M0.2 validation |
| Database design | Proposed |
| Security and permissions | Defined at specification level |
| Business model boundaries | Defined; prices and provider deferred |
| Roadmap and acceptance gates | Defined |
| M0.2 feasibility scripts/scenes/tests | In progress; limited prototype work only |
| Repository | Exists: `jon0471-dot/BEAN-LYF`; private repository selected by owner |
| Windows installation/deployment | Not verified; not authorized as a release |

### M0.1 status

**M0.1 specification baseline prepared and amended by owner decisions. M0.2 feasibility implementation is in progress; its gate has not passed.**

The current step is **M0.2 — Technical Feasibility and Benchmark Validation**. Its purpose is to validate the Windows desktop engine/toolchain, renderer, physics and animation foundations, SQLite integration, offline behaviour, packaging, and low-spec performance before production architecture is frozen. Current evidence and blockers are recorded in the M0.2 status amendment below.

The owner has authorized a narrowly scoped publication of existing M0.2 work to a dedicated branch and unmerged pull request. Do not merge the pull request or claim M0.2 complete. Full product implementation remains gated until M0.2 passes.

---

## Owner amendment — 28 November 2026 (v1.1)

This amendment is part of the authoritative specification. It supersedes conflicting authorization, repository, and project-status statements in version 1.0. All product decisions in the original specification remain in force unless explicitly amended here.

### A. Current repository and ownership target

- Canonical remote: `https://github.com/jon0471-dot/BEAN-LYF.git`
- Repository: `jon0471-dot/BEAN-LYF`
- Default/integration branch: `main`
- Visibility: private, as selected by the owner during repository creation.
- Repository initialization choices: README enabled, Godot `.gitignore`, no repository license selected.
- Do not create `Ebin0471/BEAN-LYF` or another duplicate. Earlier references to `Ebin0471` are superseded by the confirmed remote above.
- No open-source license is granted to this repository by default. Do not add an MIT or other root-project license unless the owner explicitly changes this decision. This does not waive the obligation to comply with licenses for Godot, libraries, addons, fonts, icons, audio, textures, models, or other third-party materials distributed with the product.

### B. Current AI development workflow

- **Arena Agent Mode is the owner's selected primary coding agent.** Do not instruct the owner to use Z.ai as the primary agent; the owner reports that Z.ai repeatedly crashes.
- Arena is authorized to inspect and work in its connected repository workspace, prepare code and documentation changes, run tests supported by that environment, commit to a dedicated milestone branch, push that branch, and open a pull request within the specific publication authorization below.
- Do not assume Arena's hosted sandbox is the owner's physical Windows PC. Native Windows export, integrated-GPU compatibility, hardware performance, offline network monitoring, and real-device graphics evidence must be verified on an actual Windows machine. Report sandbox-only tests as sandbox-only.

### C. M0.2 authorization and publication scope

The owner has authorized M0.2 technical feasibility work. M0.2 is **IN PROGRESS — GATE NOT PASSED**. This authorization covers feasibility tooling, minimal benchmark scenes, tests, technical investigation, reports, and reproducibility documentation. It does not authorize starting the full consumer application UI or claiming product-ready AI functionality before the M0.2 exit gate passes.

The owner has also authorized publication of the existing M0.2 progress snapshot to GitHub:

- Target remote: `https://github.com/jon0471-dot/BEAN-LYF.git`
- Confirmed baseline at the time of the M0.2 report: `d121556923224924f230a6452bf51f8e2f15e867`
- Intended branch: `milestone/m0.2-feasibility-progress`
- Target: open an **unmerged** pull request against `main`.
- Use a normal non-force push. Never rewrite history, reset away owner work, or merge the PR.
- Fetch and inspect current remote state before acting. If the branch already exists or the baseline has moved, reconcile safely; do not overwrite another change.
- Publish only relevant M0.2 work and its evidence. Do not include unrelated user changes, secrets, machine-specific paths, large generated binaries, caches, or private model files.
- The PR and README must state that M0.2 is still in progress and the gate has not passed.

### D. M0.2 evidence snapshot supplied by the owner

The following is the reported state at the time this amendment was prepared. It must be rechecked against the actual workspace and remote before publication; this amendment does not substitute for test logs or source evidence.

| Area | Reported result |
|---|---|
| Starting HEAD, current HEAD, and remote `main` | All reported as `d121556923224924f230a6452bf51f8e2f15e867` |
| Godot build | Custom headless Linux Godot 4.7.2 built from the official source tag; not an official release binary |
| Official binary/templates | Not downloaded and locally checksum-verified |
| Python feasibility tests | 6/6 passed, as reported |
| Godot headless assertions | 12/12 passed, as reported |
| Godot import warnings/errors | 10 fontconfig errors and 2 theme warnings reported from the stripped custom build |
| Windows export and clean launch | Not verified |
| Windows Compatibility renderer / graphical behaviour | Not verified; graphical validation blocked |
| Hardware performance | Not verified on representative Windows hardware |
| Offline monitoring | Not verified |
| SQLite binding and license acceptance | Research only; not verified/accepted |
| Screenshots | Not available or verified |
| Commit, push, pull request | None had been made at the time of the report |

Do not promote any blocked item to “passed” without new evidence. The exact test commands, logs, source tag/commit, local build provenance, and checksums belong in the M0.2 continuation report.

### E. Quality interpretation

The owner's instruction to build “everything from scratch” and deliver the best possible physics, animation, reliability, and functionality means a high engineering bar, not a promise of literally zero defects. Use measurable gates: no known P0/P1 defects at release gates, no failing required tests, no known data-loss defects, no unauthorized action bypass, reproducible Windows builds, and transparent disclosure of remaining limitations. Legal, security, privacy, software-license, and platform requirements remain mandatory engineering constraints.

### F. Current status

- Product definition: owner-locked.
- M0.1 specification: amended to v1.1.
- Repository: exists at `jon0471-dot/BEAN-LYF`.
- Primary coding agent: Arena Agent Mode.
- M0.2: **IN PROGRESS — GATE NOT PASSED**.
- M0.2 publication: authorized as an unmerged branch/PR snapshot.
- Production application implementation: not yet authorized by the M0.2 gate.
- Merge to `main`, public release, deployment, purchases, and paid services: not authorized by this amendment.

