# Browser harness process ownership evidence

The browser agent directly observed the following rows from `ps -axo pid,ppid,%cpu,command` immediately before stopping the first Chromium run:

```text
35130 3274 0.7 bun run test/e2e/lilka/chat/server.ts
96044 96042 0.0 bun run test:bounded -- playwright test --config src/infrastructure/repo/playwright.config.ts --retries=0 --reporter=list,json --output=output/playwright/chromium-traces --trace=retain-on-failure
96045 96044 0.0 bun test/scripts/run-bounded-command.mjs playwright test --config src/infrastructure/repo/playwright.config.ts --retries=0 --reporter=list,json --output=output/playwright/chromium-traces --trace=retain-on-failure
96046 96045 0.0 node /Users/caleul/Documents/Work/Projects/lilka/node_modules/.bin/playwright test --config src/infrastructure/repo/playwright.config.ts --retries=0 --reporter=list,json --output=output/playwright/chromium-traces --trace=retain-on-failure
96054 96046 0.5 bun run test/e2e/lilka/agency/server.ts
96093 96046 0.1 bun run test/e2e/lilka/code/server.ts
```

The Chromium JSON startTime is `2026-09-19T10:01:33.312Z` (`ui-chromium-cache-before-results.json`). Thus 96093 is positively attributed to this task's Code test server.

The browser agent sent SIGINT to the owned Playwright PID 96046 and manually owned chat PID 35130. Playwright subsequently completed exit 130. After cleanup, `lsof -nP -iTCP:5174 -iTCP:5175 -iTCP:5176 -sTCP:LISTEN` returned no listener, and `ps` found none of the three chat/code/agency server.ts processes.

The browser agent did not read, remove or modify the real `~/.lilka/computer-history/.runtime/bridge.json`, and makes no claim about any prior bridge content or backup. Parent reported read-only PID/mtime metadata for its own ownership/cleanup decision; that file's credential was not shared or inspected here.
