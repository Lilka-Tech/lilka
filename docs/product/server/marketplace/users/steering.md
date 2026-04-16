# Users Module

## Purpose
Manages seller profiles in the marketplace, handling auto-provisioning from Auth0 and providing public profile lookup with listing counts.

## Responsibilities
- Auto-provision seller accounts from Auth0 authentication events
- Store and update seller profile data (display name, bio, avatar URL)
- Provide public profile lookup endpoints with published listing counts
- Maintain lifecycle timestamps (createdAt, updatedAt) for profiles

## Domain Rules
- A seller profile is automatically created on first authenticated access (auto-provisioning)
- Each profile is linked to exactly one Auth0 identity (auth0Id)
- Profile lookups include the current count of published listings for that seller
- Display names, bios, and avatar URLs are user-editable fields
- Email addresses are sourced from Auth0 and not directly editable

## User Stories
- As a seller, I can view and update my marketplace profile with a display name, bio, and avatar.
- As a buyer, I can view any seller's public profile to see their bio, avatar, and number of published listings.
- As a new user, my seller profile is automatically created the first time I access the marketplace, with no manual registration required.
