# WinTermVault — Forking & Implementation Plan

> **Companion Document**: See [WinTermVault Technical Specification Sheet](./WINTERMVAULT_SPEC.md) for architecture diagrams, color/typography tokens, SQLite schemas, VSS lifecycles, and IPC contracts.

This document provides the actionable, milestone-driven engineering plan to fork the **TermVault** repository into **WinTermVault** — a native Windows 10/11 `amd64` (`x86_64-pc-windows-msvc`) desktop backup application built with **Tauri v2 + Rust** and reusing TermVault's React 19 + Tailwind CSS v4 frontend.

---

## 1. Fork Strategy & Codebase Reuse Matrix

Instead of rewriting the frontend from scratch, WinTermVault forks this repository directly, introduces a Rust/Tauri workspace alongside the React app, and swaps browser-only services (`localVault.ts`, `cryptoEngine.ts`, `backupEngine.ts`, `googleAuth.ts`, `googleDrive.ts`) for a typed Tauri IPC client backed by the native Rust core.

### 1.1 Module Reuse & Adaptation Map

| Existing TermVault File | Disposition | Concrete Action in WinTermVault Fork |
| :--- | :--- | :--- |
| `src/index.css` | **Reuse + Extend** | Keep exact `#0B0E11` / `#12161C` / emerald palette, scanlines, and typography; add `Cascadia Mono` mono fallback, `--tv-win-accent` (`#38BDF8`), and Mica-aware `.sidebar-mica` transparency rules |
| `src/types/backup.ts` | **Reuse + Extend** | Preserve `EncryptedArchiveEnvelope`, `PortableEncryptedBundle` v1, and `StoredSnapshot` 1:1 for wire parity; add optional Windows fields (`platform`, `vssUsed`, `serviceStatus`, `SourceRoot`) |
| `src/components/OverviewView.tsx` | **Reuse + Minor Adaptation** | Keep 4-card KPI strip, progress bar, and 7:5 layout; add VSS toggle to Backup Runner and pass Windows `con0` props to `TerminalConsole` |
| `src/components/TerminalConsole.tsx` | **Adapt ("Windows Touch")** | Update header to `PS C:\ProgramData\WinTermVault · con0`, prompt to `PS <HOSTNAME>\vault>`, quick-action strip (`diff / backup / vss / verify / help`), and preserve history/scanlines |
| `src/components/StorageBreakdownChart.tsx` | **Reuse Verbatim** | Zero logic changes required |
| `src/components/ThroughputChart.tsx` | **Reuse Verbatim** | Zero logic changes required |
| `src/components/ConfirmDialog.tsx` | **Reuse Verbatim** | Keep mandatory confirmation guard for all destructive local/remote mutations |
| `src/components/GoogleSignInButton.tsx` | **Reuse Verbatim** | Wire click handler to `invoke('cloud_sign_in', { provider: 'google_drive' })` |
| `src/components/SourcesView.tsx` | **Adapt (Native NTFS)** | Replace `<input type="file">` with `tauri-plugin-dialog` native folder/file pickers, add Windows source presets, glob exclusion editor, and NTFS path filters (`C:\`, `%APPDATA%`) |
| `src/components/SnapshotsView.tsx` | **Adapt (Native Restore)** | Add VSS indicator, **Restore to Original Path** (with `.bak` guard), **Restore to Folder...** picker, and cross-OS Linux path remapping dialog |
| `src/components/CloudSyncView.tsx` | **Adapt (Desktop OAuth + Scheduler)** | Swap Firebase `User` prop for generic `CloudAccountInfo`, add Windows Service / Task Scheduler cadence editor, upload progress bar, and provider tabs (Google Drive active; OneDrive *Planned v1.1*) |
| `src/components/VaultEncryptionView.tsx` | **Adapt (NTFS + DPAPI)** | Replace IndexedDB copy with SQLite/NTFS vault path + **Open in Explorer**, add **DPAPI Unattended Auto-Unlock** toggle, manual **Run Chunk GC**, and native `.tva.enc.json` file picker |
| `src/App.tsx` | **Refactor (IPC Shell)** | Add custom 36px `WindowsTitlebar.tsx` component; replace direct service imports with `src/services/tauriBridge.ts` (`invoke` + `listen` event streams) |
| `src/services/cryptoEngine.ts` | **Port to Rust (`crates/wtv-core`)** | Keep `formatBytes` helper in TS; port AES-256-GCM, PBKDF2-SHA256, gzip, and SHA-256 chunking to Rust and verify against TermVault golden test vectors |
| `src/services/backupEngine.ts` & `localVault.ts` | **Port to Rust (`crates/wtv-core`)** | Replace IndexedDB with SQLite WAL + sharded NTFS `.tvc` chunk store and streaming NTFS/VSS walker |
| `src/services/googleAuth.ts` & `googleDrive.ts` | **Port to Rust (`crates/wtv-cloud`)** | Replace Firebase popup auth with RFC 8252 OAuth 2.0 + PKCE loopback listener, Windows Credential Manager token storage, and Drive v3 resumable uploads |
| `firebase-applet-config.json` | **Remove in Fork** | Not needed once desktop OAuth 2.0 PKCE replaces Firebase Auth |

---

## 2. Target Repository Layout (After Fork)

```text
WinTermVault/
├── crates/
│   ├── wtv-core/                 # Pure Rust crypto, 16 KiB CAS, SQLite catalog, diff/restore, .tva.enc.json I/O
│   ├── wtv-windows/              # Win32/COM VSS wrapper, DPAPI, CredMan, Named Pipe RPC, Task Scheduler
│   ├── wtv-cloud/                # CloudProvider trait + GoogleDriveProvider (v1.0) + OneDrive stub (v1.1)
│   ├── wtv-service/              # wintermvault-svc.exe Windows Service (SCM daemon + scheduler)
│   └── wtv-cli/                  # wtv.exe standalone PowerShell-friendly CLI binary
├── src-tauri/                    # Tauri v2 desktop host (wintermvault.exe)
│   ├── src/
│   │   ├── main.rs               # Window setup, Mica/Win10 fallback, System Tray, IPC commands
│   │   ├── ipc_client.rs         # Named Pipe client (with automatic in-process fallback for portable mode)
│   │   └── commands.rs           # Tauri #[tauri::command] handlers & streaming event emitters
│   ├── capabilities/default.json # Least-privilege Tauri v2 capability manifest
│   ├── icons/                    # Multi-res Windows .ico (16–256px), tray icon, PNGs
│   ├── tauri.conf.json           # x64 MSI/NSIS bundler config, custom frameless window, WiX fragments
│   └── Cargo.toml
├── src/                          # Forked TermVault React 19 + Tailwind CSS v4 frontend
│   ├── components/
│   │   ├── WindowsTitlebar.tsx   # New: 36px frameless Windows 11 chrome & native caption controls
│   │   └── ...                   # Reused & adapted TermVault views
│   ├── services/
│   │   └── tauriBridge.ts        # New: Typed invoke/listen wrapper replacing browser services
│   └── types/backup.ts           # Extended shared types
├── docs/
│   ├── WINTERMVAULT_SPEC.md
│   └── WINTERMVAULT_IMPLEMENTATION_PLAN.md
├── .github/workflows/
│   └── build-windows-x64.yml     # CI: Rust tests, TS lint, cross-OS crypto parity test, amd64 MSI/NSIS build
├── Cargo.toml                    # Rust Cargo workspace root
└── package.json
```

---

## 3. Prerequisites & Local Development Environment (Windows `amd64`)

Developers building WinTermVault locally require:
1. **OS**: Windows 10 (21H2+) or Windows 11 x64 (`amd64`).
2. **Rust Toolchain**: `rustup default stable-x86_64-pc-windows-msvc` (Rust `1.82+`).
3. **Visual Studio Build Tools 2022**: "Desktop development with C++" workload + **Windows 11 SDK** (provides `vss.h`/COM libs and MSVC linker).
4. **Node.js 20+ & Tauri CLI v2**: `npm install -D @tauri-apps/cli@^2`.
5. **WebView2 Runtime**: Pre-installed on Windows 11; Evergreen Bootstrapper bundled automatically by Tauri for Windows 10.
6. **Installer Tooling**: WiX Toolset v4 (MSI) and NSIS v3 (handled automatically by `tauri build` on Windows).
7. **Google Cloud OAuth Desktop Client**: Create a "Desktop app" OAuth 2.0 Client ID in Google Cloud Console with the Google Drive API enabled (`drive.file` scope).

---

## 4. Phased Implementation Roadmap

### Phase 0 — Fork Initialization & Tauri v2 Desktop Shell (`amd64`)
**Objective**: Boot the existing TermVault React UI inside a native Windows `amd64` Tauri v2 window with the "Windows Touch" chrome.

- [ ] Fork the TermVault repository into `WinTermVault`, remove browser-only Firebase config, and initialize the Cargo workspace (`Cargo.toml` + `src-tauri/`).
- [ ] Configure `src-tauri/tauri.conf.json` for `targets: ["msi", "nsis"]`, `decorations: false`, min window size `1080×720`, default `1360×860`, and multi-size Windows `.ico` branding assets.
- [ ] Build `src/components/WindowsTitlebar.tsx` with `data-tauri-drag-region`, `WinTermVault / <Section>` breadcrumb, native Minimize / Maximize / Close caption buttons, and Win11 rounded corners + Snap Layout support.
- [ ] Apply optional Windows 11 Dark Mica translucency (`window-vibrancy`) strictly to the 240px sidebar rail, with automatic solid `#0E1217` fallback on Windows 10 or when transparency is disabled.
- [ ] Implement the Windows System Tray (`tauri::tray::TrayIconBuilder`) with context menu actions (`Open`, `Run Incremental`, `Sync Pending`, `Lock Vault`, `Quit`) and minimize-to-tray preference.
- [ ] Create `src/services/tauriBridge.ts` stubbing the typed IPC contract so all 5 views render cleanly in WebView2.

**Exit Criteria**: `npm run tauri dev` launches a crisp, frameless Windows 11/10 desktop window displaying the full TermVault layout with working native window controls, Mica sidebar on Win11, and zero console errors.

---

### Phase 1 — Rust Cryptographic Engine & Cross-Platform Parity (`crates/wtv-core`)
**Objective**: Port TermVault's cryptographic pipeline and content-addressed chunk store to Rust and prove bit-for-bit interoperability with Linux TermVault.

- [ ] Implement `wtv-core::crypto` matching `src/services/cryptoEngine.ts` exactly:
  - Fixed `16,384`-byte chunker (including 0-byte empty-file edge case).
  - `SHA-256` hex hashing (`sha2` with `amd64` SHA-NI target features).
  - `gzip` pre-encryption compression (`flate2`).
  - `PBKDF2-HMAC-SHA256` (`150,000` iterations, 16-byte `getrandom` salt) + `AES-256-GCM` (12-byte IV, `aes-gcm` crate).
  - `TERMVAULT_KEY_SENTINEL_OK` sentinel generator/verifier and `zeroize` memory scrubbing.
- [ ] Implement `wtv-core::bundle` for `PortableEncryptedBundle` v1 (`.tva.enc.json`) streaming serialization and deserialization.
- [ ] Implement `wtv-core::catalog` using `rusqlite` (bundled SQLite 3 in WAL mode) with the schema in Section 5.2 of the Spec Sheet, sharded NTFS chunk writes (`chunks/ab/cd/<hash>.tvc` with atomic temp-rename), and orphan chunk garbage collection.
- [ ] **Golden Vector Interoperability Test Suite**:
  - Export a real `.tva.enc.json` archive generated by the browser/Linux **TermVault** app and commit it under `crates/wtv-core/tests/fixtures/`.
  - Assert that Rust `wtv-core` decrypts, verifies every AES-GCM tag + SHA-256 hash, and reconstructs every file identically.
  - Assert that a `.tva.enc.json` archive created by `wtv-core` imports, decrypts, and verifies cleanly inside the original TermVault web app.

**Exit Criteria**: 100% passing unit and cross-platform round-trip tests; zero memory leaks of plaintext passphrases after `lock()`.

---

### Phase 2 — Native NTFS Engine, VSS Integration & Restore (`crates/wtv-windows` + UI)
**Objective**: Wire real Windows filesystems, locked-file VSS snapshots, live `con0` console streaming, and safe file restores into the UI.

- [ ] Implement parallel NTFS directory walker (`ignore` / `walkdir`) with `\\?\` extended-length path handling, smart default exclusions (`pagefile.sys`, `hiberfil.sys`, `node_modules`, `%TEMP%`), and NTFS reparse point / junction loop prevention.
- [ ] Implement fast-path change detection (mtime + size pre-filter with full SHA-256 verification on changed entries) for `backup_compute_diff` and incremental snapshots.
- [ ] Build `wtv-windows::vss` using the `windows` crate (`Win32::Storage::Vss` + COM):
  - Volume grouping, `IVssBackupComponents` lifecycle, `DoSnapshotSet`, `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopyN\` path rewriting, RAII `Drop` teardown guard, and graceful unelevated fallback.
- [ ] Implement streaming backup runner emitting throttled `backup:progress` (max 30 Hz) and `backup:log` events to `OverviewView` and `TerminalConsole` (`con0`).
- [ ] Adapt `SourcesView.tsx` to use native Windows folder/file pickers, real drag-and-drop paths, Windows workstation presets, and glob exclusion editing.
- [ ] Adapt `SnapshotsView.tsx` with native **Restore to Original Path** (auto-creating `.wtv.bak` before overwriting existing files), **Restore to Folder...**, and cross-OS Linux→Windows path remapping.
- [ ] Wire `con0` interactive CLI commands (`help`, `status`, `diff`, `ls`/`dir`, `backup`, `verify`, `vss status`, `clear`/`cls`).

**Exit Criteria**: Can back up a directory containing an actively locked file (e.g., an open SQLite DB or Excel/PST file locked with exclusive handle) via VSS, verify every chunk, and restore the file byte-for-byte.

---

### Phase 3 — Windows Service (`WinTermVaultSvc`), Task Scheduler & DPAPI
**Objective**: Enable reliable unattended background backups, elevated VSS without elevating the GUI, and Windows-native notifications.

- [ ] Build `crates/wtv-service` (`wintermvault-svc.exe`) using the `windows-service` crate registering `WinTermVaultSvc` with Windows Service Control Manager (SCM).
- [ ] Implement Named Pipe JSON-RPC server (`\\.\pipe\WinTermVaultDaemon`) protected by a restrictive SDDL security descriptor (`SY` + `BA` + installing user SID) and connect `src-tauri/src/ipc_client.rs` with seamless fallback to in-process execution in Portable Mode.
- [ ] Implement `wtv-windows::dpapi` (`CryptProtectData` / `CryptUnprotectData`) for opt-in unattended vault auto-unlock, exposed in `VaultEncryptionView.tsx` with clear security explanation and instant revoke button.
- [ ] Implement internal service scheduler + non-admin **Windows Task Scheduler** fallback (`ITaskService` COM API registering tasks under `\WinTermVault\`) for recurring incremental/full backups.
- [ ] Integrate native **Windows Toast Notifications** summarizing unattended runs and linking directly to the new snapshot on click.
- [ ] Build `crates/wtv-cli` (`wtv.exe`) sharing the exact same Named Pipe RPC client with `--json` output for PowerShell scripts.

**Exit Criteria**: Scheduled backup executes while the GUI is closed (and while locked at the Windows sign-in screen in Service Mode), captures locked files via VSS, writes the encrypted snapshot, and fires a Toast notification upon sign-in.

---

### Phase 4 — Cloud Sync v1.0: Google Drive Desktop OAuth & Resumable Uploads (`crates/wtv-cloud`)
**Objective**: Replace browser Firebase popups with production-grade desktop Google Drive v3 synchronization behind the pluggable `CloudProvider` trait.

- [ ] Define `CloudProvider` async trait in `crates/wtv-cloud` and scaffold the `onedrive` feature stub for v1.1.
- [ ] Implement `GoogleDriveProvider`:
  - RFC 8252 Desktop OAuth 2.0 Authorization Code + PKCE loopback listener (`127.0.0.1:0`) requesting only `https://www.googleapis.com/auth/drive.file` + `openid email profile`.
  - Store refresh tokens exclusively in **Windows Credential Manager** (`wtv-windows::credman`), auto-refreshing access tokens transparently on expiry.
  - Reuse shared **`TermVault Backups`** folder discovery, `appProperties` indexing, and `.tva.enc.json` naming.
  - Implement multipart upload (`<= 5 MB`) and Google Drive Resumable Upload (`> 5 MB`, 4 MiB chunks with retry & live `cloud:progress` events).
- [ ] Adapt `CloudSyncView.tsx` to connect via Tauri IPC, preserve mandatory `ConfirmDialog` safeguards on every remote overwrite or delete, and render the provider switcher bar (`Google Drive` active; `OneDrive` labeled *Planned v1.1*).
- [ ] Wire post-backup `autoSyncOnBackup` and scheduled sync inside `WinTermVaultSvc`.

**Exit Criteria**: Unattended scheduled backup automatically uploads a >20 MB encrypted `.tva.enc.json` bundle via resumable upload to Google Drive, survives a simulated network drop, and can be pulled and decrypted on Linux TermVault.

---

### Phase 5 — Packaging, Authenticode Signing, CI/CD & QA (`amd64`)
**Objective**: Produce installable, signed, production-ready Windows x64 (`amd64`) binaries and automated release verification.

- [ ] Author WiX v4 custom fragment for the MSI installer (`src-tauri/wix/`) to:
  - Install `wintermvault.exe`, `wintermvault-svc.exe`, and `wtv.exe`.
  - Optionally register and start `WinTermVaultSvc` with delayed auto-start and crash recovery (`sc failure` restart after 10s).
  - Add `wtv.exe` install directory to system `PATH` (opt-in checkbox).
  - Cleanly stop and unregister `WinTermVaultSvc` on uninstall while preserving user vault data unless "Remove vault data" is explicitly checked.
- [ ] Configure NSIS installer (`x64-setup.exe`) and portable archive (`x64_portable.zip`) targets.
- [ ] Create `.github/workflows/build-windows-x64.yml` on `windows-latest`:
  - Run `npm run lint` (`tsc --noEmit`), `cargo clippy --workspace -- -D warnings`, `cargo test --workspace` (including cross-OS `.tva.enc.json` parity suite).
  - Build `x86_64-pc-windows-msvc` release artifacts and sign with Authenticode (`signtool.exe` + RFC 3161 timestamp) on tagged releases.
- [ ] Execute final Windows QA verification matrix (Section 5 below).

**Exit Criteria**: Clean install, upgrade, and uninstall on both Windows 10 (22H2 x64) and Windows 11 (23H2/24H2 x64) with passing verification across all test scenarios.

---

### Phase 6 — Post-v1.0 Roadmap: Microsoft OneDrive (`v1.1`)
**Objective**: Enable OneDrive cloud synchronization with minimal code surface by implementing the existing `CloudProvider` trait.

- [ ] Implement `OneDriveProvider` in `crates/wtv-cloud/src/onedrive.rs`:
  - Microsoft Identity Platform OAuth 2.0 + PKCE loopback (`Files.ReadWrite.AppFolder`, `offline_access`, `User.Read`).
  - Refresh token persisted in Windows Credential Manager (`WinTermVault:OneDrive:<account_id>`).
  - Microsoft Graph API folder/list/download/delete under `/me/drive/special/approot:/TermVault Backups/`.
  - Graph `createUploadSession` resumable chunked uploads for archives `> 4 MiB`.
- [ ] Enable the OneDrive tab in `CloudSyncView.tsx` and allow users to select Google Drive, OneDrive, or dual-destination sync per schedule.
- [ ] Add optional **Windows Hello (Biometric / PIN)** vault unlock via `Windows.Security.Credentials.KeyCredentialManager` wrapping the local vault key.

---

## 5. Verification & QA Test Matrix (`amd64`)

| Category | Test Case | Pass Criteria |
| :--- | :--- | :--- |
| **Crypto Parity** | Linux TermVault → WinTermVault archive import | Decrypts, validates AES-GCM tags + SHA-256 hashes, prompts Windows target folder on restore |
| **Crypto Parity** | WinTermVault → Linux TermVault archive import | Imports into TermVault IndexedDB, inspects manifest, and decrypts files cleanly |
| **VSS Locked Files** | Backup active SQLite WAL DB & exclusively locked file | VSS shadow copy succeeds; file backed up without `ERROR_SHARING_VIOLATION`; shadow copy deleted cleanly on finish |
| **VSS Fallback** | Run backup in unelevated Portable Mode with locked file | Logs `WARN` in `con0`, skips locked file cleanly without crashing, reports skipped count in summary |
| **NTFS Edge Cases** | Paths > 280 chars, Unicode filenames, NTFS directory junctions | Backed up via `\\?\` prefix; junctions do not cause infinite recursion |
| **Service & IPC** | Unattended scheduled backup at Windows lock screen | `WinTermVaultSvc` completes backup + Drive sync; unauthorized local user blocked from Named Pipe by SDDL |
| **Cloud Safety** | Remote overwrite & remote delete in Google Drive | `ConfirmDialog` blocks mutation until explicitly confirmed; `401` auto-refreshes token seamlessly |
| **Crash Recovery** | Kill process (`taskkill /F`) mid-backup | `vault.db` remains valid; next GC sweep deletes partial unreferenced `.tvc` chunks |
| **Visual Parity** | Windows 11 (Mica on/off, 100%/125%/150% DPI) & Windows 10 | Custom 36px titlebar aligns cleanly, zero horizontal overflow, Win10 falls back to solid `#0E1217` sidebar |
| **Performance** | 1 GB mixed dataset (10,000 files) full + incremental run | Full encrypt `>= 180 MB/s`; incremental scan `< 2s` with `>= 95%` dedup reuse |

---

## 6. Key Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **VSS Writer Timeouts / Antivirus Interference** | Snapshot creation delays or `VSS_E_WRITERERROR_RETRYABLE` errors | Implement bounded retry (up to 2 attempts with 5s backoff) and configurable VSS timeout (`60s`) with automatic direct-read fallback option |
| **Windows SmartScreen Warnings on New Binaries** | Users hesitate to install unsigned `.msi` / `.exe` | Sign all release binaries and installers with an EV/OV Authenticode certificate and publish SHA-256 checksums on GitHub Releases |
| **Large `.tva.enc.json` JSON Memory Pressure** | Multi-GB single-file JSON bundles could spike RAM if loaded into memory at once | Stream bundle assembly directly to disk in `exports/` using `serde_json` streaming writers and upload via Google Drive resumable file streams; plan compact binary `.tva2` streaming archive format in v2.0 if users regularly back up >10 GB per single snapshot |
| **Windows 10 Missing WebView2 Runtime** | App fails to launch on stripped Win10 installs | Enable Tauri's `webviewInstallMode: { type: "embedBootstrapper" }` in `tauri.conf.json` so MSI/NSIS auto-installs WebView2 silently if missing |
