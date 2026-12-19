# WinTermVault — Technical Specification Sheet

| Field | Value |
| :--- | :--- |
| **Product Name** | **WinTermVault** |
| **Upstream Origin** | Fork of **TermVault** (Linux / Web Crypto React Application) |
| **Target Platform** | Windows 10 (21H2+) & Windows 11 — **x86_64 (`amd64` / `x86_64-pc-windows-msvc`)** |
| **Runtime Architecture** | Tauri v2 Desktop Shell (WebView2) + Rust Native Core + Windows Service (`WinTermVaultSvc`) |
| **Frontend Stack** | React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons (shared with TermVault) |
| **Cloud Sync (v1.0)** | Google Drive REST API v3 (`drive.file` scope, Desktop OAuth 2.0 + PKCE) |
| **Cloud Sync (v1.1 Planned)** | Microsoft OneDrive (Microsoft Graph API via pluggable `CloudProvider` trait) |
| **Archive Wire Format** | `termvault-aes256gcm-v1` / `PortableEncryptedBundle` v1 (`.tva.enc.json`) — 100% cross-compatible with TermVault |
| **Document Version** | 1.0.0 |

---

## 1. Executive Summary & Product Goals

**WinTermVault** is a native Windows `amd64` encrypted incremental backup application forked from **TermVault**. It preserves TermVault's distinctive visual identity—pairing a retro phosphor terminal console with crisp dark operational cards—while replacing browser-bound storage and simulated paths with native Windows capabilities:

1. **Native NTFS File & Folder Backups**: Full streaming filesystem traversal with `\\?\` long-path support (>260 chars), parallel SHA-256 content-addressed deduplication (16 KiB blocks), and hardware-accelerated `AES-256-GCM` encryption in Rust.
2. **Locked-File Capture via Volume Shadow Copy (VSS)**: Transparently snapshots active NTFS volumes via Windows VSS (`IVssBackupComponents`) so open files (databases, PST archives, IDE workspaces, browser profiles) back up cleanly without sharing violations.
3. **Unattended Automation via Windows Service & Task Scheduler**: Runs scheduled incremental backups and cloud syncs reliably in the background via `WinTermVaultSvc` (or a per-user Windows Task Scheduler fallback for non-admin installations), paired with a System Tray icon and native Windows Toast notifications.
4. **Zero-Knowledge Cross-Platform Interoperability**: Encrypted `.tva.enc.json` bundles produced on **WinTermVault** decrypt and verify identically on Linux **TermVault** (and vice versa) inside the same Google Drive `TermVault Backups` folder.
5. **Extensible Cloud Layer**: Ships with **Google Drive v3** in v1.0 behind a clean `CloudProvider` trait so **Microsoft OneDrive** can be added in v1.1 without touching the UI shell, backup engine, or vault schema.

---

## 2. System Architecture & Process Topology

WinTermVault splits user interface rendering from privileged Windows filesystem operations to preserve drag-and-drop usability (avoiding Windows UIPI restrictions on elevated GUIs) while still supporting VSS and unattended background execution.

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│                      WinTermVault Desktop UI (amd64)                           │
│           wintermvault.exe · Tauri v2 (WebView2) · React 19 + Tailwind v4      │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────────────┐  │
│  │ Custom Win11     │  │ Operational Views│  │ Interactive Console (con0)   │  │
│  │ Titlebar + Tray  │  │ Overview/Sources │  │ PS C:\ProgramData\WinTerm... │  │
│  │ (Mica / Solid)   │  │ Snapshots/Cloud  │  │ + Real-time Log Stream       │  │
│  └────────┬─────────┘  └────────┬─────────┘  └──────────────┬───────────────┘  │
│           └─────────────────────┴─────────────┬─────────────┘                  │
│                            Tauri IPC (invoke / listen)                         │
└───────────────────────────────────────────────┼────────────────────────────────┘
                                                │
                      Named Pipe: \\.\pipe\WinTermVaultDaemon
                 (SDDL ACL: SYSTEM + Administrators + Installing User)
                                                │
                                                ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│                 WinTermVault Native Core & Service (Rust · amd64)              │
│       wintermvault-svc.exe (Windows Service) OR in-process fallback worker     │
│                                                                                │
│  ┌───────────────────────┐  ┌──────────────────────┐  ┌─────────────────────┐  │
│  │ Backup & Dedup Engine │  │ Crypto Pipeline      │  │ Windows OS Layer    │  │
│  │ • Walkdir + Excludes  │  │ • PBKDF2-SHA256 150k │  │ • VSS COM Snapshot  │  │
│  │ • 16 KiB SHA-256 CAS  │  │ • AES-256-GCM (NI)   │  │ • Win Service (SCM) │  │
│  │ • Delta Diff & Verify │  │ • Gzip (flate2)      │  │ • Task Scheduler    │  │
│  │ • Chunk GC & Restore  │  │ • DPAPI Key Sealing  │  │ • CredMan / Toasts  │  │
│  └───────────┬───────────┘  └───────────┬──────────┘  └──────────┬──────────┘  │
│              └──────────────────────────┼────────────────────────┘             │
│                                         ▼                                      │
│  ┌──────────────────────────────────────┴───────────────────────────────────┐  │
│  │                  Persistence & Cloud Synchronization                     │  │
│  │  ┌────────────────────────────────────┐  ┌────────────────────────────┐  │  │
│  │  │ Local NTFS Vault                   │  │ CloudProvider Trait        │  │  │
│  │  │ • SQLite WAL (vault.db)            │  │ • v1.0: GoogleDriveProvider│  │  │
│  │  │ • Sharded CAS (chunks/ab/cd/*.tvc) │  │   (OAuth2 PKCE + drive.file│  │  │
│  │  │ • Portable .tva.enc.json I/O       │  │    + Resumable Uploads)    │  │  │
│  │  └────────────────────────────────────┘  │ • v1.1: OneDriveProvider   │  │  │
│  │                                          │   (Microsoft Graph API)    │  │  │
│  │                                          └────────────────────────────┘  │  │
│  └──────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────┘
```

