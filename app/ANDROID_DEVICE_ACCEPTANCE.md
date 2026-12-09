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

## Current verified automated baseline

The mainline Android and Windows acceptance workflows passed for source commit `06a2604f865c711bc1c55ec0af684356da605a1d` on December 9, 2026. The matching [mainline Android Actions run](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/48230763667) published these artifacts:

| Item | Verified value |
|---|---|
| ARM64 artifact | `bean-lyf-android-arm64-debug` |
| ARM64 APK size | `141,163,211` bytes |
| ARM64 APK SHA-256 | `31cdd031b702c10d2c12e4fa17b88658008c4f02d5c2c1ce4b8c22d109623303` |
| x86_64 emulator artifact | `bean-lyf-android-x86_64-emulator` |
| x86_64 APK size | `141,741,160` bytes |
| x86_64 APK SHA-256 | `3bc1b5961af5f99a38ba9c5373d1b904aab41e17652fbece2c21886232f82e7b` |

The ARM64 checksum above is the value to enter in the Build identity table when testing that exact APK on a physical device. Download the ARM64 APK artifact from the linked workflow run, extract the APK, and verify its SHA-256 locally before installing it. The artifact ZIP digest is not interchangeable with the APK checksum.


Before installing, connect the physical Android device with USB debugging enabled and approve its RSA prompt. Extract the APK from the ARM64 artifact, open PowerShell in the directory containing the APK, and run:

```powershell
$apkMatch = Get-ChildItem -Path . -Filter "app-universal-debug.apk" -File -Recurse | Select-Object -First 1
if (-not $apkMatch) {
  throw "Could not find app-universal-debug.apk under the extracted artifact directory."
}
$apk = $apkMatch.FullName
$expectedSha256 = "31cdd031b702c10d2c12e4fa17b88658008c4f02d5c2c1ce4b8c22d109623303"
$actualSha256 = (Get-FileHash -Algorithm SHA256 $apk).Hash.ToLowerInvariant()
if ($actualSha256 -ne $expectedSha256) {
  throw "APK checksum mismatch. Do not install this file."
}

adb devices
$deviceModel = (adb shell getprop ro.product.model).Trim()
$androidVersion = (adb shell getprop ro.build.version.release).Trim()
$apiLevel = (adb shell getprop ro.build.version.sdk).Trim()
$abi = (adb shell getprop ro.product.cpu.abi).Trim()

"Device: $deviceModel"
"Android: $androidVersion (API $apiLevel)"
"ABI: $abi"

if ($abi -ne "arm64-v8a") {
  throw "This baseline APK is ARM64; the connected device did not report arm64-v8a."
}

# -r updates the existing package without uninstalling or clearing app data.
adb install -r $apk
adb shell am start -W -n ai.bean.lyf/.MainActivity
```

Record the output in the Build identity table. Do not use `adb uninstall`, Android's Clear storage action, or a clean reinstall during upgrade/persistence acceptance. If the device reports more than one ABI or an unexpected ABI value, stop and review the device/package match rather than forcing installation.

### Automated emulator evidence (not physical-device sign-off)

The same mainline run passed the Android emulator install/launch/offline smoke on API 35, x86_64, using the Pixel 2 profile. Its evidence bundle contains a 1080×1920 Home screenshot, an app-owned UI hierarchy, and the foreground record `ai.bean.lyf/.MainActivity`. The UI hierarchy was ready on attempt 2 after the WebView finished rendering. This establishes a visible app-shell launch in the emulator with Wi-Fi and mobile data disabled; it does not establish physical-device layout, keyboard, touch, persistence or permission acceptance.

### Manifest permissions recorded by CI

The exact ARM64 APK manifest inventory for the same source SHA listed:

- `ai.bean.lyf.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`
- `android.permission.ACCESS_LOCAL_NETWORK`
- `android.permission.INTERNET`

These are the observed declarations, not a completed permission justification. During the physical-device/release review, record the feature requiring each permission and remove any permission that is not justified by a current feature.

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
