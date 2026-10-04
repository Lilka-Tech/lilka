# Notification navigation — 2026-10-04

User evidence: a two-second screen recording shows the QA agency task history opened after a notification; the user reports that navigation stops responding. The recording does not expose the click that opens the notification or application errors.

Confirmed defect: agency/task notification routing used the last visited project, ignoring task ownership. Completion/failure notifications omitted project ownership. This can open agency/task identifiers inside another project's workspace.

Implemented:
- Include task project (or owning agency project) and agency identity in completion/failure notification metadata.
- Resolve destinations from explicit metadata, then persisted task/agency for legacy notifications, before consulting the last project fallback.
- Preserve runtime imports required for Nest constructor injection. Formatter conversion to type-only imports was caught by the real notification E2E and reverted.

Validation:
- Fourteen focused destination/notifier tests pass.
- Firefox headless E2E executes a real task and receives its real notification, visits a different project, clicks the notification, checks the original project/task, switches to Conversations, and returns to Projects.
- The same test exercises the public floating-notification event, clicks the notification inside the dialog, verifies that the backdrop/dialog disappear, and again navigates away from task history.
- Only model transport is controlled for task completion. Routing, notification persistence, project linking, and UI interactions are real. Screenshot: `output/playwright/agency-regression/notification-navigation.e2-d6964-kspace-navigation-available/notification-task-navigation.png`.
- Full navigation freeze reported in the recording was not reproduced in Firefox. The local desktop/dev runtime was stopped during this investigation; this change does not establish the cause of a separate Electron freeze.
