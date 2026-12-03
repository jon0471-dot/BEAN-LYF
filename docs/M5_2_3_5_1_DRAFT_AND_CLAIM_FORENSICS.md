# M5.2.3.5.1 — Studio draft and claim lifecycle forensic investigation

Status: **IN PROGRESS; NO production repair made.** Approval-intent durability gate is OPEN.

## Provenance and limitation

The prior failing guest run `47043301909` reported operation
`440f7a19-6e34-450f-bccf-0e6e72b8f359`, draft
`b9131b19-5e2b-4b90-82b8-54ca314c61fa` revision 1, and an intact intent
and claim owner before/after reboot. Recovery reported `Studio draft is missing
or unreadable before reconciliation: Draft snapshot is malformed and was not
changed.` The previous disposable overlay was removed by the existing Actions
cleanup and was never uploaded (correctly); its exact bytes **cannot be
recovered or re-inspected**. A new invocation of the same fixture will allocate
a new operation UUID and a fresh overlay. Do not mislabel it as the original
operation or claim evidence. Prior failure is not converted into a pass.

New `draft_forensics` manual mode is restricted to the same `intent_persisted`
checkpoint, one fresh disposable overlay, QEMU SIGKILL, same-overlay reboot,
read-only pre/post inspection, **no reconciliation**, standard hosted runner
and existing actor/branch/confirmation gate. The Godot checkpoint marker records
the runtime `ProjectSettings.globalize_path(drafts.directory)`; Python verifies
that exact runtime directory belongs to the isolated guest fixture. All files
inside the affected draft ID folder and same-ID siblings are enumerated with
bounded raw base64 bytes, SHA-256, sizes, times, inode, blocks and mode. Python
records precise JSON parser error, schema/identity/prompt/blueprint/history
structure and immutable intent comparison. The separate Godot-only probe uses
`_read_snapshot()` for blueprint/history validation and `list_pending()` for
read-only claim enumeration, without Main. Raw claim tokens are never exported.
Only bounded private Actions artifacts contain raw draft/intent bytes; notices
omit raw bytes and prompt. Pre-crash observation does not sync application data.

## Source-level claim analysis (runtime confirmation pending)

`approval_recovery.gd:resume()` first takes the draft operation claim
`<draft_id>_<revision>.claim`. On an existing creature revision it also takes
`<creature_id>_00000000000000000000.claim` to serialize cross-draft updates.
That latter claim has **no matching approval intent by design**.
`approval_journal.gd:list_pending()` currently reports *every* `.claim` without
matching `.json` as `Approval claim exists without committed intent`, including
this creature-level claim. It makes no owner-liveness distinction. Main calls
`list_pending()` at startup and appends this error to `approval_recovery_error`,
then continues with other pending intents. A valid old-owner claim can be
reclaimed under a `.reclaim` guard: the old directory becomes `.stale.<uuid>`,
a new owner is published, and on successful acknowledgement Main calls
`release_creature_claim()`; `_release_owner_dir()` renames the published claim
to `.released.<uuid>` before cleanup. `_block()` also attempts claim release.
Thus an initial warning could disappear on a subsequent fresh Main observation
because the published creature claim was legitimately retired. This is a
**source-supported hypothesis**, not yet proof of which transition occurred in
the failed run. It is also possible to leave stale/released evidence; no
blanket revision-zero suppression is justified. The new process-level diagnostic
captures read-only `list_pending()` and claim-owner metadata immediately before
and after Main in each old-habitat reconciliation observation. It excludes raw
ownership tokens and leaves validation unchanged.

## Evidence table and decision

Await the new hosted forensic run before filling exact pre/post paths, sizes,
hashes, JSON errors and Godot validation outcomes. In particular, draft data
loss consistent with missing durable file/parent sync is a hypothesis suggested
by `_write`-equivalent draft `store_string`/`flush`/close/rename (Godot 4.7.2
`flush` is buffered `fflush`); it is **not established** until the raw pre/post
comparison. Neither a valid intent nor a passing local fault test proves the
draft survived. The earlier process-matrix failure remains a failure.

No production recovery behavior, schema, identities, validation or state
transitions were changed in this investigation. Separate cause-specific repairs
are required before three fresh reconciling first-stage trials. The nine guest
checkpoints, cross-draft/claim/offline-ack guest scenarios, isolated storage
loss and physical power loss remain untested/blocked as previously recorded.
M5.2.3 remains IN PROGRESS. M5.3 must not start.
