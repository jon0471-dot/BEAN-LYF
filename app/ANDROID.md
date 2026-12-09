# BEAN LYF Android foundation (UCS 1.0-C)

This guide brings the existing Tauri 2 application to Android without changing the Windows installer path.

## Scope and platform boundary

- Android uses the existing TypeScript/Vite interface, Rust commands and local SQLite data model.
- The Android platform config keeps a single main activity and phone-sized window constraints. The transparent floating desktop pet remains a desktop feature. The Rust library entry point is annotated with Tauri's mobile entry-point macro so the generated Android host can invoke the application through its native startup bridge.
- The Windows-only `riishe-worker.exe` is excluded from the Android bundle. It is not an Android executable and is not launched on Android. A native local Android inference runtime is a separate acceptance milestone; this foundation does not claim RIISHE inference on Android.
- Generated Android Studio/Gradle files live under `app/src-tauri/gen/android/`. That directory is intentionally ignored by Git; regenerate it from the checked-in Tauri config on a clean checkout.
- No BEAN-hosted service or paid API is required for the application shell, companion records or local care features.

## Development prerequisites

Install Android Studio and, from its SDK Manager, install:

- An Android SDK Platform (API 24 or newer; Tauri's documented minimum is Android 7.0).
- Android SDK Platform-Tools.
- Android SDK Build-Tools.
- Android SDK Command-line Tools.
- NDK (Side by side).

Use the JDK bundled with Android Studio. In a fresh PowerShell session, set the environment for your local installation (adjust the Android Studio path if installed elsewhere):

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$ndk = Get-ChildItem "$env:ANDROID_HOME\ndk" -Directory |
  Sort-Object Name -Descending |
  Select-Object -First 1
if (-not $ndk) { throw "Install an Android NDK (Side by side) in Android Studio first." }
$env:NDK_HOME = $ndk.FullName

rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

Check that the tools are visible:

```powershell
java -version
adb --version
adb devices
rustc --version
npm --version
```

Enable USB debugging on a physical device or create an Android emulator in Android Studio.

## Initialize and run

From the repository root:

```powershell
cd app
npm ci
npm run android:init
npm run android:icons
npm run android:dev
```

The first initialization creates the local Android Studio project under `src-tauri/gen/android`. The icon command writes Android launcher icons from the repository's approved 512×512 brand master. To open Android Studio instead of launching a connected device/emulator:

```powershell
npm run android:dev -- --open
```

For a physical device, provide the host address reachable from that device with the Tauri CLI `--host` option. Tauri exposes this as `TAURI_DEV_HOST`; Vite binds to that exact address and configures the matching HMR WebSocket on port 1421. Ordinary desktop development remains loopback-only. Allow the development and HMR ports through the local firewall only on a trusted network.

## Build outputs

```powershell
# Installable APK
npm run android:build:apk

# Android App Bundle for store-distribution preparation
npm run android:build:aab
```

Tauri writes generated Gradle output below `src-tauri/gen/android/app/build/outputs/`. The AAB is not a Play Store release by itself. Configure and protect the owner's signing key outside the repository before any public release.

## CI build resilience

The Android acceptance workflow uses the open-source basic Gradle cache provider to reuse the Gradle user-home dependencies and wrapper between eligible GitHub Actions runs. The APK build command retries only recognizable Maven/HTTP 429 throttling responses, up to three total attempts with bounded backoff. Other build failures fail immediately; retries do not hide persistent failures or change dependency versions.

## Acceptance gate

Do not mark UCS 1.0-C complete until all of the following are evidenced on a clean checkout:

1. `npm ci`, `npm run build` and `npm run test:ui` pass.
2. `npm run android:init` succeeds using the checked-in configuration.
3. Android debug build succeeds for ARM64; other ABIs are validated separately if they are to be supported.
4. CI builds the ARM64 debug APK for owner-device testing and an x86_64 debug APK for emulator smoke testing. The emulator job installs the x86_64 APK, launches package `ai.bean.lyf` with Wi-Fi and mobile data disabled, confirms the app process remains alive, and uploads a screenshot plus UI hierarchy. This is a startup/offline smoke test, not visual sign-off.
5. The ARM64 APK is installed and launched on a physical Android device. Record device model, Android API level, ABI and exact source SHA.
6. Home, Create Studio, My Characters, Gallery, Pet Life, Pet Home and Settings fit narrow screens, support the soft keyboard and respect safe areas. Phone navigation must expose Home, Create, Pets and Pet Life directly, with every remaining workspace destination reachable from More. Review screenshots and manually exercise touch targets.
7. Companion records, creator profiles, Pet Life state and user-owned files survive app restart; no existing owner data is overwritten.
8. Core local features work on the physical device with Wi-Fi and mobile data disabled. The emulator smoke job provides an additional automated offline launch check.
9. Permission, dependency/license and release-signing reviews are complete before publishing an APK/AAB.

### Local database snapshots

Settings provides a native SQLite snapshot export separately from the portable companion-identity JSON package. The snapshot is created with SQLite `VACUUM INTO`, then reopened and checked with `PRAGMA integrity_check` before the app reports success. It includes records stored in the main SQLite database, such as companions, creator profiles, settings and Pet Life state. Model directories and any files stored outside SQLite are not included; keep separate copies of those assets where needed. The snapshot is a backup file, not an automated restore operation.

A successful web build, APK compile or emulator launch alone is not proof of a fully working Android app. A physical-device run, responsive layout review, storage/persistence checks and owner sign-off remain mandatory. Record the exact source SHA, device/API level, ABI, commands, test results and artifact checksum with any acceptance evidence.