### Execution Modes
| Mode | Install Scope | Elevation | VSS Support | Unattended When Logged Out |
| :--- | :--- | :--- | :--- | :--- |
| **Service Mode (Recommended)** | Machine-wide (`MSI` / `NSIS`) | `WinTermVaultSvc` runs as `LOCAL SYSTEM`; UI runs unelevated | Full NTFS VSS | Yes (`WinTermVaultSvc` scheduler) |
| **User / Portable Mode** | Per-user (`%LOCALAPPDATA%` or portable `.exe`) | Standard user (optional on-demand UAC helper for VSS) | Optional via UAC elevation prompt; graceful direct-read fallback | While logged in (Task Scheduler user task) |

---

## 3. Visual Design System & "Windows Touch" UI Specification

WinTermVault retains TermVault's exact visual foundation—high-contrast obsidian surfaces, hairline borders, tabular monospace telemetry, emerald phosphor highlights, and scanline console—while integrating native Windows 11 desktop ergonomics.

### 3.1 Color & Surface Tokens (Tailwind CSS v4)

| Token / Role | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--tv-bg-canvas` | `#0B0E11` | Primary application workspace & input wells |
| `--tv-bg-sidebar` | `#0E1217` (Win11 Mica tint: `rgba(14, 18, 23, 0.82)`) | 240px left navigation rail; falls back to solid `#0E1217` on Windows 10 or when transparency is disabled |
| `--tv-bg-card` | `#12161C` | Operational metric cards, tables, modals |
| `--tv-bg-console` | `#090C0F` | Retro phosphor `con0` terminal buffer with `.terminal-scanlines` |
| `--tv-bg-console-bar` | `#10141A` | Console header bar & interactive prompt strip (`#0C1015`) |
| `--tv-border-subtle` | `#1E242D` | Dividers, header rules, sidebar rail border |
| `--tv-border-card` | `#222933` | Primary card borders (`#2B3442` on interactive buttons/inputs) |
| `--tv-primary` | `#10B981` (`emerald-500`) / `#34D399` (`emerald-400`) | Brand primary CTA (`#07110C` foreground), active nav, verified/synced status, terminal cursor |
| `--tv-win-accent` | `#38BDF8` (`sky-400`) | **Windows Touch Accent**: VSS active indicator, Windows Service health telemetry, `ENC` crypto log tag, subtle active-window focus edge (strictly secondary to emerald) |
| `--tv-text-primary` | `#E6EDF3` | Primary copy, headings, monospace paths |
| `--tv-text-secondary` | `#C9D1D9` | Tabular values, secondary actions |
| `--tv-text-muted` | `#8B949E` / `#6E7681` | Labels, timestamps, metadata |
| `--tv-status-warn` | `#FBBF24` (`amber-400`) | Modified files, local-only snapshots, vault locked banner |
| `--tv-status-danger` | `#F87171` (`red-400`) | Destructive confirmation buttons, failed verification, errors |

### 3.2 Typography
- **Display / Headings**: `"Plus Jakarta Sans", "Segoe UI Variable Display", -apple-system, sans-serif`
- **Body / UI Controls**: `"DM Sans", "Segoe UI Variable Text", -apple-system, sans-serif`
- **Monospace / Console / Paths**: `"JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, monospace`
- All numeric metrics (sizes, dedup percentages, throughput, counts) MUST apply `tabular-nums`.

### 3.3 The "Windows Touch" Chrome & Desktop Ergonomics
1. **Custom Frameless Windows 11 Titlebar (36px height)**:
   - Replaces the default OS titlebar (`decorations: false` in Tauri) while retaining Windows 11 rounded corners (`DWMWA_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND`) and Snap Layouts (`WM_NCHITTEST` maximize button hit-testing).
   - **Left**: Custom WinTermVault emerald phosphor window icon + `WinTermVault / <Current Section>` breadcrumb (`data-tauri-drag-region`).
   - **Right**: Compact **Run Backup** primary button, subtle `VSS` + `Service` status readout (plain monospace text, no noisy pill clutter), and native Windows caption controls (`Minimize`, `Maximize/Restore`, `Close` with `#C42B1C` hover on Close).
