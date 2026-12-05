# ADR P2-001 — fail closed at independent persistence boundaries

Status: accepted for this incremental hardening; broader deletion/restore design deferred.

Decision: keep Godot physical archives and Python cognitive records separate. Validate the typed catalog and outer archive schema/revision before any catalog deletion; publish the derived index change before removing an archive so failed index publication preserves the authoritative archive. Reject malformed stored receiver receipts rather than replaying an unverified acknowledgement. Treat backup manifests as exact file-set copy checks, never whole-creature snapshots.

Alternatives rejected: treating a malformed catalog as an empty index (loses other rows); deleting archive first (leaves dangling row on index failure); regenerating event IDs or rebuilding receipts from a corrupt record (can falsely acknowledge); replacing the Godot stores with SQLite or adding a distributed transaction framework (out of scope and lacks platform evaluation); silently cleaning interrupted manifest temps (destroys evidence).

Consequences: index-first deletion can leave an unlisted archive after interruption. The archive remains inspectable and retryable; this is not terminal atomic deletion. A separate tombstone/quarantine protocol and tests are required before claiming complete deletion. POSIX fsync for the manifest is conditional on filesystem/device behavior; no Windows parent-directory or physical-power-loss guarantee is claimed. Existing M5.2.3 approval/journal recovery is unchanged and remains unaccepted.
