# Agency and Hook UI acceptance tests

Run the UI scenarios with Firefox headless:

```sh
bunx playwright test --config test/e2e/lilka/agency/playwright.ui.config.ts
```

The server starts an isolated Nest application and Vite UI on port 5175. It uses a temporary, file-backed SQLite database and private runtime storage; it does not use the development application's database, providers, credentials or QA configuration. Port 5175 must be free. Failure traces and execution evidence are stored in `output/playwright/agency-workshop/`.

`tests/workshop-ui.e2e.test.ts` covers:

- Creating and editing a parent agency and a subagency through Workshop.
- Creating/editing agent, subagency and parallel steps, assigning two distinct parallel agents, and drawing persisted workflow arrows through DOM drag events.
- Creating a project-owned Skill, adding its audit script and editing its manifest through the UI.
- Creating and editing all 11 executable Hook events in the Project scope, a script Hook on the Agent, and native compression Hooks on the Project and User.
- Checking that the four observation-only events expose no action choices.
- Sending a chat through Work and verifying actual script effects from session/message Hooks in the workspace audit file.
- Creating and running a task through Work, including the real subagency executor, concurrent workers, result aggregation and terminal routing. Both workers must overlap, and their results must reach consolidation.
- Reading completion through a separate SQLite connection, then reloading the browser and opening the durable history.
- Executing an intentionally failing script Hook, editing it through Settings, and confirming that the next chat executes the repaired Hook successfully.

Provider/model/agent/workspace prerequisites are seeded, and model tokens/tool-call intent are deterministic fixtures. The agencies under test, their configuration, Hooks and task creation are **not** seeded: the browser writes them through the product UI. Nest services, Hook script processes, routing, workflow execution, persistence and UI rendering run normally. This suite does not validate an external ACP binary or model's decision quality, and does not claim a live compression or tool-error event was triggered by the short chat.

Run the full agency regression suite (including these UI tests):

```sh
bunx playwright test --config test/e2e/lilka/agency/playwright.config.ts
```
