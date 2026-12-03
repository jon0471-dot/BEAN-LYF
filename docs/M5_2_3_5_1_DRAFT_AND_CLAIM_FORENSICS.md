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

A **controlled** repetition at commit `d4885f7`, manual run `47057989578`,
used a 180-second test-only checkpoint delay to keep the live owner paused while
read-only inspections ran. QEMU was SIGKILLed at `intent_persisted`; the same
overlay was rebooted and inspected **before** any Main or recovery run. The
manual job passed its forensic-only capture, **not approval recovery**. Private
bounded raw-base64 artifact: `m52351-first-intent-47057989578`, artifact ID
`15698465738` (44,221 bytes compressed). The Actions blob endpoint again
returned EOF to this sandbox; exact raw bytes are preserved in that private
artifact, not reproduced in Git or asserted independently reviewed here.

Runtime-resolved draft directory and snapshot path match the first table above.
The only affected-draft file was `draft_00000000000000000001.json`; no draft
`.tmp`, backup or additional revision was listed. Both observations were on
ext4 `/dev/vda1` mounted with `commit=30`:

| First-checkpoint observation | Snapshot bytes | SHA-256 | inode / blocks / mtime ns / mode | JSON and validation |
| --- | ---: | --- | --- | --- |
| Live owner, pre-QEMU-kill | 8201 | `19a73a77474eb55419bb22d2fa17e649f011d89b3ffecfce9d3b4a5388ef4106` | 524317 / 24 / 1796284884513021666 / `0o664` | Valid schema 1, draft ID above, revision 1, prompt present in private raw bytes, empty approved ID, base revision -1, blueprint ID `aec1b29f-b2b0-480e-bf67-93c3f124dc5b`, empty history; Godot `_read_snapshot()` validation passed |
| Same-overlay reboot, before recovery | **0** | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | **524317 / 0 / 1796284884513021666 / `0o664`** | `JSONDecodeError: Expecting value: line 1 column 1 (char 0)`; Godot reports `Draft snapshot is malformed and was not changed.` |

The unchanged inode and mtime alongside blocks dropping 24→0 show a published
file whose complete buffered pre-crash bytes did **not** survive the QEMU kill.
The correlated intent remained **18095 bytes**, SHA-256
`0da4a12e880bcbb69ee2ca69e91e53a6e218d0cb62c7c5cff90a513d4c19be5a`,
valid `PREPARED` on both boots, operation
`08fac77d-e41f-441c-922e-ef6662da5b3b`, event
`d0b5708e-9473-48eb-a1a4-d6a4d0c06bc2`, creature
`f3e38e72-e7d7-4f7d-a041-a78acbdb6d6d`. Its immutable
`blueprint_json` digest verified as
`17f99457ac2bc36ec8c95d25b09c57f4faf71b26fb87873ded476c639d12d5b7`;
its creature ID intentionally differs from the saved, pre-approval draft
blueprint ID. The draft claim owner stayed 157 bytes, SHA-256
`1c38842a792b57b1f7fc338bfde0f0a481a338e64e759f28c2b13413b1ff8848`,
PID 1159, process identity `e070edf1-4517-4e2e-9395-f7f9e089c601:14243`,
ownership token present; Godot assessed it live before QEMU kill and stale
after reboot. There is no evidence of a damaged owner record in this run.

**Cause assessment:** `imagination_draft_store.gd:save_draft()` writes a `.tmp`
using Godot `store_string()`/`flush()`/close, then renames it to the published
`.json`, but does not explicitly sync file data or its directory. Godot 4.7.2
`flush()` only calls buffered `fflush`; the observed zero-byte published file
after same-overlay crash is **consistent with unsynchronized snapshot data**.
The observation establishes the failure boundary, but does not independently
prove a specific lower-level ext4/QEMU ordering, Windows durability, or power
loss. The original operation's malformed bytes cannot be recovered from its
deleted overlay. The process-matrix warning remains a separate failure.

## Separate follow-up repair task (proposal only; NOT implemented)

1. Design a narrow durable publication sequence for Studio draft snapshots:
   validate the closed unique temp, explicit file sync, atomic same-directory
   promotion, parent-directory sync where supported, and post-publication
   byte/identity verification; never delete malformed authoritative evidence.
   Add interrupted-update and competing-owner tests, then retest on fresh
   overlays. Do not infer Windows OS-crash equivalence from Linux evidence.
2. Separately classify the **valid** creature-level revision-zero serialization
   claim in `list_pending()` without suppressing invalid revision-zero owners,
   reclaimer guards, stale records or unrelated orphan draft claims. Test
   first-observation warning lifecycle and preserve archived evidence.
3. Only after these targeted repairs pass regressions, run three independent
   first-checkpoint QEMU kill/reboot/reconciliation trials. Do not count the
   forensic-only runs here as any of those three.

No production recovery behavior, schema, identities, validation or state
transitions were changed in this investigation. Separate cause-specific repairs
are required before three fresh reconciling first-stage trials. The nine guest
checkpoints, cross-draft/claim/offline-ack guest scenarios, isolated storage
loss and physical power loss remain untested/blocked as previously recorded.
M5.2.3 remains IN PROGRESS. M5.3 must not start.
