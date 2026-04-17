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

## Structural Exception: no `domain/repositories/`

Repositories are intentionally absent — this module has no database persistence. It reads and writes OS files directly via the `FilesystemAdapter` (outbound), exposing `FilesystemServiceContract` to consumers. There is no `@Entity()` and no `@InjectRepository()` anywhere in the module, and `TypeOrmModule.forFeature` is not imported. File metadata traverses the domain as transient DTOs/types (see `domain/dtos/filesystem.dto.ts` and `domain/types/filesystem.types.ts`) rather than as persisted aggregates.
