# Lilka website motion assets

The landing page uses four product tours (transparency, context, agencies, permissions) recorded from the real Lilka desktop UI.

Record: `bun run record:website-tours` (needs API :3000, Vite :5173, Electron build).

Re-render from frames: `bun run render:website-assets`. Validate: `bun run check:website-assets`.

Each scene is checked in as H.264 MP4, VP9 WebM, lossless PNG and WebP posters at 2880×1800 (60fps, no audio). JSON metadata records `source: "product tour"`, generator, storyboard and integrity hashes. Diagram SVGs live in `../diagrams/`.
