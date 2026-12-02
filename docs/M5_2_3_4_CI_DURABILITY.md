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
