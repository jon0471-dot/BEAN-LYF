# M5.2.3.5.1 — approval intent after disposable QEMU interruption

Status: **defect reproduced; repair under verification, not accepted**. This
record extends, and does not replace, the historical failure in run 46874678402.

## Read-only baseline (before any production change)

The exact first-stage controller ran on fresh overlays of the original
approval-journal implementation. The checkout was privately transferred to the
guest by the credential-free cloud-init archive. The controller read the intent
without syncing it, fsynced only the independent diagnostic marker, killed its
own QEMU process, and rebooted that same overlay. Read-only inspection preceded
any recovery attempt. Source: run [47020014687](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/47020014687),
commit `9dbd7cdd26833cd73cee6e617d13e511ad1dee1a`, job `143959066276`.
The private `m52351-first-intent-47020014687` JSON artifact contains bounded
raw-base64 pre/post bytes, mtime, inode, blocks, directory listings and guest
filesystem/kernel diagnostic fields; it contains no disk image or SSH key.
The artifact download endpoint returned EOF in this sandbox, so these statements
use the check-run's published metadata annotations. Do not infer absent kernel
errors from an inaccessible raw artifact.

Path on each guest: `/var/tmp/m523_vm_intent_persisted/data/BEAN LYF/m523_matrix_vm_intent_persisted/operations/b9131b19-5e2b-4b90-82b8-54ca314c61fa_00000000000000000001.json`.
Guest filesystem: `/dev/vda1`, ext4, `commit=30`, QEMU TCG qcow2 overlay.
Each read-only listing contained a `.claim` directory and the published `.json`;
no `.json.tmp` was found. All three pre-crash published files parsed as complete
`PREPARED` JSON with a valid operation/creature/event identity. Outcomes:

| Fresh overlay | Before crash (bytes, SHA-256) | After reboot, before recovery | Result |
| --- | --- | --- | --- |
| 1 | 18095, `8ae500b6f6eb50867a689568e19095f2e4ee78718fe2f3b7ee0577f2211707c0` | 18095, same SHA-256; valid JSON | Survived this trial, not a recovery pass |
| 2 | 18091, `fd6dce4670a2537d6e796d75812c200c3007ca30bdcc52fefcfe16229a17b355` | **0 bytes**, SHA-256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`; JSON parse failed | Reproduced corruption; original operation `e616c868-99f9-4fb8-83e4-478003827054` not regenerated |
| 3 | 18095, `b965f5bde06deeded597516eab902b92dfdb907cb1a93783932bb81f6ed47961` | **0 bytes**, same empty-file SHA-256; JSON parse failed | Reproduced corruption; original operation `4a55fd5b-af28-4dc8-9ad3-e0ffaa33379f` not regenerated |

The QEMU SIGKILL and same-overlay restart were real; the host stayed live. A
separate run [47014479954](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/47014479954)
observed intact pre/post bytes, but its subsequent reconciliation stopped at
`SYNC_PENDING`, not the required `COMPLETED`. Neither run is a passed matrix.

## Mechanism and bounded repair

`prepare()` acquires a claim, checks for an existing operation and calls `_write()`;
`_write()` used Godot `FileAccess.store_string()`, `flush()`, close and a
same-directory rename, then checked bytes in the guest page cache. The
`intent_persisted` test-only checkpoint pauses after this function. Godot
4.7.2 source implements Unix `FileAccessUnix::flush()` as `fflush(f)` and
Windows `FileAccessWindows::flush()` as `fflush(f)`, **not** an OS durability
sync: [Unix implementation](https://github.com/godotengine/godot/blob/4.7.2-stable/drivers/unix/file_access_unix.cpp#L329-L332),
[Windows implementation](https://github.com/godotengine/godot/blob/4.7.2-stable/drivers/windows/file_access_windows.cpp#L375-L382).
The exact pre-crash complete bytes became a zero-length published file in two
independent ext4 crash/reboot trials. This supports delayed file-data writeback
behind a persisted rename/metadata; no short buffered write was observed
pre-crash, and no `.tmp` survived. It does not isolate the precise QEMU
cache/fsync ordering or prove behavior on a physical device.

The targeted repair delegates *only the approval intent publication* to a
local helper: check the closed unique temporary's full bytes/JSON/digests and
operation identity; `fsync` its file; atomically replace the destination;
`fsync` POSIX directory metadata (including newly created ancestor names);
reopen and verify exact installed bytes and JSON. The helper refuses to replace
an existing malformed or foreign-operation intent and leaves interrupted
unique temporaries intact. `prepare()` refuses to allocate a new operation ID
if a published intent is absent but orphan temporary evidence remains. No
other app store or UI path was rewritten.

On Windows, the helper uses CRT `_commit` through Python `os.fsync` and
`MoveFileExW` with `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`.
A Windows equivalent to durable POSIX parent-directory `fsync` is **not
established**, and no Windows OS-crash durability claim is made. Windows
regressions exercise functional behavior only. Even on Linux, successful
POSIX `fsync` does not prove loss of a physical device's write cache or supply.

Deterministic tests exercise incomplete temp writes, interruption before
file sync, after file sync/before rename, after rename/before directory sync,
and after publication/before verification; corrupted and foreign-operation
originals are retained. These are not QEMU crash passes. Guest verification
must still pass three independent same-overlay first-stage crash/recovery
trials before other stages are attempted.

## Subsequent bounded verification (not accepted)

At commit `320b774`, manual run `47039402775` failed the first
`intent_persisted` recovery: its post-reboot intent was valid and byte-identical,
but `owner.json` was zero bytes; reconciliation refused the invalid claim
metadata and retained it for repair. The corresponding push run `47039404274`
passed Windows/Pester/Python and failed the process matrix with only transient
`rpc_connected` drift. This is a second durability boundary, not a pass of the
intent's overall approval transaction.

At commit `9e15a01`, the claim owner file is explicitly synced before its
candidate directory is published, and the published claim directory is synced
on POSIX. Windows parent-directory crash durability remains unestablished. The
process matrix no longer compares the transient RPC socket liveness as a
persisted store. The manual run `47043301909` still **failed** its first
reconciliation: bounded pre/post inspection showed identical valid intent and
owner evidence, but the guest then reported a malformed studio draft snapshot
and set the intent to `REPAIR_REQUIRED`, preserving the damage. The push run
`47043300552` passed Windows/Pester/Python but failed the Godot process matrix
because an initially reported orphan `.claim` recovery warning disappeared on
its second observation. Neither failure should be hidden or counted as a
successful reconciliation. Further read-only pre/post draft evidence and
claim-lifecycle diagnosis are needed before considering another repair.

Whole-OS approval-intent defect: **OPEN pending guest verification**.
Cross-draft, claim/reclaimer and offline acknowledgement guest interruptions:
**UNTESTED**. Isolated storage loss (`dm-flakey` denied) and physical power loss:
**BLOCKED/UNTESTED**. M5.2.3 remains IN PROGRESS; M5.3 has not started.
