# Steps

## Purpose
Manages atomic execution units that compose agency workflows into ordered, configurable pipelines.

## Responsibilities
- Create, edit, and delete step definitions
- Define step configuration (agent, prompt, tools)
- Link steps to agencies in a specific execution order
- Track step-level execution status within tasks

## Domain Rules
- Steps belong to exactly one agency
- Steps execute in the defined order within the agency
- Steps define input/output schemas for data passing between steps
- A step cannot execute without being part of an agency
- Steps can be reordered within an agency without data loss

## User Stories
- As a user, I want to add steps to my agency workflow
- As a user, I want to configure each step with a specific agent and prompt
- As a user, I want to reorder steps in my workflow pipeline
