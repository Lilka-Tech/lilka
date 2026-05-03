# cowork

## Purpose
Finder-style file workspace with live folder refresh, explicit reload, and a side chat panel for user-directed actions.

## Responsibilities
- Browse the user's filesystem with breadcrumbs, back/forward, and view toggles
- Keep the currently open folder subscribed while Cowork stays mounted in the app shell
- Let the user manually reload the current folder when external changes happen
- Let the user compare two files to detect duplicates
- Attach the selected file as context in a side chat panel

## User Interactions
- Navigate directories via breadcrumb or grid clicks
- Leave Cowork and come back to the same folder state
- Reload the current folder from the header
- Select a file and open the chat panel to discuss/move it
- Open `DiffPreview` to verify duplicates (SHA-256 match)

## User Stories
- "As a user I leave Cowork and return to the same folder with its contents refreshed."
- "As a user I find and delete duplicate copies of the same contract file."
