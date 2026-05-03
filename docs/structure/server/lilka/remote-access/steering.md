# Remote Access

## Dependencies
- EnvModule (relay URLs)

## Dependents
- None (standalone module)

## Contracts Exposed
- RemoteAccessService

## Contracts Consumed
- EnvAdapter (relay base URL, public base URL)

## Dependency Diagram

```mermaid
graph LR
  RemoteAccess -->|EnvAdapter| Env
```
