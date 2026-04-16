# Filesystem

## Purpose
Provides secure file system operations with MIME type detection and path validation for workspace file management.

## Responsibilities
- Read and write files within user workspaces
- Validate file paths against security restrictions
- Detect MIME types for proper content handling
- Enforce workspace-scoped file access restrictions
- List directory contents with entry metadata

## Domain Rules
- File access is restricted to the user's designated workspace directory
- Path traversal attacks (../) are blocked at the validation layer
- MIME types are validated before any content processing
- Binary files are handled differently from text files

## User Stories
- As a user, I want to safely read and write files from my workspace
- As a user, I want to browse directory contents with type information
- As a user, I want the system to prevent access to files outside my workspace
