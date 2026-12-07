# Contributing to Lilka

Thank you for helping improve Lilka. We welcome focused contributions that make
the product more reliable, understandable, and useful while preserving its
architecture and product direction.

All community activity is subject to our [Code of Conduct](src/infrastructure/repo/rules/CODE_OF_CONDUCT.md).
Every external contributor must accept the [Lilka Individual Contributor License
Agreement](src/infrastructure/repo/rules/CLA.md) before a pull request can be merged.

## Good contributions to start with

You may open a pull request directly for:

- documentation corrections and improvements;
- reproducible bug fixes;
- missing or improved tests;
- accessibility, performance, and platform compatibility fixes;
- small extensions to behavior that already exists.

Search existing issues, discussions, and pull requests before starting.

## Discuss substantial changes first

Start a [GitHub Discussion](https://github.com/Lilka-Tech/lilka/discussions) and
wait for explicit maintainer approval before implementing:

- new product areas or major user-facing features;
- architectural changes or new system boundaries;
- new extension points, public APIs, or persistent data formats;
- large dependencies or framework replacements;
- changes to licensing, security posture, cloud economics, or governance.

An approved discussion means the idea is suitable for exploration. It does not
guarantee that a particular implementation will be merged. Lilka Tech retains
final authority over product direction, architecture, releases, and acceptance
of contributions.

## Development setup

Follow [README.md](README.md#run-from-source) for prerequisites, environment
configuration, commands, repository structure, and validation practices.

Keep project ownership boundaries explicit. A project's configured local folder
is a hard boundary: code and file features must not expose sibling paths. ACP is
an execution backend for a Lilka-owned agent; it does not take ownership of the
agent's prompt, tools, skills, or memory.

## Before opening a pull request

1. Keep the change focused and avoid unrelated cleanup.
2. Add or update tests for changed behavior.
3. Update user or developer documentation when behavior changes.
4. Run the smallest relevant test slice through the bounded test runner.
5. Run `bun run typecheck` and `bun run lint`.
6. Review the diff for secrets, generated artifacts, and unrelated files.
7. Use a Conventional Commits title, such as `fix: preserve agent context` or
   `docs: explain local setup`.

Potentially long tests must use:

```bash
bun run test:bounded -- <command> [args...]
```

Do not leave Bun, Electron, Vite, or Lilka server processes running after test
or performance work.

## AI-assisted contributions

AI assistance is allowed, but disclosure is required. In the pull request,
identify the tools used and describe their role, for example:

> This change was implemented with Codex. I reviewed every changed line and ran
> the tests listed below.

or:

> I used ChatGPT to understand the module, but authored the implementation
> manually.

The contributor remains fully responsible for correctness, security, licensing,
tests, and communication. Do not submit generated material you do not understand
or have the right to contribute. Do not use AI output to fabricate test results,
issue reproduction, authorship, or review evidence.

## Rights and third-party material

Only submit work you created or are legally entitled to contribute. If an
employer or client may own your work, obtain authorization before contributing.
Identify all third-party code, assets, data, or generated material and include
its source and license.

The CLA preserves your authorship while granting LILKA TECH LTDA - ME the rights
required to use, modify, distribute, relicense, and commercialize accepted
contributions. The repository remains licensed under Elastic License 2.0.

## Review and merge

Maintainers may ask for changes, tests, documentation, or a different technical
approach. Pull requests may be closed when they are out of scope, duplicate
existing work, conflict with product direction, lack required evidence, or would
create disproportionate maintenance cost.

All required checks, including the CLA status, must pass before merge. A review
or prior discussion does not override these requirements.

## Security and conduct

Do not report vulnerabilities in a public issue. Follow [SECURITY.md](src/infrastructure/repo/rules/SECURITY.md).

Conduct reports use a public issue by project policy. The channel is not
confidential; do not include private information, security-sensitive evidence,
or personal data you are not authorized to publish.
