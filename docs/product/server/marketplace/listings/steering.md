# Listings Module

## Purpose
Manages the full lifecycle of marketplace listings for AI agents, agencies, and skills, from draft creation through publishing and download tracking.

## Responsibilities
- CRUD operations for listings with type classification (agency, agent, skill)
- Lifecycle state transitions: draft, published, unlisted
- Package schema validation (LilkaPackageSchema) before publishing
- Download tracking with automatic count increment
- Public paginated browsing with optional type filtering
- Owner-scoped listing retrieval for authenticated sellers

## Domain Rules
- Listings start in `draft` status and must pass package schema validation before transitioning to `published`
- Only the listing owner (sellerId match) can update, publish, unlist, or delete their listings
- Published listings are visible in public browse queries; unlisted and draft listings are not
- The `packageJson` field must conform to the LilkaPackageSchema before a listing can be published
- Download count increments atomically each time the download endpoint is called
- Price and currency are set per listing and exposed to buyers during browsing

## User Stories
- As a seller, I can create a draft listing and fill in details before publishing it.
- As a seller, I can publish my listing only after its package schema is valid.
- As a seller, I can unlist or delete my listings at any time.
- As a buyer, I can browse all published listings, optionally filtered by type (agent, agency, skill).
- As a buyer, I can view a listing's full details and download its package.
- As a seller, I can view all my listings across all statuses.
