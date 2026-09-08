# Landing production — 2026-09-07

## Decided

- Preserve the existing React/Vite website; no Next.js migration. Reuse background #121214, panel #18181b, text #f4f4f5, muted #b4b4b8 and blue accent #0070f3 / #3b9eff, Inter and DM Mono, and existing 128px section rhythm.
- The user's follow-up explicitly authorizes script-generated motion and supersedes the earlier live Electron capture prerequisite. These are explanatory illustrations, visibly labelled as such, without manufactured app windows or claimed execution evidence.
- Keep nine sections and the requested positioning. Correct claims that conflict with product behavior: private memory stores are excluded from shared snapshots; independent review does not guarantee zero bias; the editing clip illustrates a pipeline instead of claiming a real agency produced it.
- Publish all source scripts, media variants, local font licenses, legal documents and checks together on dev; update the existing dev-to-main PR. Production promotion remains the main-branch workflow after merge.

## Completed

- Five 2880×1800, 60fps clips (10/14/10/8/12 seconds), each with silent H.264 MP4, VP9 WebM, PNG/WebP poster and SHA-256 provenance. Reproducible Canvas/ffmpeg scripts and three SVG/PNG/WebP diagrams live under the website assets workflow.
- Legal/credit pages share the dark design tokens and the correctly sized wordmark; verified at 320px without overflow.
- Responsive landing, consistent section reveals, reduced-motion posters, manual pause, offscreen pause, error fallback, local fonts and download links. Desktop hero fits two lines. Mobile assets stack above copy.
- Privacy, retention and terms updated. Original versioned contributor agreement preserves ownership while licensing incorporation and commercial distribution. The page prepares a declaration; personal GitHub comments are the acceptance evidence.
- CLA checker verifies current version/hash and linked human PR/commit/coauthors. Existing rights holders are explicitly distinguished from signers; known tool coauthor attributions are identified separately and do not exempt the responsible human.
- Public contributor credits are derived from GitHub profiles and refreshed at deployment. No invented names or signatures.
- Dedicated website CI validates metadata/codecs/dimensions/fps/duration/no audio/hashes, website tests and distributable assets. Normal builds verify committed hashes without adding ffmpeg as a production-host prerequisite.
- Desktop PR builds validate all three packaging targets without publishing releases or receiving release signing secrets. Desktop binaries now upload directly to a draft Release after validation; publication requires every installer/update file/report, and PRs perform packaging without uploading duplicate binaries. SBOM artifact retention is two days. Cloud validation applies to all dev/main PRs.

## Validation evidence

- Media inspection and ffprobe gate passed for every MP4/WebM/PNG/WebP output.
- Browser: 1440px desktop and 390px mobile, 44px mobile hero, no horizontal overflow; decoded all five MP4s at 2880×1800. Hero plays; offscreen clips pause. Agency anchor and local contribution declaration/copy/PR link work. No console errors observed.
- Agreement checker scanned all 886 commits of the actual PR #16 using the immutable paginated comparison (the PR-list REST/GraphQL APIs truncate at 250); missing pages, inconsistent counts and duplicate commits fail closed. Result: all human authors covered as the existing project licensor; no acceptance comment was posted by automation.
- Passed locally: 22 unit tests / 79 assertions, full TypeScript check, frozen installation, runtime policy, actionlint and production bundle. Website CI and CLA verification also passed on GitHub at a5f93b0c; current-head checks are tracked in PR #16.

## Packaging correction

- The first PR matrix exposed Linux core size of 102.9 MiB against its 100 MiB budget. Keep the budget and compact internal identifiers in an esbuild pass that preserves observable names. Bun identifier minification with keepNames failed the fresh-database smoke and was rejected.
- The selected compaction reduced the main bundle from about 20.6 MB to 14.6 MB. The macOS runtime smoke passed fresh database, restart/dynamic port, PDF retrieval, project filesystem boundary and terminal checks (79.8 MiB core); PR matrix at ab86630b passed runtime smoke before and after packaging: Linux 97.2 MiB core, macOS 79.8 MiB, Windows 103.9 MiB (110 MiB Windows budget). All three failed only at artifact upload because of quota.

## External constraints

- With explicit user approval, removed 41 artifacts from 28 completed runs (7.15 GiB), preserving all Releases and the latest successful desktop artifacts. Those three remaining artifacts total 1.04 GiB against the Free plan's 500 MB allowance; additional cleanup authorization is pending. Quota recalculation can lag cleanup. Six release lifecycle/asset tests cover complete drafts, per-platform reports, missing/empty files, and rejecting PR/public-release mutations.
- GitHub rejects branch-protection configuration for this private repository under its current plan. The CLA workflow is not by itself a merge lock. Enable its required status when the plan supports protection. Initial trusted CLA workflow activation occurs when this implementation reaches main; the dev push workflow validates the current integration PR meanwhile.
- No production deployment or release is claimed before main is merged. No successful model-backed demo execution is claimed by these assets.
