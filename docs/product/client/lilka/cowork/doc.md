# cowork

## Purpose
Finder-style file workspace with an AI co-pilot (Scout) that classifies files, suggests destinations, and surfaces smart folders.

## Responsibilities
- Browse the user's filesystem with breadcrumbs, back/forward, and view toggles
- Show AI classification per file (suggested destination + confidence)
- Highlight smart folders (to-organize, duplicates, screenshots, receipts) in the rail
- Let the user compare two files to detect duplicates
- Attach the selected file as context in a side chat panel

## User Interactions
- Navigate directories via breadcrumb or grid clicks
- Read the Scout banner at the top of the grid for bulk suggestions
- Select a file and open the chat panel to discuss/move it
- Open `DiffPreview` to verify duplicates (SHA-256 match)

## User Stories
- "As a user I clean up my Downloads by accepting Scout's per-file suggestions."
- "As a user I find and delete duplicate copies of the same contract file."
