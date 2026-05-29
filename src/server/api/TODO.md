# Marketplace Appearance TODO

The Lilka backend now expects marketplace appearance payloads to be served in native Lilka formats.

Future marketplace work:

- Search Open VSX for compatible color themes and file icon themes.
- Download and validate `.vsix` packages without executing extension code.
- Convert VS Code theme/icon manifests into Lilka `appearance-theme` and `appearance-icon` payloads.
- Preserve VS Code/Open VSX editor colors and token colors under the Lilka theme `editor` field.
- Support native Lilka background payloads for color, texture, image, opacity, fit, repeat, and positioning.
- Inline icon assets as data URI/base64 values before serving them to Lilka.
- Expose marketplace endpoints for searching, downloading, and publishing ready-to-install Lilka appearance payloads.
- Persist published Lilka `appearance-theme` and `appearance-icon` records so Lilka can export local DB records back into the marketplace.
