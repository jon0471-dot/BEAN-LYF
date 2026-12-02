# M5.2.3.3 — isolated durability validation (not accepted)

## Discovery and safety

`python tools/m523_vm_crash.py preflight` is a read-only capability inventory.
In this sandbox, `qemu-system-x86_64`, `qemu-img`, `dmsetup` and `losetup` are
absent. `/dev/kvm` and `/dev/mapper/control` are absent; `/dev/loop-control`
exists but is not user-readable/writable. No qcow2/vmdk/vdi/raw guest images
were found under the shallow workspace, `/tmp` or user-home search. `lsblk`
shows only `vda` mounted as the host root filesystem. SSH is available but no
preprovisioned disposable guest, pinned guest SSH key, retained virtual disk,
or volatile-write-cache fault target is provided. Passwordless sudo is present,
but that **does not make the live host disk disposable**. No host disk was
faulted, no VM was stopped and the host was never shut down.

Missing for OS-crash testing: provision a disposable bootable guest image with
Godot 4.7.2, Python package, this checkout, enabled SSH and a persistent
`/var/tmp`, plus QEMU/qemu-img, adequate memory and a pinned guest host key.
The harness uses a fresh qcow2 overlay for every checkpoint, the same overlay
across the two boots, and kills only its own QEMU child. It refuses to run
without the literal `--ack-disposable-vm I_CONFIRM_DISPOSABLE_VM`. Its guest
script pauses the actual application at a verified owner checkpoint while the
receiver is active; the controller then hard-stops the VM, boots the same
overlay, starts the receiver, runs two fresh Godot reconciliations and checks
IDs, Forge/typed/life/habitat revisions, linked draft history, outbox, SQLite
integrity and one logical event. This controller is **not yet executed or
validated inside a VM**. The cross-draft conflict after a *whole-OS* crash and
VM-level offline acknowledgement still need separate fixtures; existing
process-kill regressions cover them only at the weaker failure boundary.

Example for an operator with an independently provisioned disposable guest:

```text
python tools/m523_vm_crash.py preflight
python tools/m523_vm_crash.py vm-run --base /safe/disposable-base.qcow2 \
  --known-hosts /safe/pinned-guest-host-key --ssh-user guest \
  --guest-repo /guest/BEAN-LYF --guest-godot /guest/Godot_4.7.2 \
  --scratch /safe/disposable-overlays --evidence /safe/results.json \
  --ack-disposable-vm I_CONFIRM_DISPOSABLE_VM
```

The pinned known-hosts entry must use alias `bean-m523-disposable`. The base
image must have no sensitive data, be **independently** disposable, and its
`/var/tmp` must reside on the overlay disk (not tmpfs). Only evidence generated
by a completed run can be called OS-crash evidence. QEMU SIGKILL is a guest
whole-OS interruption, not a physical mains-power cut. The command is a
future operator procedure, not a command executed in this sandbox.

## Current fault-model evidence and limits

- `tests/test_m523_storage_fault.py`: a SQLite uncommitted transaction is
  explicitly rolled back; committed revision persists after two database
  reopenings. This is a deterministic transaction-loss **simulation**.
- `app/tests/m523_storage_boundaries.gd`: test-only writes torn `.tmp` bytes
  alongside a committed journal and outbox, restores a backup-only outbox,
  and checks corrupt canonical outbox fails closed. It exercises the actual
  Godot file paths and read/promotion behavior but **does not** remove OS or
  device volatile cache writes. Official Godot run `46810052064` passed this simulated file-fault check.
- Previous SIGKILL tests terminate only an application process; they preserve
  the host OS and its write cache. They are not VM-crash tests.
- SQLite WAL `synchronous=FULL` requests durable commits but does not prove a
  storage controller obeyed flushes, nor does Godot `FileAccess.flush` sync
  parent-directory metadata. A synthetic torn `.tmp` is not a proven physical
  torn write. Real volatile-cache-loss experiments require an isolated
  faultable device/VM storage layer and verified barriers; physical power-loss
  tests require dedicated hardware, an independently cuttable supply and a
  retained data disk. None exists here. No host power controls should be used.

Official run `46810052064` also caught that Godot `OS.is_process_running()`
on Unix checks child processes only, not arbitrary live owners; owner validation
now uses `/proc/<pid>` existence to distinguish an inaccessible live PID
from a missing PID. The early diagnostic runs `46809147617`, `46809439708`
and `46809713559` failed the new boot-identity probe (the latter exposed
the child-only liveness error). They are not passing evidence.

Linux claim instance identity now includes `/proc/sys/kernel/random/boot_id`
and start ticks. A simulated reboot changes the boot UUID even if PID and ticks
coincide; legacy live tick-only records fail closed, while proven dead legacy
owners can be reclaimed. This is not evidence that the VM actually rebooted.
The historical pre-journal orphan/failure remains in the crash matrix.

**Acceptance:** whole-OS crash BLOCKED/UNTESTED; storage/power-loss durability
BLOCKED/UNTESTED. M5.2.3 stays in progress; M5.3 must not start.
