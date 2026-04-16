# Users Module

## Dependencies
- **listings**: Consumed to count published listings per seller when retrieving public profiles

## Dependents
- **listings**: Relies on users module for seller identity validation and profile resolution

## Contracts Exposed
- `MarketplaceUserService`: Service handling profile CRUD, auto-provisioning, and public lookups

## Contracts Consumed
- Abstract listing-count interface from the ListingsModule for aggregating seller stats

## Dependency Diagram
```mermaid
graph LR
  Users --> Listings
  Listings --> Users
```
