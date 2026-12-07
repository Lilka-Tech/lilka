# Lilka apps

Product apps live here. The Platform API (`src/server/api`) owns identity, organizations, billing, projects and the app registry. An app owns its execution surface, data and UI.

## Layout

- `_shared/` (future) holds Nest modules reused by multiple apps.
- `<app>/` contains the app API, worker and UI.
- `coding-agents/` is the first app: cloud runs, cloud tasks, runner and a Nativeblocks Community UI.

## Rules

- App APIs verify the Platform API JWT and require organization entitlements.
- App data lives in the app database (`CODING_AGENTS_DATABASE_URL` or the shared `DATABASE_URL` during the transition).
- Runners are dedicated per tenant. Do not enable multi-tenant execution on a shared worker.
- The app UI is served by the app at its own host (for example `coding.lilka.tech`) and starts from a launch URL issued by the Platform API.
- Reusable code goes to the app's own module or `_shared/`; the Platform API must not import an app.
