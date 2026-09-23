# Configurable System 1 Loop Context

**Gathered:** 2026-09-23
**Spec:** `.specs/features/configurable-system-one-loop/spec.md`
**Status:** Product interaction confirmed; ready for design.

## Feature Boundary

Make the existing System 1 decision loop an editable Agent preset. The user defines Choice, Noul and Score questions, their outcomes, and transitions to other questions, Tools, or termination entirely through the UI.

## Implementation Decisions

### Editor and graph

- The diagram is the sole editor for questions, rules, and connections. A selected node exposes its fields in the same editor.
- Any question can route to another question, a Tool, or a terminal step.
- Several true Noul outcomes execute in explicit priority order. A terminal route stops later routes.

### Preset

- Selecting a System 1 model when creating an Agent seeds the current Choice loop as editable configuration.
- After creation, the user can remove, replace, or change every seeded question and route.

### Agent's discretion

- Recommend visual density, route labels, graph validation, and inspection layout through the ADR.

### Proposed defaults still to confirm

- The graph is saved as an Agent-owned revision and active runs use a frozen revision.
- Invalid graphs are rejected before save, while an empty graph may be saved but cannot execute.

## Specific References

- Existing Jev `next_action` and argument-choice flow is the starting preset, not permanent runtime authority.
- Choice is exclusive; several Noul questions can match concurrently; Score measures an ordered numeric scale.

## Deferred Ideas

None.
