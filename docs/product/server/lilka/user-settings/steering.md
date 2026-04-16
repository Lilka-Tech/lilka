# User Settings

## Purpose
Manages user application settings and AI model preferences, providing defaults for first-time users.

## Responsibilities
- Store and retrieve user-specific settings
- Manage default AI model preferences for each user
- Seed default model preferences on first access
- Update user settings with validation

## Domain Rules
- Each user has exactly one settings record
- Model preferences determine the default AI model for new agents and tasks
- Default settings are seeded automatically on first access
- Settings updates validate input format

## User Stories
- As a user, I want to set my preferred default AI model
- As a user, I want my settings to persist across sessions
- As a user, I want sensible defaults without manual configuration
