# Foundation Phase 1 — canonical domain and persistence contracts

Status: v1 boundary inventory and first contract-hardening milestone. This is **not**
M5.2.3 guest acceptance, a distributed transaction, or completion of the full
Life Engine. Source of truth is the implementations listed below; future modules
must respect these interfaces rather than introduce a second physical owner.

## Architecture inventory / dependency map

```text
Godot app/main.gd (orchestrates, UI; not a new storage authority)
  ├─ creature/approval_journal.gd + approval_recovery.gd (intent, step markers)
  ├─ creature/imagination_draft_store.gd (draft revisions/history)
  ├─ creature/creature_catalog.gd + data/{life,env}_store.gd (physical records)
  ├─ life/{life_core,simulation_engine,creature_life_systems}.gd (simulation)
  │    └─ render/renderer.gd consumes state; never authoritatively saves it
  └─ ai/creature_brain_client.gd (durable event outbox)
       └─ ai/riishe_chat_client.gd (authenticated loopback RPC; optional)
            └─ bean_ai/system.py → creature_platform.py (SQLite cognitive store)
                 └─ optional inference/provider adapters (not required for life)
```

Godot simulation must accept validated profile and habitat inputs and return
bounded state transitions/events without a renderer, model, cloud or local HTTP
server. `simulation_engine.gd` provides this today. Renderer and optional AI
consume observations, not direct write access to the canonical physical store.

| Domain | Authoritative writer | Existing storage/consumer | Recovery boundary |
|---|---|---|---|
| Creature UUID, profile revision, needs, development, habitat, placement | Godot Life Core and its file stores | `creature_catalog.gd`, `life_store.gd`, `env_store.gd`; Python sees snapshots only | Validate revision/digest; never regenerate UUID to hide conflict |
| Draft and approval intent | Godot draft store and approval journal | revisioned draft, intent, claim and step files | preserve malformed evidence, replay only verified steps |
| Outbox event identity and sequence | Godot client | per-creature local durable outbox → Python RPC | replay same UUID/payload/sequence until verified receipt and durable ack |
| Cognitive memories, knowledge, skills, tasks, event history | Python creature platform | installation-scoped SQLite WAL; Godot may query | idempotent receipt transaction; no physical-state write authority |
| Behaviours/actions | Godot local simulation/policy | renderer observes; optional AI may propose | validate permissions and bound actions; offline fallback |

### Highest-risk existing boundaries (inventory, not claimed repaired)

1. Studio approval spans draft, catalog, habitat, life profile, journal, outbox
   and receiver: no distributed atomic commit. Partial writes/recovery can leave
   divergent stores. The journal records explicit progress; M5.2.3 OS crash and
   durable-ack gates remain **IN PROGRESS**.
2. A loopback socket, connection file or cached client token is not proof of an
   acknowledged event. The receiver row/receipt must precede journal
   `ACKNOWLEDGED`, and durable outbox cleanup precedes `COMPLETED`.
3. Schema/version drift can reinterpret data without changing a record path.
   Python previously accepted JSON `true` as integer contract/schema version
   `1` (Python `True == 1`); the milestone below closes that boundary. Migration,
   corruption handling and cross-store restore remain separate work.
4. Deletion/export and backup/restore must preserve reference integrity across
   independent stores; no global atomicity or Windows power-loss guarantee is
   asserted by a passing unit test. See `docs/SQLITE_EVALUATION.md` before any
   storage replacement.

## Versioned interface specifications (v1)

- **Identity reference:** `{contract: "bean.creature.identity",
  schema_version: 1, creature_id: canonical lowercase UUID,
  profile_schema: 3, life_revision: nonnegative integer, name: text,
  description: text}`. Godot owns the UUID and revision. Python rejects stale
  revisions and different physical digests at the same revision. Name and
  description are descriptive observations, not an alternative physical owner.
- **Event envelope:** `{schema_version: 1, event_id: canonical lowercase UUID,
  sequence: positive per-creature integer, creature_id: canonical lowercase UUID,
  kind: registered kind, payload: JSON object}`. Max serialized event size
  65,536 bytes. RPC parameters carry `contract_version: 1`. Exact field sets
  are checked. Wire-decoded finite integral floats are normalized in the event
  and snapshot identity for Godot interoperability; booleans are never versions
  or sequence numbers. Unsupported schema, missing identity and sequence gaps
  fail closed; equal event UUID plus different canonical content is a conflict.
- **Receipt:** Python atomically commits cognitive document, cursor and receipt
  row in one SQLite transaction; duplicates with the same digest replay the
  stored receipt. Godot must check returned event UUID, sequence and success,
  durably record approval callback, then rewrite the outbox; failure keeps
  retryable evidence. SQLite durability depends on filesystem/device honoring
  sync requests. It does not atomically commit Godot's separate files.
- **Physical observation:** snapshot payload contains identity and `physical`
  (`needs`, `development`, `habitat_id`, optional simulation/goals). Python
  stores only revision and digest cursors, not a second canonical profile.
- **Persistence interfaces (existing):** Godot revisioned `load`/`save` and
  journal `load_intent`/`mark_delivery`/step transitions require explicit
  validation and error returns; receiver `apply_event` is transactional and
  idempotent. Future adapters must provide bounded read, validated expected
  revision, durable write result and explicit corrupt/unsupported distinction.
  No new generic persistence layer is introduced in this milestone.
- **AI adapter interface:** optional proposal input is validated identity,
  observation and bounded query; output is a proposed action from the finite
  safe action set. Godot policy decides execution with user permission and
  audit trail; adapters cannot call host commands, write arbitrary paths or
  modify executable code. If unavailable, the deterministic simulation remains
  active. Existing Python deterministic decision is not an LLM dependency.
- **Errors/recovery:** distinguish invalid schema/UUID, stale revision,
  conflicting digest, unavailable transport and uncertain receipt. Never
  acknowledge on socket connectivity alone; preserve draft/intent/outbox and
  retry the same event ID when receipt is unknown. Do not silently regenerate
  identity or claim power-loss recovery without a guest acceptance result.

## ADR-001: one physical owner, one cognitive owner

Decision: keep Godot authoritative for physical state and Python authoritative
only for cognitive records. Share versioned observations with stable UUIDs.
Reason: independent stores cannot supply an implicit distributed transaction;
keeping physical writes in one domain prevents two competing life profiles.
Consequence: optional Python cannot autonomously alter habitat/needs; such
changes require a validated Godot action. This documents existing boundaries.

## ADR-002: strict version types at the Python boundary

Decision: accept integer schema/contract versions (and wire-decoded finite
integral floats in event/snapshot identity only), reject JSON booleans even
though Python compares `True == 1`. No version bump or silent migration.
Reason: a malformed cross-language envelope must not create a durable receipt
or masquerade as a supported contract. Tests inject malformed versions before
storage and prove the same event can be retried unchanged afterward.
Consequence: existing valid integer/Godot float interoperability remains; an
invalid message fails closed with no brain/receipt write. This milestone does
not certify guest crash recovery, restore, export, Windows or Godot parsing.
