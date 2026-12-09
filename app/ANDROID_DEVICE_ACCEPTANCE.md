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

The mainline Android and Windows acceptance workflows passed for source commit `e16daec6b294fc4ddbeeadaa5f79acbf02e032bd` on December 9, 2026. The matching [mainline Android Actions run](https://github.com/jon0471-dot/BEAN-LYF/actions/runs/48244400065) published these artifacts:

| Item | Verified value |
|---|---|
| ARM64 artifact | `bean-lyf-android-arm64-debug` |
| ARM64 APK size | `141,163,211` bytes |
| ARM64 APK SHA-256 | `e3fa3451c03d1dac96f1b7eb2558e411420c9afb3632c2376191915fb7c38131` |
| x86_64 emulator artifact | `bean-lyf-android-x86_64-emulator` |
| x86_64 APK size | `141,741,160` bytes |
| x86_64 APK SHA-256 | `b03e0e54ca7b7201d3fedab8856ad30e958436393ff0946ff7760a0a98eaa018` |

The ARM64 APK checksum above is the value to enter in the Build identity table when testing that exact APK on a physical device. Download the ARM64 APK artifact from the linked workflow run, extract the APK, and verify its SHA-256 locally before installing it. The artifact ZIP digest is not interchangeable with the APK checksum.


Before installing, connect the physical Android device with USB debugging enabled and approve its RSA prompt. Extract the APK from the ARM64 artifact, open PowerShell in the directory containing the APK, and run:

```powershell
$apkMatch = Get-ChildItem -Path . -Filter "app-universal-debug.apk" -File -Recurse | Select-Object -First 1
if (-not $apkMatch) {
  throw "Could not find app-universal-debug.apk under the extracted artifact directory."
}
$apk = $apkMatch.FullName
$expectedSha256 = "e3fa3451c03d1dac96f1b7eb2558e411420c9afb3632c2376191915fb7c38131"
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

The same mainline run passed the Android emulator install/launch/offline smoke on API 35, x86_64, using the Pixel 2 profile. The matching x86_64 APK SHA-256 is recorded above; the workflow artifact ZIP digest is a different value. Its evidence bundle contains a 1080×1920 Home screenshot, an app-owned UI hierarchy, and the foreground record `ai.bean.lyf/.MainActivity`. The UI hierarchy was ready on attempt 2 after the WebView finished rendering. This establishes a visible app-shell launch in the emulator with Wi-Fi and mobile data disabled; it does not establish physical-device layout, keyboard, touch, persistence or permission acceptance.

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
| `android.permission.INTERNET` | Tauri Android host manifest's network-socket permission. Android classifies it as normal, so it is install-time rather than a runtime prompt. It supports development-server/socket access; it does not, by itself, prove that the app calls a BEAN-hosted service. | Pending owner release review | Present in the debug APK. Review app-owned network calls and the release manifest before deciding whether the production package should retain it. |
| `ai.bean.lyf.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | AndroidX Core's manifest contributes this application-specific signature permission for the non-exported dynamic-receiver compatibility path on older Android versions. It is signature-protected, not a dangerous runtime permission. | Framework provenance traced; owner release review pending | Expected AndroidX Core manifest-merge entry. Keep unless the relevant dependency/path is removed and the rebuilt manifest proves it is no longer needed. |
| `android.permission.ACCESS_LOCAL_NETWORK` | Locked `@tauri-apps/cli` 2.13.0 adds this to Android debug builds so `tauri android dev` can reach a development server on Android 17. It is not a BEAN LYF local-companion feature permission. | Tooling provenance traced; release check pending | Present in the debug APK only. Do not copy it into a release manifest without a product requirement. Android's guidance says apps targeting SDK 36 or lower should not declare it; SDK 37+ apps need it only for features that actually access local-network devices. |

### Provenance and release-manifest distinction

The entries above were observed in the ARM64 **debug APK** built from source `e16daec6b294fc4ddbeeadaa5f79acbf02e032bd`. The inventory is a debug-build inventory, not the final release permission list.

- Android documents `INTERNET` as the normal-level permission that allows applications to open network sockets: [Android `Manifest.permission.INTERNET`](https://developer.android.com/reference/android/Manifest.permission#INTERNET). Its presence is a capability, not evidence of a specific network destination or a BEAN-hosted backend.
- AndroidX Core's manifest declares `${applicationId}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` with `protectionLevel="signature"` and grants it to the same app. Its `ContextCompat` implementation uses that permission for non-exported dynamic receivers on compatible older Android versions: [AndroidX Core manifest](https://android.googlesource.com/platform/frameworks/support/+/refs/heads/androidx-main/core/core/src/main/AndroidManifest.xml) and [ContextCompat implementation](https://android.googlesource.com/platform/frameworks/support/+/androidx-master-dev/core/core/src/main/java/androidx/core/content/ContextCompat.java).
- The repository lockfile pins `@tauri-apps/cli` to `2.13.0`. Tauri's [2.13.0 release notes](https://beta.tauri.app/release/tauri/v2.13.0/) state that debug builds declare `ACCESS_LOCAL_NETWORK` for Android 17 development-server access and the CLI grants it during `tauri android dev`. Android's [local-network permission guidance](https://developer.android.com/privacy-and-security/local-network-permission) says this permission is required only for apps targeting Android 17 / SDK 37 or higher; apps targeting SDK 36 or lower should not add or request it.

Before release, build the actual release APK/AAB and run the permission inventory against that exact artifact and source SHA. Do not use the debug APK's permission list as a substitute. If the release target SDK is 37 or higher, decide whether any shipped feature truly needs broad local-network access; implement the runtime grant/denial flow only when that product feature requires it. If there is no such feature, do not declare the dangerous permission. Record the release manifest, target SDK, permission inventory and reviewer decision below.

| Release artifact / source SHA | Target SDK | Permission inventory artifact | Reviewer decision |
|---|---|---|---|
| Not built / not reviewed | Not recorded | Not available | Pending owner release review |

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
