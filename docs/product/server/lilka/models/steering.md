# Models

## Purpose
Manages AI model definitions, capabilities metadata, and provider mappings for model selection and discovery.

## Responsibilities
- Define AI models and their capabilities (text, image, reasoning)
- Manage model capability metadata for feature discovery
- Map internal models to OpenRouter provider identifiers
- Seed default model catalog on first run
- Support model filtering by capability requirements

## Domain Rules
- Each model defines explicit capabilities that agents can depend on
- Models are linked to providers which determine how they are accessed
- Model capabilities determine which features are available (reasoning, vision, etc.)
- Default models are seeded so the app works out of the box

## User Stories
- As a user, I want to choose which AI model powers my agent
- As a user, I want to filter models by capabilities I need
- As a user, I want to see model details before selecting one
