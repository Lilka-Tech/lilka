# Repository tooling

Repository-owned scripts, quality gates and baselines live here.

- `scripts/ci/` — CI impact analysis, coverage, mutation, promotion and reporting.
- `scripts/contributions/` — contributor agreement policy and generation.
- `scripts/marketplace/` — catalog validation, signing and publication.
- `scripts/releases/` — desktop release asset validation and publication.
- `scripts/website/` — website demo, tours, screenshots and generated assets.
- `*.json` baselines and gates — quality, coverage, bundle and mutation ratchets.

Shared developer commands stay in `../tooling/`, native build helpers in
`../native/`, deployment stacks in `../deploy/` and repository configuration in
`configs/` (`biome.json`, `knip.json`, `playwright*.config.ts`,
`electron-builder.yml`, `bunfig.toml`, `dependency-cruiser.cjs`).
