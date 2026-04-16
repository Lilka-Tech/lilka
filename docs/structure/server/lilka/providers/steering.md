# Providers

## Dependencies
- ModelsModule

## Dependents
- MessagesModule

## Contracts Exposed
- ProviderServiceContract

## Contracts Consumed
- ModelServiceContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Providers --> Models
  Messages -->|ProviderContract| Providers
```
