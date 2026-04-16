# Tasks

## Purpose
Manages task execution with dependency resolution, real-time progress streaming, and event-driven completion handling.

## Responsibilities
- Create and manage task definitions
- Resolve task dependencies before execution
- Execute tasks with real-time progress streaming
- Emit completion and failure events to subscribers
- Track task progress chunks for UI updates

## Domain Rules
- Tasks can depend on other tasks; blocked tasks wait for dependencies
- Progress is streamed in real-time via tRPC subscriptions
- Task completion triggers downstream dependent tasks
- Failed tasks emit failure events with error details
- Tasks are scoped to a user and agency context

## User Stories
- As a user, I want to run an agency as a task and watch its progress in real-time
- As a user, I want tasks to wait for their dependencies before starting
- As a user, I want to see detailed progress for each step in a task
