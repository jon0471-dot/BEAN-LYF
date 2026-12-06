# BEAN LYF platform and GitHub distribution plan

## Target applications

| Platform | Native shell | First target | Required proof |
|---|---|---|---|
| Windows desktop | Existing Tauri 2 + Rust | NSIS installer | Clean install, launch, upgrade, uninstall, data preservation |
| Android | Tauri 2 Android | APK for owner testing; AAB for store distribution | Emulator and physical-device tests, permissions, lifecycle, offline operation |
| iOS | Tauri 2 iOS | TestFlight candidate | macOS/Xcode signing, simulator and physical-device tests |

The shared frontend and creator contracts should be reused. Platform-specific capabilities (file picker, filesystem, lifecycle, notifications, floating companion window) must be behind small capability adapters. The Windows transparent floating companion surface is not assumed to work identically on mobile.

## Android bring-up checklist

1. Install Tauri 2 Android prerequisites and initialize the Android target in a clean branch.
2. Confirm the Android package identifier, app label, versioning and icons.
3. Run frontend type-check and production build.
4. Build a debug APK and install it on an emulator.
5. Verify navigation, text entry, keyboard behavior, safe areas, touch targets, image picking, local storage and app restart.
6. Verify that no network service or BEAN-hosted inference is required for core identity creation.
7. Run release-mode build, dependency/license review and permission review before producing a signed APK/AAB.
8. Keep signing keys out of the repository and GitHub logs. Release signing secrets belong only in protected GitHub Actions secrets or the owner's secure local environment.

## GitHub release contract

- CI artifacts are temporary test outputs, not product releases.
- A public versioned GitHub Release is created only from a reviewed commit after the matching platform acceptance workflow succeeds.
- Attach only platform artifacts built from that release tag/commit.
- Include SHA-256 checksums, source commit, build date, supported OS/architecture and known limitations.
- Never relabel an old artifact as a new build.
- Keep Windows NSIS, Android APK/AAB and iOS packages separate.
- Do not publish a Windows installer while required original branding masters or installer gates are failing.

## Current Windows blocker

The Windows workflow requires these original owner-approved masters:
- app/public/branding/bean-lyf-logo-dark.png (830×497)
- app/public/branding/bean-lyf-logo-light.png (435×132)
- app/public/branding/bean-lyf-app-icon.png (512×512)

Do not bypass the validator or generate replacements without the owner's explicit approval. The previous successful installer is not the current main build and must not be presented as the UCS update.
