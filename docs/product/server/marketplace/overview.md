# Marketplace Server

## Purpose
Marketplace for buying and selling AI agents, agencies, and skills, managing seller profiles and the complete listing lifecycle.

## Target Users
- **Sellers**: Creators who publish AI agents, agencies, and skills for others to download.
- **Buyers**: Users browsing and purchasing marketplace listings.
- **Platform admins**: Operators managing the marketplace infrastructure.

## Key Features
- Seller profile management with auto-provisioning via Auth0
- Full CRUD for marketplace listings (agencies, agents, skills)
- Listing lifecycle management: draft, published, unlisted
- Package schema validation on publish
- Download tracking and analytics
- Public paginated browsing with type filtering

## Module Index

| Module | Purpose |
|--------|---------|
| users | Manages seller profiles, auto-provisioning, and public profile lookup |
| listings | Handles listing CRUD, lifecycle transitions, package validation, and download tracking |
