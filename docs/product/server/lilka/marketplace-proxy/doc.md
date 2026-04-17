# marketplace-proxy

## Purpose
Expose the standalone marketplace (listings, publishing, package downloads) to
the lilka client via lilka's own tRPC AppRouter, so users can browse, publish,
and install packages without the client learning about a second server.

## Responsibilities
- Forward read operations (browse, search, get detail) to the marketplace server.
- Forward publish (create + publish listing) to the marketplace server.
- Compose install: download the package from marketplace, then hand it to the
  local `PackageImportService` to persist into lilka's SQLite.

## Domain Rules
- The proxy never persists marketplace data locally; marketplace remains the
  source of truth.
- Install is atomic end-to-end: if the download or the import fails, nothing is
  committed (import is wrapped in a transaction by `PackageImportService`).
- Search is a thin post-filter over `browseListings` until the marketplace
  exposes a dedicated search endpoint.

## User Stories
- As a user, I want to browse marketplace listings from inside lilka.
- As a user, I want to search listings by title, description, or tag.
- As a user, I want to open a listing and read its details before installing.
- As a user, I want to publish one of my agents/agencies/skills to the marketplace.
- As a user, I want to install a published package into my local lilka instance.