2. **Optional Windows 11 Dark Mica Backdrop**:
   - Applied via `window-vibrancy` (`apply_mica(&window, Some(true))`) exclusively behind the 240px left sidebar rail (`#0E1217/82`), keeping all operational cards and the `con0` console completely opaque (`#12161C` / `#090C0F`) for maximum contrast and readability.
3. **PowerShell-Flavored Retro Console (`con0`)**:
   - Header: `PS C:\ProgramData\WinTermVault · con0 · <N> lines`
   - Prompt: `PS <HOSTNAME>\vault>` in `#34D399` emerald phosphor with blinking block cursor.
   - Quick-action strip: `diff / backup / vss / verify / help`.
4. **System Tray & Native Windows Toasts**:
   - Closing the main window minimizes to the Windows System Tray (configurable in Vault settings) when `WinTermVaultSvc` or scheduled sync is active.
   - Tray context menu: **Open WinTermVault**, **Run Incremental Backup**, **Sync Pending to Google Drive**, **Lock Vault**, **Quit**.
   - Windows Toast notifications (via `tauri-plugin-notification` / WinRT Toast XML) fire on unattended backup completion, VSS warnings, or Drive auth expiry.

### 3.4 View-by-View Adaptation Matrix (From TermVault)
| View | TermVault Baseline | WinTermVault Adaptation |
| :--- | :--- | :--- |
| **Shell (`App.tsx`)** | Web sidebar + sticky 56px header | Custom 36px Windows titlebar + 240px Mica-tinted sidebar showing `COMPUTERNAME`, `WinTermVaultSvc` state, and Drive link |
| **Overview (`OverviewView`)** | 4 KPI cards, Backup Runner, `tty0`, Storage chart, Recent Snapshots | Adds **VSS Snapshot** checkbox next to `Incremental / Full` toggle, `con0` PowerShell-styled console, and NTFS vault disk footprint |
| **Sources & Files (`SourcesView`)** | Browser file inputs + simulated Linux paths + inline editor | Native Windows folder/file picker (`tauri-plugin-dialog`), real NTFS drag-and-drop paths, Windows source presets, glob exclusion editor (`.gitignore` style), and read-only/live file preview (inline editing optional/guarded so users don't accidentally alter live OS configs) |
| **Snapshots (`SnapshotsView`)** | Snapshot list, manifest inspector, verify, Drive upload, `.tva.enc.json` export | Adds **VSS badge/column** indicator, native **Restore to Original Path** (with `.bak` backup) and **Restore to Folder...** picker, plus cross-OS Linux path remapping when restoring Linux TermVault archives |
| **Cloud Sync (`CloudSyncView`)** | Firebase popup Google Sign-In, auto-sync toggle, 5m/15m/60m timer, remote list | Desktop OAuth 2.0 loopback Google Sign-In, Windows Service / Task Scheduler backup+sync schedule builder, resumable upload progress, and provider selector tab (Google Drive active; OneDrive marked *Planned v1.1*) |
| **Vault Encryption (`VaultEncryptionView`)** | Passphrase lock/rotate, IndexedDB stats, hostname, gzip toggle, import/wipe | Displays NTFS vault path (`%ProgramData%\WinTermVault\vault`) with **Open in Explorer** button, **Windows DPAPI Auto-Unlock** toggle for unattended Service backups, SQLite/CAS footprint & **Run Chunk GC** action, and `.tva.enc.json` native file import |

---

## 4. Cryptographic Specification & Cross-Platform Wire Parity

WinTermVault MUST maintain bit-for-bit cryptographic interoperability with TermVault's `src/services/cryptoEngine.ts` so encrypted archives move seamlessly between Linux and Windows.

### 4.1 Algorithm Parameters (`termvault-aes256gcm-v1`)
| Parameter | Exact Value | Rust Crate Implementation |
| :--- | :--- | :--- |
| **Envelope Format ID** | `"termvault-aes256gcm-v1"` | Serialized JSON struct (`serde`) |
| **Content Chunk Size** | `16,384` bytes (`16 KiB`) fixed block splitting | `slice::chunks(16384)` (empty file yields 1 zero-length chunk, matching TermVault) |
| **Content Digest** | `SHA-256` lowercase hex (64 chars) | `sha2` crate (SHA-NI hardware accelerated on `amd64`) |
| **Pre-Encryption Compression** | `gzip` (RFC 1952) or `none` | `flate2::write::GzEncoder` / `GzDecoder` |
| **Key Derivation Function** | `PBKDF2-HMAC-SHA256`, **`150,000` iterations**, 256-bit derived key | `pbkdf2::pbkdf2_hmac::<Sha256>` |
| **Salt** | 16 random bytes (128-bit) per envelope via OS CSPRNG | `getrandom` (`BCryptGenRandom` on Windows) |
| **Cipher & Nonce** | `AES-256-GCM`, 12 random bytes (96-bit IV), 16-byte auth tag appended to ciphertext | `aes-gcm` crate (AES-NI hardware accelerated on `amd64`) |
| **Sentinel Check Plaintext** | UTF-8 `"TERMVAULT_KEY_SENTINEL_OK"` (uncompressed) | Used to validate unlock passphrase without decrypting manifests |

### 4.2 `PortableEncryptedBundle` (v1) Wire Schema & Cross-OS Compatibility
The `.tva.enc.json` bundle structure MUST remain identical to `src/types/backup.ts`:
- `bundleVersion`: `1`
- `snapshotId`: `snap-YYYYMMDD-HHMMSS-<4hex>` (UTC)
- `label`, `hostname`, `mode` (`"incremental" | "full"`), `parentId`, `createdAt`, `manifestSha256`
- `stats`: all 15 telemetry fields (`fileCount`, `addedCount`, `modifiedCount`, `unchangedCount`, `deletedCount`, `totalRawBytes`, `newDeltaBytes`, `storedEncryptedBytes`, `dedupSavedBytes`, `dedupRatioPercent`, `chunkCount`, `newChunkCount`, `reusedChunkCount`, `durationMs`, `throughputMBs`)
- `manifestEnvelope`: `EncryptedArchiveEnvelope`
- `chunks`: `Record<sha256Hex, StoredChunk>`

#### Cross-OS Path & Metadata Extensions (Backward-Compatible)
To preserve full compatibility with Linux TermVault while supporting Windows metadata, WinTermVault adds **optional** fields inside the encrypted `SnapshotManifestPayload` (which TermVault's JSON parser safely ignores):
- `platform?: "windows-x64" | "linux"` (defaults to `"linux"` if absent)
- `vssUsed?: boolean`
- Inside each `SnapshotFileEntry`:
  - `path`: Canonical display path (`C:\Users\ops\.ssh\config` on Windows; `/etc/ssh/sshd_config` on Linux).
  - `winAttributes?: number` (NTFS `FILE_ATTRIBUTE_*` bitmask)
  - `permissions`: Synthesized POSIX-like representation (e.g., `-rw-r--r--` or `-r--r--r--` for read-only) so TermVault's UI renders cleanly without crashing.
- **Cross-OS Restore Rule**: When restoring a Linux snapshot (paths starting with `/`) on Windows, the UI prompts the user for a target Windows root directory (e.g., `C:\Users\<User>\Restored\snap-...`) and sanitizes illegal NTFS characters (`: * ? " < > |`) into `_`.

### 4.3 Memory Safety & Windows DPAPI Key Sealing
- **In-Memory Zeroization**: Passphrases and derived 32-byte AES keys are wrapped in `zeroize::Zeroizing<T>` and scrubbed immediately on **Lock Vault** or process shutdown.
- **Interactive Mode**: Passphrase lives strictly in process memory (identical to TermVault's security posture).
- **Unattended Service Mode (Opt-In)**: When the user enables scheduled backups while logged out, WinTermVault seals the vault key using Windows DPAPI (`CryptProtectData` with entropy derived from the vault UUID and `CRYPTPROTECT_LOCAL_MACHINE` ACL-restricted to `SYSTEM` + `Administrators`, or user-scoped DPAPI for Task Scheduler mode). Users can revoke DPAPI sealing at any time from **Vault Encryption**.

---

## 5. Local NTFS Storage & SQLite Catalog Specification

Replacing IndexedDB with an NTFS-backed vault eliminates browser quota limits and allows both the GUI and `WinTermVaultSvc` to operate safely on multi-gigabyte datasets.

### 5.1 On-Disk Directory Layout
- **Service Mode Root**: `C:\ProgramData\WinTermVault\` (ACL: `SYSTEM:F`, `Administrators:F`, Installing User: `M` on UI config)
- **User / Portable Mode Root**: `%LOCALAPPDATA%\WinTermVault\` (or `.\data\` when launched with `--portable`)

```text
<VAULT_ROOT>\
├── config.toml              # Non-sensitive settings (hostname, compression, schedules, VSS prefs)
├── sentinel.enc.json        # Encrypted TERMVAULT_KEY_SENTINEL_OK envelope
├── vault.db                 # SQLite 3 catalog (WAL mode, foreign_keys=ON)
├── chunks\                  # 2-level hex-sharded content-addressed encrypted chunks
│   └── <h[0..2]>\
│       └── <h[2..4]>\
│           └── <sha256>.tvc # EncryptedArchiveEnvelope JSON (or compact binary in future v2)
├── exports\                 # Temporary staging for .tva.enc.json bundle export/upload
└── logs\                    # Rotating daily diagnostic logs (wintermvault-YYYY-MM-DD.log)
```

### 5.2 SQLite Schema (`vault.db`)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE source_roots (
  id              TEXT PRIMARY KEY,
  path            TEXT NOT NULL UNIQUE,      -- NTFS path (supports \\?\ long paths)
  is_directory    INTEGER NOT NULL DEFAULT 1,
  included        INTEGER NOT NULL DEFAULT 1,
  use_vss         INTEGER NOT NULL DEFAULT 1,
  exclude_globs   TEXT NOT NULL DEFAULT '[]',-- JSON array of glob patterns
  created_at      TEXT NOT NULL
);

CREATE TABLE chunks (
  hash            TEXT PRIMARY KEY,          -- 64-char SHA-256 hex of plaintext block
  raw_bytes       INTEGER NOT NULL,
  stored_bytes    INTEGER NOT NULL,
  shard_rel_path  TEXT NOT NULL,             -- e.g. "ab/cd/<hash>.tvc"
  created_at      TEXT NOT NULL
);

CREATE TABLE snapshots (
  id                     TEXT PRIMARY KEY,
  label                  TEXT NOT NULL,
  hostname               TEXT NOT NULL,
  platform               TEXT NOT NULL DEFAULT 'windows-x64',
  mode                   TEXT NOT NULL CHECK (mode IN ('incremental', 'full')),
  parent_id              TEXT REFERENCES snapshots(id) ON DELETE SET NULL,
  vss_used               INTEGER NOT NULL DEFAULT 0,
  created_at             TEXT NOT NULL,
  file_count             INTEGER NOT NULL,
  added_count            INTEGER NOT NULL,
  modified_count         INTEGER NOT NULL,
  unchanged_count        INTEGER NOT NULL,
  deleted_count          INTEGER NOT NULL,
  total_raw_bytes        INTEGER NOT NULL,
  new_delta_bytes        INTEGER NOT NULL,
  stored_encrypted_bytes INTEGER NOT NULL,
  dedup_saved_bytes      INTEGER NOT NULL,
  dedup_ratio_percent    INTEGER NOT NULL,
  chunk_count            INTEGER NOT NULL,
  new_chunk_count        INTEGER NOT NULL,
  reused_chunk_count     INTEGER NOT NULL,
  duration_ms            INTEGER NOT NULL,
  throughput_mbs         REAL NOT NULL,
  manifest_sha256        TEXT NOT NULL,
  manifest_envelope_json TEXT NOT NULL,
  cloud_provider         TEXT,               -- 'google_drive' | 'onedrive' | NULL
  cloud_synced           INTEGER NOT NULL DEFAULT 0,
  cloud_file_id          TEXT,
  cloud_file_name        TEXT,
  cloud_synced_at        TEXT,
  verified_at            TEXT,
  verification_status    TEXT NOT NULL DEFAULT 'unverified'
                         CHECK (verification_status IN ('unverified', 'verified', 'failed'))
);

CREATE TABLE snapshot_chunks (
  snapshot_id     TEXT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  chunk_hash      TEXT NOT NULL REFERENCES chunks(hash),
  PRIMARY KEY (snapshot_id, chunk_hash)
);

CREATE TABLE schedules (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  mode            TEXT NOT NULL CHECK (mode IN ('incremental', 'full')),
  cron_expr       TEXT NOT NULL,             -- Mapped to SCM timer or Task Scheduler trigger
  auto_sync       INTEGER NOT NULL DEFAULT 1,
  use_vss         INTEGER NOT NULL DEFAULT 1,
  enabled         INTEGER NOT NULL DEFAULT 1,
  last_run_at     TEXT,
  next_run_at     TEXT
);
```

### 5.3 Atomic Commits & Garbage Collection
- **Chunk Write**: New `.tvc` files are written to `<hash>.tvc.tmp` and atomically renamed (`MoveFileExW` with `MOVEFILE_REPLACE_EXISTING`) before inserting metadata into SQLite inside a single transaction.
- **Orphan GC**: Deleting a snapshot cascades `snapshot_chunks`; GC queries `SELECT hash, shard_rel_path FROM chunks WHERE hash NOT IN (SELECT DISTINCT chunk_hash FROM snapshot_chunks)`, deletes disk files, and removes rows inside a transaction.
- **Long Paths**: All Win32 filesystem calls normalize paths exceeding 248 chars to extended-length `\\?\C:\...` (or `\\?\UNC\...` for network paths).

---

## 6. Windows-Native Backup Engine & OS Integration

### 6.1 Volume Shadow Copy Service (VSS) Pipeline
When a backup job starts with `use_vss = true`:
1. **Volume Grouping**: Resolve all included source roots to unique NTFS volume mount points (e.g., `C:\`, `D:\`) via `GetVolumePathNameW`. Non-NTFS volumes (FAT32/exFAT/SMB) automatically bypass VSS with an info log entry.
2. **COM Initialization**: Initialize COM (`COINIT_MULTITHREADED`), instantiate `IVssBackupComponents` via `CreateVssBackupComponents`, call `InitializeForBackup(None)`, set `VSS_CTX_BACKUP`, and enable `SetBackupState(false, false, VSS_BT_COPY, false)` so SQL/Exchange log truncation is not disrupted unless configured.
3. **Snapshot Set Creation**:
   - `GatherWriterMetadata` → async wait (`IVssAsync::Wait`).
   - `StartSnapshotSet` → `AddToSnapshotSet(volume, GUID_NULL)` for each volume.
   - `PrepareForBackup` → `DoSnapshotSet` (typically completes in 1–4 seconds).
   - Retrieve `VSS_SNAPSHOT_PROP.m_pwszSnapshotDeviceObject` (e.g., `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy14`).
4. **Shadow Path Mapping**: Rewrite `C:\Users\ops\AppData\Local\...` to `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy14\Users\ops\AppData\Local\...` during file reads while preserving the canonical `C:\...` path inside the snapshot manifest.
5. **Guaranteed Teardown**: Wrap the VSS handle in a Rust RAII `Drop` guard that invokes `BackupComplete` and `DeleteSnapshots` on completion, error, cancellation, or panic.
6. **Graceful Degradation**: If running in unelevated User Mode without `WinTermVaultSvc`, emit a clear `WARN` log in `con0` (`VSS unavailable without elevated service; falling back to direct NTFS read with locked-file skip telemetry`) and record any sharing-violation paths cleanly in the run summary instead of aborting the whole snapshot.

### 6.2 Windows Service (`WinTermVaultSvc`) & Task Scheduler Automation
- **Service Registration**: Built with `windows-service` crate (`ServiceName = "WinTermVaultSvc"`, Display Name = `"WinTermVault Backup Service"`, Startup = `Automatic (Delayed Start)`).
- **IPC Security**: Exposes `\\.\pipe\WinTermVaultDaemon` with a strict SDDL string granting access only to `SY` (LocalSystem), `BA` (Built-in Administrators), and the installing user SID. Messages use length-prefixed JSON-RPC 2.0 frames.
- **Scheduler Engine**: Inside `WinTermVaultSvc`, an internal tokio timer evaluates enabled `schedules` rows and executes backups + Google Drive syncs even at the Windows lock screen.
- **Task Scheduler Fallback (User Mode)**: When installed per-user without admin privileges, WinTermVault registers scheduled tasks under `\WinTermVault\` via `ITaskService` COM API (or `schtasks.exe`) invoking `wintermvault.exe --headless-job <schedule_id>`.

### 6.3 Default Windows Source Profiles & Smart Exclusions
On first run, WinTermVault offers one-click curated Windows workstation presets (checking existence on disk before enabling):
- **Developer & Shell Dotfiles**: `%USERPROFILE%\.ssh`, `%USERPROFILE%\.gitconfig`, `%USERPROFILE%\Documents\PowerShell\Microsoft.PowerShell_profile.ps1`, `%LOCALAPPDATA%\Packages\Microsoft.WindowsTerminal_8wekyb3d8bbwe\LocalState\settings.json`
- **Windows Networking & Hosts**: `C:\Windows\System32\drivers\etc\hosts`
- **Containers & Local Databases**: `%USERPROFILE%\.docker\config.json`, `%USERPROFILE%\.wslconfig`, `%ProgramFiles%\PostgreSQL\*\data\postgresql.conf`
- **User Documents**: `%USERPROFILE%\Documents` (opt-in preset)

**Built-In Default Exclusion Patterns** (editable per root):
- System paging/hibernation: `pagefile.sys`, `hiberfil.sys`, `swapfile.sys`, `System Volume Information\**`, `$RECYCLE.BIN\**`
- Transient build/cache trees: `**\node_modules\**`, `**\.git\objects\**`, `**\target\debug\**`, `%TEMP%\**`, `**\AppData\Local\Temp\**`, `**\AppData\Local\CrashDumps\**`
- **NTFS Junction / Symlink Loop Protection**: Detects `FILE_ATTRIBUTE_REPARSE_POINT`; records symlink metadata without recursing into directory junctions to prevent infinite loops (e.g., `C:\Users\<User>\Application Data`).

---

## 7. Cloud Synchronization Specification

### 7.1 Pluggable `CloudProvider` Trait (Rust Core)
All cloud integrations implement a single async trait so the backup runner, UI, and scheduler stay provider-agnostic:

```rust
#[async_trait]
pub trait CloudProvider: Send + Sync {
    fn provider_id(&self) -> &'static str; // "google_drive" | "onedrive"
    async fn auth_status(&self) -> Result<CloudAuthStatus>;
    async fn sign_in_interactive(&self) -> Result<CloudAccountInfo>;
    async fn sign_out(&self) -> Result<()>;
    async fn ensure_backup_folder(&self) -> Result<RemoteFolderInfo>;
    async fn list_remote_snapshots(&self) -> Result<Vec<RemoteSnapshotFile>>;
    async fn upload_snapshot(
        &self,
        bundle_path: &Path,
        meta: &SnapshotCloudMeta,
        existing_file_id: Option<&str>,
        on_progress: Box<dyn Fn(u64, u64) + Send + Sync>,
    ) -> Result<RemoteSnapshotFile>;
    async fn download_snapshot(&self, file_id: &str, dest_path: &Path) -> Result<()>;
    async fn delete_snapshot(&self, file_id: &str) -> Result<()>;
}
```

### 7.2 v1.0 Provider: Google Drive REST API v3
- **Scope**: Strictly least-privilege `https://www.googleapis.com/auth/drive.file` + `openid email profile` (for account display in `CloudSyncView`).
- **Desktop OAuth 2.0 Flow (RFC 8252)**:
  1. Generate PKCE `code_verifier` & `code_challenge` (`S256`) + cryptographic `state`.
  2. Bind an ephemeral local loopback HTTP server on `http://127.0.0.1:0/oauth/callback`.
  3. Launch the user's default Windows browser to Google's authorization endpoint.
  4. Exchange authorization code for `access_token` + `refresh_token`.
  5. Store `refresh_token` securely in **Windows Credential Manager** (`WinTermVault:GoogleDrive:<account_id>`), keeping `access_token` in memory and auto-refreshing transparently before expiry (401 retry).
- **Shared Folder & Metadata Parity**:
  - Folder name: **`TermVault Backups`** (identical to Linux TermVault).
  - File naming: `<snapshotId>.tva.enc.json`.
  - `appProperties`: `snapshotId`, `mode`, `fileCount`, `hostname`, `manifestSha256` (first 32 chars), `label` (first 64 chars), `platform: "windows-x64"`.
- **Resumable Uploads**:
  - Bundles `<= 5 MB`: `multipart/related` single request (identical to TermVault).
  - Bundles `> 5 MB`: Google Drive Resumable Upload protocol (`uploadType=resumable`) in 4 MiB chunks with exponential backoff retry on `5xx`/`429` and live byte-level progress events to the UI.
- **Mandatory Mutation Confirmation Contract**:
  - Overwriting an existing remote archive or deleting a remote file MUST trigger `ConfirmDialog` listing exact file names, Drive IDs, and byte sizes before any `PATCH`/`DELETE` API call executes.

### 7.3 v1.1 Planned Provider: Microsoft OneDrive (Microsoft Graph API)
Designed as a drop-in implementation of `CloudProvider` with zero changes to SQLite schemas or snapshot bundles:
- **Auth**: Microsoft Identity Platform OAuth 2.0 + PKCE loopback (`Files.ReadWrite.AppFolder`, `offline_access`, `User.Read`) with refresh token stored in Windows Credential Manager.
- **Target Location**: Special OneDrive App Folder (`/me/drive/special/approot:/TermVault Backups/<snapshotId>.tva.enc.json`).
- **Large File Transfer**: Graph `createUploadSession` (chunked 5 MiB ranges) for archives exceeding 4 MiB.
- **UI Hook**: `CloudSyncView` includes a clean provider switcher bar (`Google Drive` active in v1.0; `OneDrive` visible with a non-intrusive "v1.1 Planned" note or feature-flagged via compile feature `onedrive`).

---

## 8. Interactive Console (`con0`) & Standalone CLI (`wtv.exe`)

Both the in-app retro phosphor console (`con0`) and an optional PATH-installed CLI (`wtv.exe`) dispatch to the exact same Rust command engine.

| Command | Windows Alias | Behavior |
| :--- | :--- | :--- |
| `help` | `/?` | Lists all supported console commands and flags |
| `status` | — | Prints `COMPUTERNAME`, service state, VSS readiness, active source count, snapshot/chunk footprint, and Drive status |
| `diff` | — | Computes live SHA-256 delta (`+added`, `~modified`, `-deleted`, `=unchanged`) against the latest snapshot |
| `ls` | `dir` | Lists local snapshots with mode, VSS flag, encrypted delta size, dedup %, and `[drive]`/`[local]` status |
| `backup [--full] [--no-vss] [--label "..."]` | — | Runs an incremental (or full) encrypted backup job with optional VSS toggle |
| `sync` | — | Pushes all unsynced local encrypted snapshots to Google Drive |
| `verify [snapshot-id]` | — | Decrypts and validates AES-256-GCM auth tags and SHA-256 block hashes (defaults to latest snapshot) |
| `vss status` | — | Checks `WinTermVaultSvc` elevation, VSS Writer health, and eligible NTFS volumes |
| `service status \| restart` | — | Queries or restarts `WinTermVaultSvc` (restarting requests UAC if unelevated) |
| `schedule list` | — | Displays configured automatic backup & sync schedules with next run times |
| `clear` | `cls` | Clears the `con0` output buffer |

**Scripting Support (`wtv.exe`)**: Supports `--json` output for PowerShell automation pipelines and standard exit codes (`0` = success, `1` = general error, `2` = vault locked, `3` = verification failed, `4` = cloud auth required).

---

## 9. Tauri v2 IPC Command & Event Contract

### 9.1 Frontend → Backend Commands (`invoke`)
| Command | Input Payload | Return Payload |
| :--- | :--- | :--- |
| `vault_get_state` | `{}` | `{ sources, snapshots, chunkCount, totalRawBytes, totalStoredBytes, vaultLocked, vaultPath, serviceStatus, vssAvailable }` |
| `vault_unlock` / `vault_lock` | `{ passphrase, sealWithDpapi?: boolean }` | `{ ok: boolean }` |
| `vault_rotate_passphrase` | `{ currentPassphrase, nextPassphrase }` | `{ ok: boolean }` |
| `sources_add_roots` / `sources_update` / `sources_remove` | `{ paths, exclusions, included, useVss }` | `SourceRoot[]` |
| `backup_compute_diff` | `{}` | `{ added, modified, deleted, unchanged }` |
| `backup_run` | `{ mode, label?, useVss }` | `StoredSnapshot` |
| `snapshot_inspect` | `{ snapshotId }` | `SnapshotManifestPayload` |
| `snapshot_verify` | `{ snapshotId }` | `{ verified, checkedChunks, error? }` |
| `snapshot_restore_file` | `{ snapshotId, entryPath, targetDir?, keepBackup }` | `{ restoredPath, bytesWritten }` |
| `snapshot_export_bundle` / `snapshot_import_bundle` | `{ snapshotId, filePath }` | `StoredSnapshot` |
| `snapshot_delete_local` / `vault_wipe_local` | `{ snapshotId? }` | `{ gcRemovedChunks: number }` |
| `cloud_sign_in` / `cloud_sign_out` / `cloud_list` | `{ provider: 'google_drive' }` | `CloudState` |
| `cloud_upload_snapshot` / `cloud_pull_snapshot` / `cloud_delete_remote` | `{ snapshotId?, fileId?, overwriteConfirmed? }` | `RemoteSnapshotFile` |
| `cli_execute` | `{ commandLine: string }` | `{ exitCode: number }` |
| `window_set_mica` / `system_open_in_explorer` | `{ enabled? / path? }` | `void` |

### 9.2 Backend → Frontend Streaming Events (`listen`)
- `backup:progress` → `BackupRunProgress` (throttled to max 30 events/sec; includes `vssPhase` when acquiring shadow copy)
- `backup:log` → `TerminalLogEntry` (`info | success | warn | error | cmd | crypto | cloud`)
- `cloud:progress` → `{ snapshotId, bytesSent, totalBytes, percent }`
- `service:status` → `{ installed, running, elevated, vssReady, nextScheduledRunAt }`

---

## 10. Security Threat Model, Packaging & Performance Targets

### 10.1 Security Controls
- **Zero-Knowledge Cloud**: Google Drive never receives plaintext filenames (only `snapshotId`, `mode`, `hostname`, `fileCount`, and truncated manifest hash in `appProperties`) or plaintext file contents.
- **No Secrets in Frontend Storage**: OAuth refresh tokens stay in Windows Credential Manager; vault passphrases never enter `localStorage` or disk logs.
- **IPC Hardening**: Named Pipe SDDL blocks lateral access from other local Windows user accounts; Tauri v2 capability files (`src-tauri/capabilities/default.json`) strictly whitelist IPC commands and restrict WebView2 navigation to local bundled origins.
- **Supply Chain & Authenticode Signing**: Release MSI/NSIS installers and both executables (`wintermvault.exe`, `wintermvault-svc.exe`) are signed with an EV/OV Windows Code Signing certificate (timestamped via RFC 3161) to prevent Windows SmartScreen warnings.

### 10.2 Packaging & Distribution (`amd64`)
- **Build Target**: `x86_64-pc-windows-msvc` (static VC++ CRT or bundled WebView2 evergreen bootstrapper).
- **Artifacts**:
  1. `WinTermVault_<version>_x64_en-US.msi` (WiX v4 installer; registers optional `WinTermVaultSvc` Windows Service and PATH entry for `wtv.exe`).
  2. `WinTermVault_<version>_x64-setup.exe` (NSIS installer supporting per-user or machine-wide install).
  3. `WinTermVault_<version>_x64_portable.zip` (portable mode without service registration).

### 10.3 Performance & Reliability Targets (`amd64`)
- **Cold Launch Time**: `< 1.2s` to interactive Overview dashboard on NVMe SSD.
- **Idle Memory Footprint**: `< 95 MB` combined (WebView2 UI + `WinTermVaultSvc`); `< 25 MB` when minimized to System Tray (optional WebView suspend).
- **Encryption & Hashing Throughput**: `>= 180 MB/s` sustained single-stream on modern x86_64 CPUs with AES-NI / SHA-NI (incremental unchanged-file scan `>= 15,000 files/sec` using NTFS mtime+size fast-path pre-check with optional full-hash verify).
- **Crash Safety**: Interrupting power mid-backup leaves zero corrupted snapshots in `vault.db`; any unreferenced `.tvc` files are cleaned automatically on the next GC sweep.
