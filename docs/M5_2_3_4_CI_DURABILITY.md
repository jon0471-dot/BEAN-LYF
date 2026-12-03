# M5.2.3.4 — CI-hosted disposable durability investigation

**Status: gated template only; no CI-hosted QEMU guest crash or dm-flakey
storage-fault result. M5.2.3 remains in progress.**

## Usage/budget prerequisite

Before enabling a new Actions workflow, API checks of repository Actions
permissions, repository variables and the account's Actions billing returned
`403 Resource not accessible by integration`. A run count was visible, but it
is **not** minutes consumed, remaining quota or a spending limit. Therefore
the hosted cost/usage requirement cannot be confirmed from this connection.
No new workflow was placed under `.github/workflows`, and no new manual Actions
run was dispatched. The owner must verify Actions usage, remaining included
minutes, spending limit and policy in GitHub billing/settings before approving
any hosted run. Do not infer budget approval from existing CI passes.

`tools/ci_templates/m523-disposable-durability.yml` is a **non-enabled**,
manual-only workflow template. After budget verification, a deliberate separate
review may move/copy it into `.github/workflows` on the **same branch** and set
`M523_CI_BUDGET_APPROVED=true`. It also requires the literal input
`I_CONFIRM_DISPOSABLE_VM`; no push/PR schedule is configured. Its first mode
is **preflight only**. The template requests the exact Ubuntu 24.04 QEMU
package version and refuses an unavailable pin (no unpinned fallback). The
default pin is a proposed value, **not checked on a hosted runner**. The probe
records installed package versions, tests QEMU TCG initialization without a
guest, and, only after approval, creates a fresh sparse regular file under
`RUNNER_TEMP`, verifies its own loop backing, activates a `dm-flakey` mapping
with `drop_writes`, then removes mapping/loop in `finally`. It never passes a
host disk or `/dev/vda` to `losetup` or `dmsetup`. Unsupported loop/device-
mapper permissions become BLOCKED, not a substitute test. The local read-only
probe did not find QEMU, dmsetup or losetup; this says nothing about an Ubuntu
hosted runner until that runner is permitted to execute.

## Guest OS crash gate (NOT RUN)

The guest mode uses `gh run download` for an **already prepared** private
repository Actions artifact containing a standalone `guest-base.qcow2`,
`known_hosts`, and a disposable guest-only SSH identity (never GitHub tokens).
The dispatch requires a pinned image SHA256, run ID and artifact name. The
base must already boot under TCG, expose SSH on port 22, have the exact same
git commit at `/home/bean/BEAN-LYF`, official Godot 4.7.2 at
`/opt/bean/Godot_4.7.2`, the Python service and a persistent `/var/tmp`.
An SSH host-key alias is pinned; `StrictHostKeyChecking=yes` remains enabled.
The guest key must be throwaway and the bundle must contain no user data. No
such verified artifact exists yet; **a blank disk is not a bootable guest**.
The template does not silently provision an unknown guest or download an
unverified cloud image. A separate approved, hashed guest-image preparation
procedure is still required.

`tools/m523_vm_crash.py` creates a fresh qcow2 **overlay** for each selected
boundary, explicitly runs `-accel tcg` (never KVM), launches QEMU on loopback,
verifies guest SHA, pauses the actual Godot approval owner at a committed
journal/outbox checkpoint with the Python receiver running, kills **only its
own QEMU process**, reboots from that **same overlay** and runs two fresh
Godot reconciliations and receiver dedup/integrity checks. Guest checks use
`tests/m523_vm_guest.py`. The controller records base SHA, guest marker,
recovery rows, QEMU logs and overlay metadata as limited-size CI artifacts;
it never uploads a full guest disk or SSH key. The harness is still **untested
in a VM**; bootability, TCG timing and CI nested virtualization are unknown.
GitHub-hosted nested VMs are experimental and unsupported. The selected
`intent_persisted` and `outbox_acknowledged` boundaries do not yet prove
VM-crash cross-draft conflict or every claim/reclaimer boundary; add separate
fixtures before calling Gate A complete. QEMU SIGKILL models abrupt guest OS
loss, **not** a host crash or physical power cut.

## Storage gate (NOT RUN)

