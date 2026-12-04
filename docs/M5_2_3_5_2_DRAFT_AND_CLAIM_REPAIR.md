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

Local Python discovery: **144 tests run, 140 passed, four skipped** (including five
new draft helper cases); `git diff --check` passed. Official push run
[47079540881](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/47079540881)
at `786eccb` passed Windows/Pester/Python and official Godot 4.7.2, including
the existing process-level nine-checkpoint matrix, claim contention and
second-crash checks. Those **process SIGKILL** successes are not guest passes.
Earlier push runs `47075277951`, `47075725106`, `47076180256`,
`47076617096`, `47077100467`, `47077590847`, `47078372613` and
`47078959708` exposed and retained distinct Godot failures during the targeted
integration (draft history metadata, expected malformed test diagnostics, and
second-crash transient RPC liveness). They are not retrospectively passes.
No `recovery_error` was excluded from persisted-state comparisons.

Forensic-only manual run
[47080459920](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/47080459920)
at `786eccb` used a fresh overlay, actual QEMU SIGKILL and same-overlay
reboot, with read-only pre/post inspection before Main or recovery. The
runtime-resolved draft file
`/var/tmp/m523_vm_intent_persisted/data/BEAN LYF/m523_matrix_vm_intent_persisted/drafts/b9131b19-5e2b-4b90-82b8-54ca314c61fa/draft_00000000000000000001.json`
was **8,201 bytes on both boots**, identical SHA-256
`58ac4a73eccb832da0a7382c9af113a2d7fbd9c367413d4148efda6723e20af3`,
24 filesystem blocks, valid revision 1 in Godot's `_read_snapshot()` on each
boot. The approval intent remained valid `PREPARED`, 18,095 bytes, SHA-256
`eee410c31a23adbceacc0694c7d307f2559cda145b60ffa7ae1ea217f7468e0d`,
operation `ee18e03d-c143-4e48-9cd5-441da26dc363` and stable
creature/event IDs. The owner metadata remained 157 bytes, SHA-256
`e02354f14e42eda52d5f6af2b88ce9f8188c600e5d12b6b89f7a667398d4e35e`,
live before and stale after reboot. Bounded raw evidence is in the private
artifact `m52351-first-intent-47080459920` (ID `15709545269`); the artifact
endpoint was not independently downloaded in this sandbox. This is one
**surviving draft**, not three recovery passes.

The subsequent required manual
[47086553084](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/47086553084)
`intent_verify` **FAILED ON TRIAL 1**, before any other first-stage trial could
be counted. Read-only pre/post intent metadata was valid and byte-identical
(`PREPARED`, 18,095 bytes, SHA-256
`7eeac62c3652ff4182e6cbafd9110908f61f13eb03877dc59df75068181185a7`,
operation `01851116-d277-472c-b374-0a84543cc54c`). Both reconciliation
processes failed to reach `COMPLETED`: the first reported `SYNC_PENDING`,
`DELIVERY_ATTEMPTED`, empty `recovery_error`, `rpc_connected=true` and one
pending outbox event; there was no persistent-store difference in the bounded
`changed={}` report. No SQLite/acknowledgement acceptance can be inferred.
This is a distinct remote delivery/acknowledgement gate, not evidence that
the draft or claim repair failed. Diagnose the pending RPC/ack cause before a
new three-trial campaign; do not claim the gate closed.

**Do not attempt** the other eight guest checkpoints until all three fresh
first-checkpoint SIGKILL/reboot/two-recovery trials pass. The complete
nine-checkpoint guest matrix, guest cross-draft, guest claim/reclaimer and
guest offline-ack interruptions remain separate UNTESTED requirements.
Isolated storage loss and physical power loss are BLOCKED/UNTESTED.
M5.2.3 is IN PROGRESS; M5.3 must not start.
