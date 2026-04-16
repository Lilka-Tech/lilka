# Filesystem

## Dependencies
- EventsModule (EventPublisherContract)

## Dependents
- SkillsModule
- MessagesModule

## Contracts Exposed
- FilesystemServiceContract
- FileValidationService
- MimeHelper

## Contracts Consumed
- EventPublisherContract

## Dependency Diagram
<!-- Mermaid diagram showing relationships -->

```mermaid
graph LR
  Filesystem -->|EventPublisherContract| Events
  Skills -->|FilesystemContract| Filesystem
  Messages -->|FilesystemContract| Filesystem
```