`tools/m523_ci_capabilities.py` inventories TCG, loop, dm-flakey and
privileges; optional disposable loop activation is tightly scoped to a newly
created sparse file in `RUNNER_TEMP`. No hosted activation or write-fault trial
has run. `dm-flakey` with `drop_writes` discards writes in its down interval
while acknowledging them at the mapping layer, but this is not a coherent
volatile-cache model: timed down/up intervals, filesystem buffering,
write ordering, cache flush/FUA and directory metadata would need separately
controlled observation and post-removal readback. No BEAN LYF journal, SQLite,
filesystem-flush or outbox operation has yet been run on a verified isolated
fault target. Do not interpret *activation* as durability validation.
A real volatile-cache-loss model would need to define durable backing blocks,
a volatile write buffer, explicit flush/FUA barriers and exactly which pending
writes are discarded at interruption, then validate that implementation
against readback. No such validated model exists here. Actual physical power
loss additionally requires dedicated power-cut hardware and a retained disk.

## Independent acceptance states

| Failure model | Status | Evidence |
| --- | --- | --- |
| Process SIGKILL/restart | PASSED historically | Existing Linux/Windows matrices |
| SQLite rollback and torn staged-file simulation | SIMULATED PASS | Existing M5.2.3.3 tests |
| Hosted QEMU guest OS crash/restart | BLOCKED/UNTESTED | Template and controller only; budget/guest missing |
| Hosted loop/dm-flakey `drop_writes` application trial | BLOCKED/UNTESTED | Probe not dispatched; budget/host support unknown |
| Validated volatile-cache-loss model | BLOCKED/UNTESTED | No flush-aware model provisioned |
| Physical power loss | BLOCKED/UNTESTED | No hardware test |

Preserve the historical pre-journal orphan failure in
`docs/M5_2_3_CRASH_MATRIX.json`. Do not mark M5.2.3 accepted or start M5.3.

## M5.2.3.5 self-provisioned manual workflow (pending execution)

The existing `riishe-windows-verify.yml` now offers a separate manual-only
`m523-disposable-guest` job on the exact Arena branch and actor. Existing
push/PR jobs remain independent, and manual `regression` mode retains the
previous regression jobs. The new mode requires `I_CONFIRM_DISPOSABLE_VM`.
It uses the standard Ubuntu 24.04 runner, QEMU TCG, and a bounded 180-minute
job. No larger runner or paid service is used. GitHub reports the repository
as **public**, but billing API access still returns 403; hosted-runner compute
and artifact storage are distinct. No guest disks, overlays or SSH keys are
uploaded as artifacts. The manual test reports concise JSON to job logs and a
step summary, then removes its own temporary guest disks/keys.

`tools/m523_ci_guest_provision.py` verifies the pinned official Ubuntu 24.04
cloud image against its official SHA256SUMS file before `qemu-img` conversion.
Cloud-init creates throwaway SSH keys and a guest-only account, downloads the
**public** checkout at the exact triggering SHA, installs the Python service,
verifies Godot 4.7.2 against both official SHA512-SUMS.txt and the existing
pinned SHA-256, imports the app, and cleanly shuts down the prepared disk.
No GitHub token, personal secret, model or external pre-built guest is used.
The standalone prepared qcow2 is then used only as a read-only base; the
existing crash controller makes one fresh overlay per case and reboots that
same overlay after killing its own QEMU process. The guest bundle is **not**
uploaded. Guest boot on the hosted runner and cloud-image availability still
need measured evidence; no success is inferred from local unit tests.

First dispatch `m523_mode=preflight` to inspect actual TCG/loop/dm behavior
before attempting `m523_mode=guest`. In guest mode the nine existing approval
checkpoints are selected. A passing subset alone cannot close the OS-crash
gate: cross-draft and claim/reclaimer guest-crash fixtures still require
implementation and execution. Physical power loss remains separate. Until
actual CI results exist, all new guest-crash and cache-loss claims are
BLOCKED/UNTESTED. GitHub-hosted nested VMs remain experimental and unsupported.

### Private-repository source handoff remediation

