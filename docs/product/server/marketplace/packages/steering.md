# Packages Module

## Purpose
Bridges Lilka's entity packaging format (agencies, agents, skills) to the marketplace so sellers can export what they build in Lilka, validate it against the canonical package schema, and buyers can import purchased packages back into their own Lilka workspace.

## Responsibilities
- Export agencies, agents, and skills from Lilka as self-contained `LilkaPackage` documents
- Validate incoming package payloads against the `LilkaPackageSchema` before any mutation
- Import packages into Lilka, recreating the underlying entities (agency, agent, tool permissions, skill groups/files, commands, steps, models)
- Expose export, import, and validate operations over tRPC so the marketplace UI can drive them from the browser

## Domain Rules
- A package is always typed (`agency`, `agent`, or `skill`) and must match one of the canonical export shapes
- Packages must pass schema validation before being imported; invalid payloads are rejected, not partially applied
- Exporting never mutates the source entity; importing always creates new entities owned by the importing user
- Agent-tool permissions, skill groups, and skill files are preserved across export/import round-trips
- Package contents are the single source of truth for what shows up in a marketplace listing

## User Stories
- As a seller, I can export my agency, agent, or skill from Lilka as a package ready to attach to a marketplace listing
- As a seller, I can validate a package before publishing to surface schema errors early
- As a buyer, I can import a purchased or downloaded package and immediately use the agency/agent/skill in my workspace
- As a platform operator, packages travel between Lilka and the marketplace through one schema and one set of services
