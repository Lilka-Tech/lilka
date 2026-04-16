# Agencies

## Purpose
Manages AI workflow orchestrators that chain multiple agents and steps into cohesive pipelines with visual builders and output generation.

## Responsibilities
- Create, edit, and delete agency definitions
- Build visual workflow pipelines by composing steps
- Orchestrate multi-agent collaboration across steps
- Write agency execution outputs to configurable filesystem paths
- Manage agency lifecycle (draft, active, archived)

## Domain Rules
- An agency must have at least one step to be executable
- Steps execute in the defined order within the workflow
- Agency outputs are written to user-configurable filesystem paths
- An agency cannot be deleted while active tasks reference it

## User Stories
- As a user, I want to create a multi-step AI workflow that chains agents together
- As a user, I want to visually build a pipeline of tasks for my project
- As a user, I want to execute my agency and get consolidated output files
