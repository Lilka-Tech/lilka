# Projects

## Purpose
Groups conversations and optionally links an agency so users can keep related work organized around a concrete project context.

## Responsibilities
- Create, update, list, and delete projects
- Link or unlink one agency from a project
- Attach and detach conversations from a project
- Return project summaries and detail views for client navigation

## Domain Rules
- Project names are required and length-limited
- A project can be linked to at most one agency
- Conversation membership is explicit and validated through the conversations boundary
- Agency links are validated through the agencies boundary

## User Stories
- As a user, I want to group conversations under a project
- As a user, I want to connect a project to the agency responsible for that work
- As a user, I want project navigation to show related conversations without mixing unrelated chats
