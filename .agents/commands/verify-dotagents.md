---
id: 71111111-1111-4111-8111-111111111103
name: verify-dotagents
description: Valida contratos portáteis em .agents/ (agents, lines, commands, triggers, trigger packs, evals, skills e knowledge).
---

Inspecione a pasta `.agents/` do escopo ativo e verifique:
1. Todos os arquivos `agent.md`, `line.md`, `SKILL.md`, `commands/*.md`, `triggers/*.md`, `triggers/*/pack.yaml`, `evals/suites/*/suite.yaml` e `evals/proposals/*.md` possuem frontmatter YAML válido sem blocos JSON legados.
2. Nenhuma referência cruzada (`agent:...`, `agency:...`, `step:...`, `skill:...`) aponta para um recurso inexistente.
3. `.agents/.env` permanece listado em `.agents/.gitignore` e nunca está rastreado pelo git.
4. Todas as validações (`tsc --noEmit`, `biome check --config-path src/infrastructure/repo/configs/biome.json` e `bun test`) passam limpas.
