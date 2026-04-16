# Packages

## Purpose
Handles portable import/export of all domain entities (agencies, agents, skills, tools) as shareable package files with validation and name conflict resolution.

## Responsibilities
- Export entities as portable, validated package files
- Import packages with full schema validation
- Resolve name conflicts during package import
- Validate all entities before persisting imported packages
- Support importing packages from the marketplace

## Domain Rules
- All packages must conform to the LilkaPackageSchema
- Name conflicts during import can be resolved by renaming or overwriting
- Import validates every entity in the package before any are persisted
- Packages are self-contained and include all dependencies
- Import/export preserves relationships between entities

## User Stories
- As a user, I want to export my agent as a shareable package
- As a user, I want to import packages from the marketplace
- As a user, I want to resolve name conflicts when importing a package
