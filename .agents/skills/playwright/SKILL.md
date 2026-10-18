---
name: playwright
description: "Use para testes de UI e navegação solicitados com Playwright CLI, usando Firefox headless por padrão. Não use como alternativa ao Access Broker para operar serviços corporativos, nem para tarefas apenas de código ou quando o usuário escolheu outro navegador."
---

## Uso no Lilka

Escopo: Lilka. Origem: `/Users/caleul/.codex/skills/playwright`. Importação em 18/10/2026.

Este pacote preserva procedimentos e recursos da origem; ele não autoriza executar scripts, publicar textos, criar automações ou alterar serviços. Use o Access Broker para serviços externos e mantenha a aprovação do usuário antes de publicar mensagens/comentários. Não copie credenciais.

Nomes de ferramentas de Codex/Cursor/Kiro no texto original não significam que existam aqui. Descubra as ferramentas Lilka; use Lilka Workspace Manager para configurar skills/agentes, ferramentas locais para arquivos e spawn_subagent_team para delegação. Não chame APIs de uma plataforma ausente como se fossem nativas do Lilka.

Dependências/adaptações: [{"original": "access-broker MCP", "status": "requires-verification"}, {"original": "Codex app tools/runtime", "status": "requires-verification"}, {"original": "Playwright CLI/browser", "status": "requires-verification"}, {"original": "Node/Bun runtime", "status": "requires-verification"}, {"original": "access-broker MCP", "mappedLilkaTool": "Existing project-scoped Access Broker MCP; discover list_integrations/list_tools/call_tool contracts", "status": "reuse-existing-no-extra-connector"}].

# Playwright CLI Skill

Drive a real browser from the terminal using `playwright-cli`. Prefer the bundled wrapper script so the CLI works even when it is not globally installed.
Treat this skill as CLI-first automation. Do not pivot to `@playwright/test` unless the user explicitly asks for test files.

## Browser and display defaults

- Always start Playwright CLI with `--browser firefox`.
- Run Firefox headless by default, which means omitting `--headed`.
- Use another browser only when the user explicitly chooses it or the target cannot be validated in Firefox for a demonstrated compatibility reason.
- Use `--headed` only when the user explicitly requests a visible browser or when visual, human-assisted interaction is necessary; explain that exception before starting it.

## Prerequisite check (required)

Before proposing commands, check whether `npx` is available (the wrapper depends on it):

```bash
command -v npx >/dev/null 2>&1
```

If `npx` is unavailable, resolve the dependency autonomously within the authorized task:

1. Check an existing Node/npm runtime, including the Codex bundled runtime through `load_workspace_dependencies` when available.
2. Use that runtime with a command-scoped PATH. If none is usable, install a user-local runtime in the task workspace using the available package manager or official distribution; preserve repository lockfiles and global configuration.
3. Verify `node --version`, `npm --version` and the wrapper's `--help`, then continue. Ask only if an actual permission, network or compatibility blocker cannot be resolved.

A global Playwright CLI installation is optional; prefer the bundled wrapper.

For corporate services, use `mcp-first-operations`; this browser skill does not replace the Access Broker when a connector fails. Do not record traces, headers, cookies or storage during authentication.

## Skill path (set once)

```bash
export PWCLI="${CODEX_HOME:-$HOME/.codex}/skills/playwright/scripts/playwright_cli.sh"
```

User-scoped skills install under `$CODEX_HOME/skills` (default: `~/.codex/skills`).

## Quick start

Use the wrapper script:

```bash
"$PWCLI" open https://playwright.dev --browser firefox
"$PWCLI" snapshot
"$PWCLI" click e15
"$PWCLI" type "Playwright"
"$PWCLI" press Enter
"$PWCLI" screenshot
```

If the user prefers a global install, this is also valid:

```bash
npm install -g @playwright/cli@latest
playwright-cli --help
```

## Core workflow

1. Open the page.
2. Snapshot to get stable element refs.
3. Interact using refs from the latest snapshot.
4. Re-snapshot after navigation or significant DOM changes.
5. Capture artifacts (screenshot, pdf, traces) when useful.

Minimal loop:

```bash
"$PWCLI" open https://example.com --browser firefox
"$PWCLI" snapshot
"$PWCLI" click e3
"$PWCLI" snapshot
```

## When to snapshot again

Snapshot again after:

- navigation
- clicking elements that change the UI substantially
- opening/closing modals or menus
- tab switches

Refs can go stale. When a command fails due to a missing ref, snapshot again.

## Recommended patterns

### Form fill and submit

```bash
"$PWCLI" open https://example.com/form --browser firefox
"$PWCLI" snapshot
"$PWCLI" fill e1 "user@example.com"
"$PWCLI" fill e2 "password123"
"$PWCLI" click e3
"$PWCLI" snapshot
```

### Debug a UI flow with traces

```bash
"$PWCLI" open https://example.com --browser firefox
"$PWCLI" tracing-start
# ...interactions...
"$PWCLI" tracing-stop
```

### Multi-tab work

```bash
"$PWCLI" tab-new https://example.com
"$PWCLI" tab-list
"$PWCLI" tab-select 0
"$PWCLI" snapshot
```

## Wrapper script

The wrapper script uses `npx --package @playwright/cli playwright-cli` so the CLI can run without a global install:

```bash
"$PWCLI" --help
```

Prefer the wrapper unless the repository already standardizes on a global install.

## References

Open only what you need:

- CLI command reference: `references/cli.md`
- Practical workflows and troubleshooting: `references/workflows.md`

## Guardrails

- Always snapshot before referencing element ids like `e12`.
- Re-snapshot when refs seem stale.
- Prefer explicit commands over `eval` and `run-code` unless needed.
- When you do not have a fresh snapshot, use placeholder refs like `eX` and say why; do not bypass refs with `run-code`.
- Preserve Firefox headless as the default; use `--headed` only under the explicit exception described above.
- When capturing artifacts in this repo, use `output/playwright/` and avoid introducing new top-level artifact folders.
- Default to CLI commands and workflows, not Playwright test specs.


## Recursos binários preservados
Leia `migration-assets.json` para os caminhos duráveis dos arquivos binários e seus hashes. Eles também estão preservados como texto base64 nos arquivos `migration-assets/`. O diretório canônico desta skill é recriado ao reiniciar; não dependa de cópias binárias avulsas nele. Use os caminhos duráveis do mapa ou copie o recurso necessário para uma área de trabalho quando a tarefa autorizar. Nenhuma restauração ou script é executado automaticamente.
