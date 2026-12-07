# Marketplace security policy

Executable packages require explicit permissions, immutable SHA-256 digests and human review. Never include credentials, cookies, private URLs, absolute paths or symlinks in a package.

Catalog files never embed package payloads. Official payloads live under `src/assets/marketplace/packages` in this public repository; third-party payloads live in the publisher's public repository. Published sources are pinned to a full immutable commit SHA. Metadata validation reads bytes without executing publisher code, validates type-specific digests, and rejects path escapes and plugin symlinks. Signed timestamp expiration remains enforced; daily protected renewal prevents stale metadata. Catalog signatures establish catalog integrity, not an execution grant for installed packages.
