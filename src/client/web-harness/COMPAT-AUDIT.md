# Web Harness — Electron/Desktop Coupling Audit (T1)

**Feature:** web-harness-management
**Requirement:** WHARN-05 (mirror the harness view in the browser reusing the desktop React components)
**Scope audited:** `src/client/lilka/features/projects/harness/**` and the modules its render path imports (contexts, service, config, sync).
**Method:** static grep for `electron`, `window.electronAPI`, `ipcRenderer`, `from 'electron'`, `dist-electron`, `desktop-runtime` across the harness subtree and its transitive client dependencies.

## Verdict

The harness subtree can be mounted in a browser target with **no source changes to the harness tree itself**. There are **no hard `import ... from 'electron'`** statements anywhere in the harness render path. The only desktop coupling is *indirect and already environment-guarded*, so it degrades gracefully to no-ops in the browser.

## Findings

### 1. No direct Electron imports in the harness tree

`grep -i "electron|ipcRenderer|from 'electron'"` over `src/client/lilka/features/projects/harness/**` returns **zero matches**. The `HarnessLayout`, `sections/*`, `HarnessContentShell`, `HarnessSectionExplorer` and routing helpers import only React, `react-router-dom`, the tRPC client, contexts, i18n, and sibling harness modules.

### 2. Indirect coupling — `ProjectRecordingsSection` (harness `recordings` section)

- **File:** `src/client/lilka/features/projects/views/sections/ProjectRecordingsSection.tsx:7,110`
- **Import:** `import { getElectronAPI, isElectron } from '@/client/lilka/lib/electron'`
- **Call:** `void getElectronAPI()?.openPath?.(directoryOf(filePath))` and `isElectron()` gating.
- **Assessment:** SAFE as-is. Both are optional-chained; in the browser `getElectronAPI()` returns `null` and `isElectron()` returns `false`, so the "open in folder" affordance is inert. No guard needed to render.
- **Strategy:** none required. The recordings section stays functional for viewing; the desktop-only "open local path" action no-ops in the browser, which is the correct behavior (the web has no local filesystem — consistent with AD-015).

### 3. Indirect coupling — `lib/electron.ts` helper

- **File:** `src/client/lilka/lib/electron.ts`
- **Assessment:** SAFE. `isElectron()` is `typeof window !== 'undefined' && window.electronAPI?.isElectron === true`. `getElectronAPI()` returns `window.electronAPI ?? null`. In a browser `window` exists and `window.electronAPI` is `undefined`, yielding `null`. No `import 'electron'` — only a `type` import from `../types/electron` (erased at build).
- **Strategy:** none required.

### 4. Indirect coupling — `config.ts` (tRPC URL resolution)

- **File:** `src/client/lilka/config.ts:10`
- **Code:** `readElectronLocalServerUrl()` reads `window.electronAPI?.localServerUrl` behind `if (typeof window === 'undefined') return null;`.
- **Assessment:** SAFE. In the browser it returns `null`, so `resolveLocalTrpcUrl` falls back to the configured URL / `'/trpc'`. The web target points the **API** tRPC client (`config.apiUrl` → Cloud API) at the harness data; local tRPC is not the web harness's authority.
- **Strategy:** none required for mounting.

### 5. `AuthContext` session flow (see T2)

- **File:** `src/client/lilka/contexts/AuthContext.tsx`
- **Assessment:** Uses `localStorage`, `window.setInterval`, and the tRPC clients — all browser-native. No `electron` import. Session is account-based (Google OAuth via `apiTrpcClient.authRouter`), which works in a browser. T2 adds unit coverage confirming authenticated/unauthenticated resolution without any Electron dependency.
- **Strategy:** verify + cover with tests (T2). No hard-coupling to remove.

## Modules NOT on the harness render path (out of scope, listed for completeness)

These contain real `import 'electron'` / `contextBridge` / `ipcRenderer` and must **never** be imported by the web target: `electron/preload.ts`, `electron/main.ts`, `electron/auto-update.ts`, `electron/overlay-preload.ts`, `electron/cursor-overlay.ts`, `electron/history-observer.ts`, `layouts/AutoUpdateNotice/*`, `console/views/SettingsView/tabs/UpdatesTab.tsx`, `console/views/PluginsView/PluginsView.tsx`, `components/molecules/AttachmentPicker/*`, `components/molecules/ProjectForm/*`. None are reachable from `HarnessLayout` and its `sections/*`, so the web shell simply does not route to them.

## Guards required to mount the harness in the browser

**None.** Every desktop touchpoint reachable from the harness render path is already behind optional chaining or a `typeof window` check and degrades to a no-op in the browser. The web target (T3+) mounts `HarnessLayout` under `AuthProvider` + `TRPCProvider` + `ActiveProjectProvider` without modifying the harness tree, satisfying the "minimal environment guard only if needed" rule in the task brief — here, nothing was needed.
