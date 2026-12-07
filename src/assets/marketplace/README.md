# Lilka Marketplace

Source of truth for the public Lilka marketplace catalog and the official free packages. The catalog is reference-only: it stores metadata and immutable content identities, never embedded prompts or executable payloads.

## Layout

```text
src/assets/marketplace/
  catalog/               published index and typed projections
  catalog/entries/       one immutable reference per type:id@version
  metadata/              signed root, snapshot and timestamp
  packages/free/         official payloads (agents, agencies, appearances, skills, tools)
  policies/, schemas/    publication contract
```

Third-party publishers keep payloads in their own public repository at a full immutable commit SHA. Official payloads live in this repository under `packages/free/` and are released with the application source.

## Entries

An entry contains `id`, `name`, `type`, `version`, `publishedAt`, `digest` and `source: { kind: "github", owner, repo, ref, path, format: "auto" }`.

- External publishers must pin `ref` to a full 40-character commit SHA.
- Official entries use `ref: "in-repo"` while under review. The signed publication replaces it with the commit that contains the payload and then freezes it.
- `digest` is SHA-256 of `JSON.stringify(JSON.parse(packageBytes))`, prefixed `sha256:`. Tools and tool packs recursively sort object keys (`localeCompare`) while preserving array order. Native plugins use the complete file-tree digest instead.
- A submission adds exactly one `catalog/entries/<sha256(type + ':' + id + '@' + version)>.json`. Do not edit generated catalog indexes in submissions.
- Existing versions are immutable. Publish a change as a new version and a new entry file.

## Local commands

```bash
bun run marketplace:validate        # contract, digests, local payload bytes, secrets
bun run marketplace:test            # script unit tests
bun run marketplace:publish-metadata # requires LILKA_MARKETPLACE_ED25519_PRIVATE_KEY + CATALOG_HEAD_SHA
bun run marketplace:publish-commit   # requires GITHUB_TOKEN and CATALOG_HEAD_SHA
```

`publish-metadata` verifies that the signing key matches the trusted root, freezes unpublished official refs at `CATALOG_HEAD_SHA`, compiles the typed catalogs and signs the new snapshot and timestamp. `publish-commit` writes the updated entries, catalogs and metadata atomically with `createCommitOnBranch`.

## Signed publication

Catalog changes are published by a protected workflow on `main` using the `marketplace-production` environment and the pinned Ed25519 key. The workflow checks out `main`, captures `CATALOG_HEAD_SHA`, runs validation and signs the catalog. It is also available manually for recovery and runs daily to renew the timestamp.

A catalog proposal merge can briefly precede refreshed signatures. Clients fail closed or use the previously verified cache until publication finishes. CI validates proposals; it does not grant publisher execution permissions.

## Key rotation

Rotating the Ed25519 trust root is a client-breaking change: old applications pin the previous public key and reject the new catalog until they update. To rotate:

1. Generate a new PKCS#8 Ed25519 private key.
2. Run `bun src/infrastructure/repo/scripts/marketplace/rotate-key.mjs <private-key.pem>` to sign a new `metadata/root.json`.
3. Update `PINNED_ROOT_JWK` in `lilka-marketplace-metadata.verifier.ts` with the printed public JWK.
4. Replace the `LILKA_MARKETPLACE_ED25519_PRIVATE_KEY` secret and publish the signed catalog.
5. Release the application that pins the new key.

## Licenses

Official packages preserve their upstream license files (`LICENSE.upstream`) and declare the original source repository and commit in `package.json`. Redistributed content keeps the upstream license; Lilka-authored content follows the repository license.
