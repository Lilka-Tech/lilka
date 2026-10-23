# Packaged Work Browser lifecycle fixture

`createGuestLifecycleFixture()` binds an ephemeral `127.0.0.1` HTTP server. Routes A–F expose synthetic forms, one held 64KiB download and a 4KiB WAV. It never calls another service or reads user files. Request evidence is capped at256. `releaseDownloads()` completes held responses; idempotent `close()` destroys held responses/connections.

Root opt-in integration (do not run a second app):

```js
import { verifyGuestLifecycle } from '../scenarios/guest-lifecycle.mjs';
quality.guestLifecycle = await verifyGuestLifecycle({ ...context, quality });
```

Requires the existing `quality.fixtureScope.projectId`, real packaged Playwright page and private harness environment. The function seeds only that fixture project's ordinary localStorage tab snapshot, restores its prior value in finally, and closes its server on abort/finally. It never replaces a React component or product Electron API.

Assertions: active-only restoration; four clean tabs produce three resident guests; trusted keyboard input retains the dirty guest plus three clean guests; DOM/WebContents identity and unsaved value remain; three same-document hash changes and three surface hide/show changes retain identity. Three full app hash-route cycles assert zero DOM guests/old main registry entries at teardown and exactly one restored active guest on return. Route teardown is explicitly distinct from preserving unsaved state across route unmount.

Optional native download discovers the exact guest URL through `Target.getTargets` and configures the guest persistent `browserContextId`, never the main default context. CDP selects the private artifact download directory, restores that context default behavior, and cancels unfinished fixture GUIDs in the same context on cleanup. Evidence records target identity, context ID and configuration acknowledgement, then checks the real Session download lifecycle (held count1→completion0). WAV play checks real main-process media protection. Unsupported CDP configuration/autoplay is recorded as `unavailable`, never passed; once configured/playing, protection failures fail the scenario. Core form/clean cap/identity/cleanup coverage always runs.

Evidence: `guest-lifecycle-fixture.json` and returned structured observations. Cleanup confirms DOM/registry counts; it does not invent an unavailable process listener count or CPU/RSS measurement.

Native Electron persistent partitions may expose a target/browserContextId while Chromium `Browser.setDownloadBehavior` rejects that same ID with `Failed to find browser context for id <exact ID>`. Only this exact pre-ack native-context refusal is recorded as `UNSUPPORTED_NATIVE_CONTEXT`, retaining target proof and `configurationAcknowledged:false`. There is no default-context fallback. A different ID/error or any failure after configuration acknowledgement remains a failure. The returned `statusScope` is core guest lifecycle; `requiredGates.nativeDownloadCompletion` stays `pending` unless a real native download completes. Full SC31 download acceptance requires a separate native fixture lane capable of directing that Electron Session's download destination; it is not established by this CDP-unavailable lane.
