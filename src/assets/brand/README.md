# Lilka brand assets

This folder is the source of truth for the Lilka visual identity, extracted directly from the Adobe Illustrator master file.

- `lilka-brand-source.ai`: original Adobe Illustrator source file (palette, wordmark, and `lk` monogram variants).
- `brand-vectors.ts`: canonical vector path definitions, palette tokens, and all 6 official `lk` tone variants imported by React components.
- `icon.svg`: canonical compact `lk` monogram (`#386641` on `#CBD500`, rounded square `rx="8"`).
- `icon.png`: `1024×1024` rasterized `lk` monogram (also copied to `src/client/website/public/images/lilka-icon.png`).
- `favicon-32x32.png`: `32×32` PNG favicon fallback derived from `icon.svg`.
- `apple-touch-icon.png`: `180×180` iOS home-screen icon derived from `icon.svg`.
- `logo.svg`: canonical horizontal `lilka` wordmark in `#CBD500` (transparent background).
- `logo-black.svg`: monochrome black horizontal `lilka` wordmark for light surfaces (e.g. `README.md` light mode).
- `logo.png`: `1200×552` rasterized horizontal `lilka` wordmark (transparent background) fallback.

Generated desktop packaging files live under `src/assets/packaging/` and are rebuilt from `src/assets/packaging/icon-source.png` with `bun run build:icons`.
Product code should import the source vectors or SVGs from this folder instead of creating additional copies.
