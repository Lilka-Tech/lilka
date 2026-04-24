# attachments

## Purpose
Persist user-uploaded files so conversations can display and optionally send them to the AI model.

## Responsibilities
- Accept attachment uploads from chat surfaces
- Validate upload size and declared MIME type
- Store files under the local Lilka attachments directory
- Expose attachment metadata and reader support for multimodal prompts

## Domain Rules
- Uploads are capped to avoid memory pressure from base64 payloads
- Filenames are sanitized before writing to disk
- Magic-byte checks reject common MIME mismatches
- Attachments are scoped to the current user profile while legacy rows can remain unscoped

## User Stories
- "As a user I attach an image to a prompt and see it in the conversation."
- "As a user I attach a file without exposing its local absolute path to the client."
