# BEAN LYF Android physical-device acceptance

This record is the owner-run acceptance sheet for UCS 1.0-C. Complete it on a physical ARM64 Android device using the exact APK and source commit being evaluated. Do not mark the milestone complete from an APK build or emulator run alone.

## Build identity

| Field | Recorded value |
|---|---|
| Repository | `jon0471-dot/BEAN-LYF` |
| Source commit SHA | |
| Android ARM64 APK artifact | |
| APK SHA-256 | |
| Device manufacturer / model | |
| Android version | |
| Android API level | |
| ABI reported by device | |
| Test date and local time | |
| Tester | |

The current automated baseline is the Android acceptance workflow for the UCS 1.0-C CI hardening change. Its successful run produced ARM64 and x86_64 APK artifacts plus emulator screenshot/UI-hierarchy evidence. Use the checksum manifest from the same source SHA as the device APK; do not substitute the GitHub artifact ZIP digest for the APK's own SHA-256.

## Safe installation and existing data

- [ ] Confirm the installed package is `ai.bean.lyf`.
- [ ] Record whether this is a clean install or an upgrade from an earlier BEAN LYF build.
- [ ] For upgrade testing, preserve existing app data. Do not clear storage or uninstall merely to make the test pass.
- [ ] Confirm the app opens without an unexpected permission prompt or migration error.
- [ ] Confirm existing companion identities, names, appearances, personalities, and active selection remain intact.

## Phone layout and touch review

Test in portrait at the device's normal display size. Also test landscape if the device supports rotation and the app is expected to remain usable there.

| Workspace | Fits viewport | No horizontal clipping | Touch targets usable | Result / evidence |
|---|---|---|---|---|
| Home | [ ] | [ ] | [ ] | |
| Create | [ ] | [ ] | [ ] | |
| Create Studio | [ ] | [ ] | [ ] | |
| My Characters | [ ] | [ ] | [ ] | |
| Gallery / Collection | [ ] | [ ] | [ ] | |
| Pet Life | [ ] | [ ] | [ ] | |
| Pet Home | [ ] | [ ] | [ ] | |
| Settings | [ ] | [ ] | [ ] | |

- [ ] Home, Create, Pets and Pet Life are reachable from the primary bottom navigation.
- [ ] Remaining destinations are reachable from More.
- [ ] More opens, closes after choosing a destination, and does not obscure the destination.
- [ ] The bottom navigation does not cover the final page controls.
- [ ] Screen cutouts and gesture/navigation insets are respected.
- [ ] No unintended horizontal scrolling appears at narrow phone widths.
- [ ] Text remains readable at the device's default font/display scaling.

## Keyboard and form behavior

- [ ] Open each text-entry surface used by Create, Create Studio, My Characters, Settings and RIISHE.
- [ ] Focused fields remain visible when the software keyboard opens.
- [ ] The keyboard does not permanently cover Send, Save, Cancel or other primary actions.
- [ ] Scrolling while the keyboard is open reaches the final field and action buttons.
- [ ] Hiding the keyboard restores the full usable viewport without a blank gap or layout jump.
- [ ] Multiline fields remain editable and preserve entered text when moving between fields.

Record any field or screen where the keyboard causes clipping:

| Screen / field | Reproduction steps | Result / screenshot |
|---|---|---|
| | | |

## Local persistence across process restart

Use a non-sensitive test companion. Do not delete or overwrite real owner data.

- [ ] Create or select a test companion and record its visible identity.
- [ ] Change its active selection, perform a Pet Life interaction, add a diary/memory entry, and change a Pet Home item/theme where available.
- [ ] Create or update a test creator profile where that flow is available.
- [ ] Force-stop BEAN LYF from Android system app settings, then relaunch it. Do not clear app storage.
- [ ] Confirm companion identity and active selection are unchanged.
- [ ] Confirm Pet Life needs, diary and memory state remain present.
- [ ] Confirm creator profile and version history remain present.
- [ ] Repeat one interaction, force-stop, and relaunch a second time.

| Data set | Before restart | After restart | Pass / fail |
|---|---|---|---|
| Companion identity and selection | | | |
| Pet Life needs / diary / memories | | | |
| Creator profile / versions | | | |
| Pet Home state | | | |

## Offline core-flow acceptance

Turn off Wi-Fi and mobile data using Android quick settings, verify both remain disabled, then cold-launch BEAN LYF.

- [ ] App launches with networking disabled.
- [ ] Existing companions and local records can be viewed.
- [ ] Local companion create/edit/selection flows work.
- [ ] Pet Life interactions and Pet Home state changes save locally.
- [ ] Local creator profiles can be opened and edited where implemented.
- [ ] App remains usable after leaving and reopening each tested workspace.
- [ ] Re-enable networking only after recording the result.

This gate tests the local app shell and local data flows. It does not claim Android RIISHE inference or any other native Android AI pipeline; those require their own implementation and acceptance.

## Permissions, dependencies and release readiness

For the exact generated Android package under test:

- [ ] Inspect the merged Android manifest and record every declared permission.
- [ ] For each permission, record the feature requiring it; investigate and remove any permission with no current feature justification.
- [ ] Verify no Windows-only worker executable or desktop-only capability is bundled into Android.
- [ ] Review third-party dependency licenses and notices for the Android package.
- [ ] Confirm the debug APK is not treated as a public release artifact.
- [ ] Before release, verify the owner-controlled signing configuration, key storage, version code/name, and release build output.
- [ ] Do not commit private signing keys, passwords, tokens or local device data to GitHub.

| Permission / dependency | Why required | Reviewed by | Result / issue |
|---|---|---|---|
| | | | |

## Final result

| Gate | Status | Evidence |
|---|---|---|
| Installation and startup | Not run | |
| Responsive layout and touch | Not run | |
| Keyboard and safe areas | Not run | |
| Restart persistence | Not run | |
| Offline core flows | Not run | |
| Permissions and dependency review | Not run | |
| Release signing review | Not run | |

**Overall owner decision:** Not yet accepted / Accepted with documented issues / Rejected

**Open issues and follow-up commit(s):**

-

**Owner sign-off and date:**
