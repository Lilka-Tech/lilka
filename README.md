<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src/assets/brand/logo.svg" />
    <source media="(prefers-color-scheme: light)" srcset="src/assets/brand/logo-black.svg" />
    <img src="src/assets/brand/logo.png" alt="Lilka" width="240" />
  </picture>

  <h3>A desktop workspace for building, running, and improving AI agents.</h3>

  <p>Chat with agents, connect them to real projects and tools, compose visual multi-agent workflows, and keep their skills, memory, and execution history under your control.</p>

  <p>
    <a href="https://lilka.tech">Website</a> ·
    <a href="https://github.com/Lilka-Tech/lilka/releases/latest">Download</a> ·
    <a href="CONTRIBUTING.md">Development</a> ·
    <a href="CONTRIBUTING.md">Contributing</a>
  </p>

  <p>
    <a href="LICENSE"><img alt="License: Elastic License 2.0" src="https://img.shields.io/badge/license-Elastic%202.0-6f4bf2" /></a>
    <a href="https://github.com/Lilka-Tech/lilka/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Lilka-Tech/lilka?display_name=tag" /></a>
    <img alt="Developer preview" src="https://img.shields.io/badge/status-developer%20preview-f59e0b" />
  </p>
</div>

> [!WARNING]
> Lilka is in developer preview and evolving quickly. Features, storage formats,
> APIs, and workflows may change without backward compatibility before the first
> stable release.

## What is Lilka?

Lilka brings the pieces of agentic work into one desktop environment:

- **Work with agents** — chat with multimodal agents that use tools, skills,
  configurable providers, and persistent memory.
- **Build Lines** — compose multi-agent workflows as visual graphs and follow
  their execution in real time.
- **Work on real projects** — give agents project-scoped access to code, files,
  terminals, Git, and language servers.
- **Own your setup** — run the desktop workspace locally and connect the model
  providers and ACP agents you choose.
- **Share capabilities** — discover and publish Lines, skills, and appearance
  extensions through the marketplace.

<table>
  <tr>
    <td><img src="src/client/website/public/images/lilka-chat-current.png" alt="Lilka Chat" /></td>
    <td><img src="src/client/website/public/images/lilka-agents-current.png" alt="Lilka Agents" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Chat and project work</strong></td>
    <td align="center"><strong>Agent configuration</strong></td>
  </tr>
  <tr>
    <td><img src="src/client/website/public/images/lilka-harness-current.png" alt="Lilka Harness" /></td>
    <td><img src="src/client/website/public/images/lilka-marketplace-current.png" alt="Lilka Marketplace" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Multi-agent workflows</strong></td>
    <td align="center"><strong>Marketplace</strong></td>
  </tr>
</table>

## Install Lilka

Download the newest desktop build from
[Lilka Releases](https://github.com/Lilka-Tech/lilka/releases/latest).

Published platforms and architectures are listed with each release. Lilka is
currently distributed as preview software; review the release notes before
upgrading.

## Run from source

Lilka uses [Bun](https://bun.sh) and currently supports development on macOS and
Linux.

```bash
git clone https://github.com/Lilka-Tech/lilka.git
cd lilka
bun install
bun run start:dev
```

Copy `src/infrastructure/env/.env.example` to `src/infrastructure/env/.env` for the local server, Platform API and coding-agents app. Vite client variables have their own template at `src/client/lilka/.env.example`.

This starts the local server, the Platform API (`:3001`), the coding-agents app (`:3003`), the website dev server (`:5179`), Vite and the Electron desktop app using your local Lilka data directory (`~/.config/lilkatech/lilka`) with live reload on every code change.
See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow and
[test/TEST-RUNNER.md](test/TEST-RUNNER.md) for validation commands and test tiers.

### Installing the desktop app locally

- `bun run install:dev` builds the desktop app from your current working tree and installs it to `/Applications/Lilka.app`.
- `bun run install:main` builds the desktop app from your local `main` branch (via a clean temporary worktree) and installs it to `/Applications/Lilka.app`.

### Platform API and apps

The Platform API owns identity, organizations, billing, projects and the first-party app registry. Product apps live under `src/server/apps/` and own their execution surfaces. The first app is `coding-agents`, with its own API, cloud runner and Nativeblocks Community UI.

### Repository layout

- `src/client/` — desktop, website and shared UI code.
- `src/server/` — Platform API, Lilka runtime and product apps.
- `src/shared/` — cross-runtime contracts and helpers.
- `src/infrastructure/` — local env, native builds, developer tooling and repository scripts/baselines.
- `test/` — unit, integration, E2E, performance and harness fixtures.
- Root files — Bun/TypeScript/quality/release configuration only.

### Storage for contributors

Each linked project's **portable harness and shareable agent configuration**
live in `.agents/` at the project root — git-friendly files you can version and
share with your team.

**Local installation state** — SQLite database, credentials cache, worktrees, and
similar runtime data — lives in `~/.config/lilkatech/lilka/` for new
installations. Installations created before the unified Lilka Tech config root
keep using `~/.lilka/`. That path is not the same as a project's `.agents/` folder.

In v0 there is no project-level `.lilka/` directory; use **sync** in project
settings to populate `.agents/` from the local database (and reconcile external
edits).

## Contributing

We welcome documentation improvements, bug fixes, tests, and focused extensions
to existing behavior. Large product features and architectural changes require
an approved [GitHub Discussion](https://github.com/Lilka-Tech/lilka/discussions)
before implementation.

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Every
external contributor must accept the [Lilka Individual Contributor License
Agreement](src/infrastructure/repo/rules/CLA.md) before a contribution can be merged. Community participation
is governed by our [Code of Conduct](src/infrastructure/repo/rules/CODE_OF_CONDUCT.md), and vulnerabilities
must follow our [security policy](src/infrastructure/repo/rules/SECURITY.md).

## License and trademark

Lilka is **source-available and developed in the open** under the
[Elastic License 2.0](LICENSE). You may use, copy, modify, and redistribute the
software subject to that license. You may not offer Lilka, or a modified version,
as a hosted or managed service that provides third parties with access to a
substantial set of Lilka's features.

Because of this managed-service restriction, Elastic License 2.0 is not an
OSI-approved open-source license. The Lilka name, logo, and related brand assets
are not licensed with the source code; see [NOTICE](NOTICE).

Lilka is developed by **LILKA TECH LTDA - ME** (Lilka Tech).