The repository is now private (GitHub API and unauthenticated HTTP checked at
`bb6d85b`). Guest run `46824224576` reached verified image and Godot archive
processing, but guest `git clone` failed for lack of credentials. The guest
must not receive a GitHub token. The host now verifies `HEAD == GITHUB_SHA`,
checks out with `persist-credentials: false`, builds a bounded tracked-only
`git archive` in `RUNNER_TEMP`, verifies its SHA-256 and file listing, and
embeds it as cloud-init base64 `write_files` in the disposable seed. The guest
checks the digest and required files, writes a commit+archive digest manifest,
then checks that manifest without GitHub access; the VM controller checks both
values on each boot. Source is private to the temporary guest disk. The host
archive, seed and keys are removed in the always-running cleanup step. Prior
hosted guest runs `46820381937` (SSH probe timeout), `46821483085` (slow TCG
probe), `46822379903` (guest root disk full) and `46824224576` (private clone)
**did not execute an approval guest crash**. The preflight `46820278467` passed;
its dm-flakey access does not establish a successful isolated storage fault.
None of these results close OS-crash, isolated storage-loss or physical power
loss gates.

Hosted continuation observations (all still **not an accepted matrix**):
`46826427075` failed immediately in the direct CLI module import; fixed.
`46830132872` and `46831567041` verified guest archive/Godot downloads,
but the minimal VM's Godot startup failed; `-cpu max`, 4 GiB and Linux runtime
libraries were added. `46845932903` successfully reached guest preparation and
began an actual first-stage QEMU kill/reboot, but the diagnostic marker was
missing after restart; the controller now fsyncs only its marker and directory
before termination (not application files or the entire guest filesystem).
`46849107202` provisioned the guest but the first-stage recovery again failed
before producing a complete nine-row matrix. `46852680188` verified guest
archive and Godot version; Godot's first project import was still running at
the initial 30-minute guest preparation timeout under TCG. Import is now
bounded by a separate 60-minute timer and guest preparation by 70 minutes,
within the existing 180-minute job ceiling. None of these partial observations
is evidence that all required guest scenarios, storage fault or physical
power-loss tests passed.

### Actual interruption finding — acceptance still blocked

At run `46874678402` (commit `f0206945f575e4ae776e05ca1b06f3b2296d8771`),
credential-free archive delivery, checksum verification, official Godot startup
and import succeeded. The controller advanced into its **first** disposable
QEMU termination/reboot test; the restarted Godot inspector reported
`Approval intent is truncated or invalid JSON; preserve for manual repair.`
The job failed without a complete matrix. Earlier run `46864470918` returned
`Repeated reconciliation was not idempotent` after first-stage restart; no
nine-checkpoint result is established. This is evidence of a **failure**, not
of successful OS-crash durability. Flushing Godot's file buffers and renaming
files is not proof that their data and parent directories are stable across
QEMU termination. Fsyncing only the diagnostic marker makes that marker
observable without flushing application state; syncing all guest data in the
controller would invalidate the crash boundary and is forbidden. Production
write ordering/fsync durability needs separate implementation and measured
re-execution. Cross-draft/claim/reclaimer/offline-ack guest OS-crash fixtures
were not executed independently. Do not close the OS-crash gate. The
`dm-flakey` probe was unavailable/permission denied; isolated storage-loss and
physical power-loss remain BLOCKED/UNTESTED.

### M5.2.3.5.1 zero-length intent forensics and targeted repair

See `docs/M5_2_3_5_1_INTENT_FORENSICS.md` for the baseline read-only byte
counts, checksums, operation identities, private JSON artifact and exact
publication semantics. In hosted run `47020014687`, two of three **fresh**
first-checkpoint QEMU crash/reboot overlays retained a 0-byte published intent
where the pre-crash read had parsed 18 KiB of valid JSON. No `.tmp` remained.
This reproduces the original defect; it is NOT passing recovery. Godot 4.7.2
`flush()` uses C `fflush()` on Unix and Windows, not a durable file sync. The
approval-journal-only repair now requires a synced complete temp, an atomic
rename, POSIX directory fsync and verified installed bytes. Malformed files
and orphan temporaries remain for inspection, never replaced or regenerated.
Windows parent-directory crash durability is not established. Linux QEMU
repetitions and nine-stage matrix remain unpassed until measured separately.
