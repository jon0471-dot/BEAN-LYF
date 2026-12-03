# M5.2.3.5.2 — targeted draft publication and claim namespace

Status: **IN PROGRESS; guest acceptance NOT established.** This repair follows
the controlled zero-byte Studio draft reproduction and the separately observed
false creature-claim orphan warning in `M5_2_3_5_1_DRAFT_AND_CLAIM_FORENSICS.md`.
Historical failures remain failures.

## Publication boundary

`imagination_draft_store.gd` validates the candidate with the existing typed
blueprint validator, refuses a malformed latest revision or interrupted temp,
and writes only to a fresh unique same-directory temporary. A separate
`--publish-draft` operation in `tools/m523_durable_intent.py` checks closed
bytes, SHA-256, draft ID, revision, JSON schema and history; it has no approval
operation-ID requirement. After explicit file `fsync`, POSIX publication uses
an atomic no-replace hard-link name followed by removal of its temporary name;
Windows uses `MoveFileExW` WRITE_THROUGH **without** REPLACE_EXISTING. POSIX
fsync of the parent and ancestor directories precedes exact installed-byte
verification. The Godot store additionally validates the installed snapshot
through `_read_snapshot` before pruning older revisions. Errors preserve the
original and interrupted temporaries; no damaged authoritative revision is
interpreted as absence. A filesystem that cannot atomically hard-link fails
closed rather than overwriting an unrelated revision.

On Linux `os.fsync` syncs file data and directories. On Windows Python
`os.fsync` invokes CRT `_commit`/FlushFileBuffers; MoveFileExW WRITE_THROUGH
has no demonstrated parent-directory fsync-equivalent guarantee. Neither
platform claim covers physical power loss or isolated device failure.

## Claim namespace

Draft-operation claims retain `<draft_id>_<revision>.claim`. Canonical-creature
serialization claims use `<creature_id>_00000000000000000000.creature.claim`.
Only this explicit namespace is exempt from the missing approval-intent check,
and only when the owner record and process identity are verifiable (live or
stale). Unknown and malformed owners remain repair-required. Legacy
`<id>_00000000000000000000.claim` records remain ambiguous and block creature
claim acquisition rather than being silently recast as locks. Both stale and
released owner archives are retained; an interrupted `.reclaim` guard still
requires attention. Recovery acquires `claim_creature()` explicitly, and Main
continues to release via `release_creature_claim()`; no `recovery_error` was
removed from comparisons.

Deterministic Python draft publication fault boundaries and Godot draft/claim
checks are separate from real QEMU kills. The existing independent-process
claim contention harness adds a creature-namespace two-reclaimer race.

## Outstanding acceptance

Record actual CI and guest run IDs/results below once available. First run
repository Python, Godot 4.7.2 and Windows/Pester regressions. Then a fresh
forensic-only `draft_forensics` QEMU interruption must show the repaired draft
survives. **Only then** run three independent `intent_verify` first-checkpoint
SIGKILL/reboot/two-recovery trials; do not attempt the other eight guest
checkpoints until all three pass. The complete nine-checkpoint guest matrix,
guest cross-draft, guest claim/reclaimer and guest offline-ack interruptions
remain separate. Isolated storage loss and physical power loss are
BLOCKED/UNTESTED. M5.2.3 is IN PROGRESS; M5.3 must not start.
