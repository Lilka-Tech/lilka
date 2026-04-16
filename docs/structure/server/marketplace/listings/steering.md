# Listings Module

## Dependencies
- None (self-contained module)

## Dependents
- **users**: Queries the listings module to count published listings per seller

## Contracts Exposed
- Listing use-cases (each `@Injectable()` with a single `execute` method):
  - `BrowseListingsUseCase`, `GetListingByIdUseCase`, `GetMyListingsUseCase`
  - `CreateListingUseCase`, `UpdateListingUseCase`
  - `PublishListingUseCase`, `UnlistListingUseCase`, `DeleteListingUseCase`
  - `DownloadPackageUseCase`

## Contracts Consumed
- No external module contracts consumed

## Dependency Diagram
```mermaid
graph LR
  Listings
```
