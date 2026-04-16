# Skills

## Purpose
Manages file-based AI skill definitions with frontmatter metadata, bash script execution, filesystem synchronization, and CLI operations.

## Responsibilities
- Create, edit, and delete skill definitions
- Parse skill frontmatter metadata from YAML files
- Execute skill-defined bash scripts
- Synchronize skill files with the filesystem
- Manage skill group categorization
- Support CLI-based skill installation and management

## Domain Rules
- Skills are file-based: each skill is a directory with a frontmatter.yaml
- Skills can define bash scripts that run during execution
- Skills belong to groups for organization and discovery
- File changes on disk are synced to the database automatically
- Skill scripts execute within the user's workspace context

## User Stories
- As a user, I want to create custom skills that define capabilities for my agents
- As a user, I want to install skills from the marketplace or CLI
- As a user, I want my skills to stay in sync with filesystem changes
- As a user, I want to organize skills into logical groups
