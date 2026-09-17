# Lilka motion assets

These are scripted explanatory illustrations, not live Electron recordings. The user authorized this production method on 2026-09-07, replacing the earlier real-capture requirement. No synthetic execution is presented as product evidence.

All five scenes are checked in as H.264 MP4, VP9 WebM, lossless PNG and WebP posters at 2880×1800. Video is 60fps without audio. Each JSON file records duration, generator and file integrity hashes. Shared colors come from website tokens; Inter and DM Mono are bundled with their OFL licenses.

Reproduce with `bun run render:website-assets` (Node, FFmpeg and the locked `@napi-rs/canvas` dependency). Validate with `bun run check:website-assets`. The generator returns to the first pose at the loop seam; the editing example holds its output before this reset. The SVG sources and raster diagram variants are in `../diagrams`.

This production does not depend on local Lilka databases, test accounts, raw recordings, hosted AI, or the temporary demo project from the prior investigation.
