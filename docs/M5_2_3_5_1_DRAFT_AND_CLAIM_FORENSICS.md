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
The process-level run at commit `72eb278`, run `47049732621`, confirms this
lifecycle in a new reproduction (not in the already-discarded prior overlay).
The first observation **before Main** saw a canonical creature claim named
`8a8940d5-7963-468c-bdbc-0fcbd88b0ce9_00000000000000000000.claim`,
157-byte valid owner metadata (SHA-256
`560f3fe04584e928f8d4fd808abf75dde509f9a518668199e0a28d0dea5be750`),
PID 4962, identity `c42ccfb8-d6bc-4132-bea1-a41141ee7be0:15249`, ownership
token **present**, owner status **stale**. `list_pending()` reported exactly
the orphan warning and the pending draft operation. Its draft-operation claim
was also a 157-byte stale-owner record. **After Main**, neither canonical claim
remained: both had been atomically renamed to `.claim.stale.<uuid>` directories
with the same owner hashes, and `list_pending()` was empty. Before and after
Main on the second observation, only these stale-archive directories remained
and `list_pending()` was empty. The first Main had already recorded its early
warning in `approval_recovery_error` even though its recovery later reclaimed
and released the claim; the second Main did not record it. This is **not** an
invalid or empty owner record and the original owner PID was not live. The
surviving archived owner records exclude accidental deletion of this evidence.
Source inspection identifies the path through `_recover_reclaimer()`,
`claim()`'s rename to `.stale.<uuid>`, `_publish_owner()`, and
`release_creature_claim()`/`_release_owner_dir()`; the bounded observation
proves canonical-to-stale transition, not the exact intermediate timing of the
new owner's publication or release. The run remains a **process-matrix failure**
because first and second `recovery_error` values differed. No blanket
revision-zero suppression is justified. Probe output excludes raw tokens.

## Evidence table and decision

Manual run `47052729060` on a new overlay (commit `36e0ce5`) completed
forensic-only mode with no recovery; private artifact
`m52351-first-intent-47052729060` (ID `15694324527`) contains the bounded
raw-base64 JSON evidence. Artifact download from this sandbox failed with an
Actions blob-storage EOF; the following values are from bounded check-run
annotations, **not an independent review of the raw artifact**. The prior
failing operation remains inaccessible.

Runtime-resolved directory (from Godot checkpoint marker):
`/var/tmp/m523_vm_intent_persisted/data/BEAN LYF/m523_matrix_vm_intent_persisted/drafts`.
Affected file (the only entry inside this draft identity folder; no `.tmp` or
backup listed):
`/var/tmp/m523_vm_intent_persisted/data/BEAN LYF/m523_matrix_vm_intent_persisted/drafts/b9131b19-5e2b-4b90-82b8-54ca314c61fa/draft_00000000000000000001.json`.

| Same overlay | Size | SHA-256 | inode, blocks, mtime ns | Structure and Godot validation |
| --- | ---: | --- | --- | --- |
| Pre-crash | 8201 | `75ad807bdc2750801a2b9cbc313e050c4d7c4bce9006c8d050011898bee86e20` | 267867, 24, 1796282496717275073 | JSON valid, schema 1, revision 1, base creature revision -1, approved ID empty, history array empty; `_read_snapshot` validation passed |
| Post-reboot, before recovery | 8201 | same | same | JSON valid; `_read_snapshot` validation passed |

The draft blueprint ID was `5ee5e180-931d-40ef-8caa-99e2958885e3`
(canonical Python digest `aef9b4b7502a7007396295284c5d50d7aa390a2a1590c2818fa90808f9fbd4a8`).
The immutable intent's blueprint ID/creature ID was
`b9e92ce0-d615-40bd-bef0-b394fe69ef04`, and its verified
`blueprint_json` SHA-256 was
`f9e443c518b7f9fabed0e95d0f7db3805600bb29a136f1c9ef8c4505e9498408`.
The separate original draft identity is expected for a new creature; the
approval snapshot names the approved creature. The same approval operation ID
`24bb8c51-056f-4a49-b315-83296a53cc44` and event ID
`5633a712-3c23-4a31-8876-ef70530ea1b9` correlated intent and marker.
The 157-byte claim owner SHA-256
`9793a6fa56c4ec18f6e117d08c8abc4204830da4fa8920cda196800ffe5aa8cd`
was unchanged; PID 1159 and process identity
`c0ed5fba-0d9b-4cca-a9c0-50b16a034e53:13755`, token present,
owner status live before QEMU kill and stale after same-overlay reboot.
Guest filesystem was ext4 `/dev/vda1` with `commit=30`.

**Checkpoint qualification:** the read-only TCG probes in that run lasted long
enough for the fixture's original 30-second owner delay to expire. The intent
advanced from complete `PREPARED` (18095 bytes, SHA-256
`9dca7b6c9ee68347c130897a1632d8e729dba4c0e116014cafe565f69204f627`)
to complete `APPLYING` (18175 bytes, SHA-256
`af655e3c0105dab9ac4c6be3708989c5d8a89fac185127709a9455a66f060275`)
before QEMU was killed. Consequently this is a valid same-overlay read-only
draft observation, but **not a controlled kill exactly at the first checkpoint**.
A test-only longer pause is needed for a properly bounded repetition.

Draft data loss consistent with the draft's buffered `store_string`/`flush`/
close/rename without explicit file and parent-directory sync is a plausible
hypothesis, **not established** by this surviving-draft trial. The original
malformed snapshot bytes are irretrievable from the deleted overlay. Neither
the valid draft here nor a local fault test closes the original failure. The
process-matrix warning remains a failure.

No production recovery behavior, schema, identities, validation or state
transitions were changed in this investigation. Separate cause-specific repairs
are required before three fresh reconciling first-stage trials. The nine guest
checkpoints, cross-draft/claim/offline-ack guest scenarios, isolated storage
loss and physical power loss remain untested/blocked as previously recorded.
M5.2.3 remains IN PROGRESS. M5.3 must not start.
