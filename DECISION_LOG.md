# Decision log

## 2026-11-28 — M0.2 evidence and unresolved decisions

- Preserve the master's modular-monolith, offline/local-first, model-optional architecture. Godot 4.7.2 standard/GDScript and Compatibility renderer remain **candidates**, not a validated stack freeze; see [evaluation](TECH_STACK_AND_LICENSES.md).
- SQLite remains the intended authoritative database. No binding selected and no flat-file replacement approved.
- The master directive is the later authorized implementation direction where its milestone sequencing differs from the earlier M0.1 proposal: e.g. autonomous behaviour M6, optional model M9, packaging M10. This is sequencing, not removal of a product requirement.
- Actual authenticated account/repository are `jon0471-dot` / `jon0471-dot/BEAN-LYF` (private), whereas the directive names `Ebin0471/BEAN-LYF`. An unauthenticated/unauthorized lookup cannot establish whether that repository exists privately. Do not create or modify the named repository; request owner clarification of intended destination. No architecture change is implied.
- The exit gate requires Windows launch and hardware evidence or a documented **owner-approved** exception. No such exception has been granted. An incomplete review PR would require pushing before the directive's milestone gate; do not push without an explicit owner exception to that rule.

## 2026-11-28 — owner repository correction (continuation)

The owner explicitly identifies `jon0471-dot/BEAN-LYF` as authoritative. The current `origin` already points there and no remote change is required. This supersedes the earlier request for repository identity clarification; it does not authorize creation of another repository or publication before the M0.2 gates pass. The owner explicitly declined an exception to the no-commit/no-push rule for incomplete work. Main protection remains a separate unresolved administrative issue.

## 2026-11-28 — in-progress publication authorization

The owner explicitly authorized committing and publishing the existing incomplete M0.2 snapshot for review, superseding the earlier publication restriction for this snapshot. This is not approval of the M0.2 exit gate or an exception to its technical requirements. Keep the PR unmerged. Arena requires using the existing `arena/d8173e66-bean-lyf` branch, rather than creating or renaming it. Updated source documents mentioned by the owner were not supplied in the available workspace; obtain them and reconcile their requirements before further implementation.


## 2026-11-28 — owner-authorized M1 provisional start

The [M1 Start Authorization](docs/source/BEAN_LYF_M1_Start_Authorization.md) supersedes earlier instructions requiring the M0.2 gate to pass before M1 begins. The gate itself remains **not passed**; Godot version, renderer, SQLite binding, Windows packaging, offline and hardware evidence remain provisional. M2 and later milestones, a root project license, public release and PR merge remain unauthorized. Preserve all source revisions and historical reports. This M1 foundation uses local preference snapshots only, not a replacement for the intended entity database.
