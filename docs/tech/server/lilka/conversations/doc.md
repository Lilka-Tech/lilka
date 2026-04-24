# conversations

## Stack
Standard lilka stack (NestJS + TypeORM + Zod + nestjs-trpc). Conversation content uses Zod discriminated unions for text, image, and file parts.

## Environment Variables
- `MULTIMODAL_ATTACHMENTS_ENABLED` is read by the attachments adapter used by this module; when false, attachments are persisted and displayed but not sent as model-native parts.

## External Integrations
- `messages` module streaming use-case
- `attachments` module reader service

## Ports Used
- `AttachmentReaderContract`
- `MessageStreamerContract`
- `TaskOrchestratorContract`
- `UserProfileLookupContract`
