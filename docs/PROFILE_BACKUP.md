# Offline profile backup and recovery

Use the separate Windows command-line tool when BEAN LYF and the knowledge importer are closed. It reads a local profile and produces a new folder. The backup is **unencrypted** and can contain personal conversations, private documents, character prompts and artwork. Select private storage and keep the printed manifest digest in a separate trusted location. Do not upload a personal backup to GitHub.

## What it copies

| Included when present | Excluded |
| --- | --- |
| Companion SQLite database, identities, revisions, approvals and native preferences | Browser storage, browser caches, cookies and credentials |
| Local conversation database and job history | Unsaved in-memory conversations |
| Knowledge registry, sources, search index, router checkpoints and releases | Standalone training experiments outside the profile |
| Generated LAXII PNGs and JSON metadata | External references, arbitrary imports and unrelated files |
| Native project files, narration WAVs and project manifests | Build scripts and files added manually to projects |
| Saved Notepad copies and exported portrait MP4 and OBJ files in app data | Documents elsewhere on the computer |
| A file inventory and SHA-256 receipt | Runtime binaries, model weights, older backups and recovery folders |

The tool preserves existing bytes. A verified copy of a malformed media file remains malformed. Saved projects and approved artwork undergo their own validation when reopened. Preserve independent copies of any external files that matter.

## Create and verify

Run PowerShell in the folder containing the release tools. The desktop normally uses the following profile folder. Both arguments must be existing absolute local directories. The output parent must be outside the input folder.

~~~powershell
$source = Join-Path $env:APPDATA 'ai.bean.lyf'
$storage = Join-Path $env:LOCALAPPDATA 'BEAN LYF backups'
New-Item -ItemType Directory -Force -Path $storage | Out-Null
$receipt = .\bean-profile.exe backup $source $storage | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Backup failed' }
$receipt | Format-List
.\bean-profile.exe verify $receipt.folder $receipt.manifest_sha256
if ($LASTEXITCODE -ne 0) { throw 'Verification failed' }
~~~

For long-term recovery, retain the whole backup folder, including **bean-profile-v1.json**. Save the receipt separately. A digest detects changes only when the expected digest itself is trustworthy. Verification rereads all recognized files, compares their bytes with the inventory and checks SQLite integrity, foreign keys and required schema elements.

## Recover separately

The following command uses the receipt from the previous example. In a new PowerShell session supply the saved folder and digest explicitly.

~~~powershell
$restored = .\bean-profile.exe restore $receipt.folder $storage $receipt.manifest_sha256 | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Restore failed' }
$restored | Format-List
~~~

Each successful restore creates a separate **bean-recovered-** folder with a unique ID. The application continues using its existing profile. No files are installed, overwritten or automatically activated. Keep the original profile and backup while reviewing the recovery.

Close the desktop and all writers before retrying a database sidecar warning. Allow SQLite to finish normally. Never delete journal or WAL files to bypass the warning. The tool rejects links, junctions, unexpected database versions and regular files with multiple hard links. It limits a profile to 10,000 selected files and 32 GiB, with an 8 GiB limit per database. Backup and restore read the source again and verify staged copies before publishing.

## Build from source

From the repository root, run these commands in PowerShell.

~~~powershell
Set-Location app\src-tauri
cargo build --locked --release -p bean-profile
cargo test --locked -p bean-profile
cargo test --locked -p bean-lyf-desktop cold_backup
~~~
