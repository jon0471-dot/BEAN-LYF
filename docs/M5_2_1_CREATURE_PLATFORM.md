# M5.2.1 — one persistent creature platform

## Ownership and trust boundary

- **Godot Life Core is the sole authority for physical/embodied state**: blueprint identity and presentation; the schema-3 Life Core profile; needs, habitat/simulation, development, local action execution, and owner-visible physical/action audit. A profile save is an independent local SQLite/snapshot operation and does not depend on Python.
- **The authenticated Python service owns the cognitive mirror**: private owner-approved knowledge, its linked semantic memory, owner-taught skill records and owner-rated practice, and a compact action-event ledger. Its SQLite/WAL database shares the configured platform database path but uses separate tables. It does not rewrite Godot profiles or Forge data.
- Python stores only a revision and digest for the last accepted physical Life Core snapshot. It does not own, synthesize, or claim a second canonical physical state. Godot remains the source for resolving cognitive context and executing every action.
- The Python endpoint is registered in `LocalAIPlatform.start_rpc` and is reachable only through the existing `127.0.0.1` authenticated bearer-token RPC (`/rpc`). It does not add a public listener or independent unauthenticated API. The service installation's persistent owner scope is separate from each creature UUID; records and event sequences are keyed by both.
- Consent for adding knowledge and owner-rated practice is represented explicitly in each versioned event; the RPC bearer token is the local service credential, not a substitute for these per-operation confirmations. Unsafe or unknown capabilities are denied, even if `owner_approved` is set. Only the existing bounded Godot `SAFE_ACTIONS` can execute, and only Godot executes them.

## Versioned shared identity and event contract

Canonical identity is `bean.creature.identity` schema 1:

```json
{
  "contract": "bean.creature.identity",
  "schema_version": 1,
  "creature_id": "lowercase UUID",
  "profile_schema": 3,
  "life_revision": 7,
  "name": "Fern",
  "description": "A creature"
}
```

`creature_id` is the existing Forge/Life Core UUID—not a service-generated second identity. Snapshot envelopes contain that identity plus a bounded JSON observation with `needs`, `development`, and `habitat_id`. Cognitive events use schema 1 and exactly the fields `schema_version`, `event_id`, `sequence`, `creature_id`, `kind`, and `payload`. The supported kinds are `life.snapshot`, `knowledge.add`, `knowledge.forget`, `skill.lesson`, `skill.practice`, `task.propose`, and `task.result`. Godot rejects a malformed/corrupt local outbox without overwriting it; Python rejects unsupported schemas, identity mismatches, malformed UUIDs, stale Life Core revisions, gaps, reused IDs with different content, and unconsented writes.

## Retry, duplicate replay, and recovery

Godot stores an outbox per creature under `user://ai/creature-outbox/<uuid>.json`. The stable event ID and contiguous per-creature sequence are written to disk before network I/O. The exact head event is retried until the authenticated Python endpoint acknowledges its event ID and sequence. Only after acknowledgement is that event removed. If the process stops after Python commits but before Godot removes the event, replay returns the original acknowledgement without applying it again. A later sequence cannot leap over a missing one. A normal local service outage leaves Life Core writes intact and the cognitive event queued; selecting a creature, care/cognitive actions, or **Retry authenticated brain sync** attempts recovery.

There is **no cross-database transaction**. The Godot local profile save and Python SQLite transaction are separate durable commits, joined by the outbox/ack protocol. A failed Python write leaves a retryable event; a failed Godot save prevents the UI from sending the corresponding update. SQLite WAL/transactions protect the service-side event and brain update as one local commit. Recovery is event replay and revision/hash reconciliation, not a claim of distributed atomicity.

## Cognitive cycle and permissions

When available, Godot sends the current versioned Life Core context to `creature.brain.decide`; Python checks creature identity and stored Life Core revision and returns a deterministic need-based policy, creature-scoped memory matches, and explicit stages. No language model is called or claimed. Godot independently executes the existing bounded `CreatureBrain.cycle` through the local safe-action catalog. The resulting task proposal and confirmed local result are queued to Python as audit events. Unknown capabilities remain denied; remote Python cannot invoke tools, scripts, filesystem operations, or mutate Life Core. When Python is unavailable the existing local deterministic Life Core cycle continues; the UI labels the state offline and preserves its outbox.

## RPC surface

All calls include `contract_version: 1`:

- `creature.status`
- `creature.sync.apply`
- `creature.brain.get`, `creature.brain.decide`
- `creature.memories.search`
- `creature.knowledge.add`, `creature.knowledge.forget`
- `creature.training.create`, `creature.training.practice`, `creature.skills.list`
- `creature.action.request`, `creature.action.result`, `creature.activity.list`

Mutation-specific RPCs use the same event envelope and validation path as `creature.sync.apply`; they are not alternate storage or authorization paths.

## Existing data and Forge/archive representations

Forge and the typed archive remain Godot-owned. M5.2.1 does not replace or redraw the renderer or migrate/duplicate the Forge blueprint. The shared UUID is preserved. Cognitive writes update the existing Godot schema-3 Life Core representation and are mirrored as ordered Python events. A creature with pre-existing local cognitive records is **not silently backfilled** into the Python database: the service mirror becomes complete for new operations after the first authenticated snapshot/event stream. The local profile remains readable and authoritative if Python is unavailable. Existing same-ID records should be reconciled by an explicit migration/reconciliation tool before relying on Python's mirror as a complete historical archive.

## Verification

Run the Python suite with `python -m unittest discover -s tests -v`. The focused `tests/test_creature_rpc.py` starts the production `LocalAIPlatform`/authenticated loopback server and checks unauthenticated denial, identity/version validation, event idempotency, replay, per-creature isolation, stale revisions, knowledge recall, denied unsafe action requests, and sequence gaps. `tests/test_ai_platform.py` exercises SQLite restart, memory/knowledge/skills persistence, stale context rejection, permission checks, and duplicate-event recovery.

Godot UI parser/runtime verification must use the official Godot 4.7.2 CI runner when the engine is unavailable locally. A Python RPC test is not evidence that the Godot scene/client executed in an engine. No LLM inference is needed for this milestone.
