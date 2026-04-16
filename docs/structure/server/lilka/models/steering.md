# Models

## Dependencies
- None (uses shared helpers)

## Dependents
- AgentsModule
- ProvidersModule
- MessagesModule

## Contracts Exposed
- ModelServiceContract

## Contracts Consumed
- None

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Agents -->|ModelContract| Models
  Providers -->|ModelContract| Models
  Messages -->|ModelContract| Models
```
