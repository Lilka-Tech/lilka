# Appearance

## Purpose
Manages Lilka visual appearance assets and workspace display preferences.

## Responsibilities
- Store marketplace-installable themes and icon themes.
- Track the active theme, active icon theme, and local workspace preferences.
- Export and import appearance artifacts using the shared marketplace schemas.

## Domain Rules
- Active appearance is optional; defaults come from the client when no theme is applied.
- Theme and icon theme artifacts must validate against the shared marketplace artifact schemas.
- Workspace preferences are local product settings, not marketplace listings by themselves.
