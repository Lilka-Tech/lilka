# Triggers

## Purpose
Manages automation triggers (cron schedules and file watchers) that automatically execute tasks based on time or filesystem events.

## Responsibilities
- Create, edit, and delete trigger definitions
- Schedule cron-based task execution
- Monitor filesystem paths for changes (file watchers)
- Execute linked tasks when triggers fire
- Track trigger execution history and status

## Domain Rules
- Triggers are linked to exactly one task
- Cron expressions must be valid and parseable
- File watchers monitor specific paths or patterns
- Trigger execution failures are logged and reported
- Triggers can be enabled/disabled without deletion

## User Stories
- As a user, I want to schedule tasks to run automatically on a cron schedule
- As a user, I want tasks to run automatically when specific files change
- As a user, I want to enable or disable triggers without deleting them
