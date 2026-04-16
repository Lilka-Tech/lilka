# Providers

## Purpose
Manages AI model provider definitions with classification (local vs remote, authenticated vs unauthenticated) for flexible AI infrastructure configuration.

## Responsibilities
- Create and manage AI provider definitions
- Classify providers by deployment type (local/remote)
- Manage provider authentication requirements (API key vs none)
- Seed default provider catalog (OpenAI, Anthropic, Ollama, etc.)
- Link providers to their available models

## Domain Rules
- Providers are classified by deployment type: local (Ollama) or remote (API-based)
- Some providers require API keys while others (local) do not
- A provider can host multiple models
- Provider classification affects how they are called and authenticated

## User Stories
- As a user, I want to configure which AI providers are available
- As a user, I want to add my API keys for remote providers
- As a user, I want to use local providers like Ollama without API keys
