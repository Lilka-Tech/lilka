<!-- lilka-memory-v1 {"id":"34f2ae0d-4871-4a52-bf81-a3d1113b479a","title":"memory.md","deleted":false,"createdAt":"2026-12-16T03:52:39.830Z"} -->
# Lilka · Memória Principal do Projeto

- **Filosofia DotAgents:** Todo o estado portátil do Harness vive em `.agents/` (`agents/`, `lines/`, `commands/`, `triggers/`, `evals/`, `skills/`, `hooks/`, `tools/`, `knowledge/`, `memory/`). A UI lê e grava diretamente esses arquivos; o SQLite local atua como índice operacional e cache de execução.
- **Evals e Trigger Packs opcionais:** Suites portáteis vivem em `.agents/evals/suites/<slug>/`, sinais em `.agents/evals/signals/` e proposals em `.agents/evals/proposals/`. Trigger Packs vivem em `.agents/triggers/<pack>/` (ex.: pacote oficial opt-in `lilka-evals`). Evals são recomendados, nunca bloqueantes.
- **Lines e Stations:** Substituímos o conceito de *Agências/Etapas* por **Lines** e **Stations**. Cada station tem contexto limpo e passa a tarefa formalmente via `send_task` (avanço, retorno de revisão ou sub-line).
- **Segredos isolados:** Variáveis sensíveis ficam exclusivamente em `.agents/.env` (`0600`), sempre listadas no `.agents/.gitignore` e nunca enviadas para SQLite portátil ou snapshots compartilhados.
- **Guardrails obrigatórios:**
  - Sempre rodar Biome com `--config-path src/infrastructure/repo/configs/biome.json` (evita `useImportType` em construtores NestJS).
  - Todo teste unitário de harness/model deve isolar estado em `mkdtemp`, nunca depender de `~/.agents` ou `./.agents` reais.
