# Marketplace Proxy

## Purpose
Bridges lilka's client and the standalone marketplace server so marketplace
browsing, publishing, and installation feel like native lilka procedures.

## Responsibilities
- Proxy listing discovery (browse, search, detail) to the marketplace server.
- Proxy listing publishing (create + publish) to the marketplace server.
- Orchestrate package installation by chaining `downloadPackage` on marketplace
  with `PackageImportService` locally.

## Domain Rules
- Marketplace remains the single source of truth for listings.
- The proxy does not cache marketplace state.
- Install is all-or-nothing — local persistence only commits when the imported
  package validates and every entity is saved.

## User Stories
- As a user, I want the marketplace to appear inside the Management surface.
- As a user, I want to publish my own artifacts without leaving lilka.
- As a user, I want to install a listing with one click and have it show up in
  my agencies/agents/skills lists immediately.
