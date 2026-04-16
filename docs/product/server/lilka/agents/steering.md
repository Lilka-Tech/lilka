# Agents

## Purpose
Manages AI agent definitions that combine models, tools, and skills into configurable assistants with granular permissions.

## Responsibilities
- Create, edit, and delete agent definitions
- Define which tools an agent is permitted to use
- Link agents to AI models and skill sets
- Manage agent-tool permission mappings
- Seed default agent templates

## Domain Rules
- An agent must have a model assigned before it can execute
- Tool permissions control exactly which tools an agent can access
- Agents can be packaged and exported for sharing
- An agent cannot use tools it has not been granted permission for

## User Stories
- As a user, I want to define an AI assistant with specific capabilities and tools
- As a user, I want to configure which tools my agent is allowed to use
- As a user, I want to create specialized agents for different tasks
