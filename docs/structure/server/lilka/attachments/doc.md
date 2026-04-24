# attachments

## Dependencies
- `user-profile` — current profile id is used for ownership scoping

## Dependents
- `client/lilka/features/chat` uploads files before streaming
- `conversations` consumes `AttachmentReaderService` through an outbound adapter

## Contracts Exposed
- `AttachmentReaderService` is exported for adapters that need attachment bytes or previews
- `AttachmentRepository` is exported for local profile-scope maintenance

## Contracts Consumed
None.

## Dependency Diagram

```mermaid
graph LR
  ChatComposer -->|uploadAttachment| AttachmentRouter
  AttachmentRouter --> UploadAttachmentUseCase
  UploadAttachmentUseCase --> MimeSniffer
  UploadAttachmentUseCase --> AttachmentRepository
  UploadAttachmentUseCase --> UserProfileEntity
  Conversations --> AttachmentReaderAdapter
  AttachmentReaderAdapter --> AttachmentReaderService
  AttachmentReaderService --> AttachmentRepository
  AttachmentRepository --> AttachmentEntity
```
