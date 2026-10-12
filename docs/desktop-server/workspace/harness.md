# Harness

## 1. Propósito

**Harness portável (v0)** — mantém a configuração compartilhável do projeto e o histórico colaborativo sincronizados entre o SQLite transacional (por projeto) e uma árvore versionável no disco. Reconciliação bidirecional, trust em paths executáveis e manifesto `lilka.json` substituem o layout legado v4 (`manifest.yaml`, snapshots e eventos JSON) no runtime atual.

> **Não confundir com Harness UI:** no client, `/projects/:id/harness/*` é a **shell de configuração do projeto** (workshop, triggers, sharing, behaviors). Este doc descreve o módulo server `harness` (sync portátil + compatibilidade Git legada).

### Onde ficam os dados

| Local | Conteúdo |
|-------|----------|
| `<workspace>/.agents/` | Raiz portátil embutida (`HARNESS_DIRECTORY_NAME` em `harness-git.schema.ts`). Arquivos versionáveis: `lilka.json`, `lilka-agents/`, `skills/`, `conversations/`, etc. |
| Raiz de repositório Harness dedicado | Mesma árvore relativa, sem subpasta `.agents` extra |
| `~/.lilka/` | Dados da **instalação** Lilka (SQLite principal, caches, plugins e cópias privadas de memória) — **não** é pasta do projeto |
| `<workspace>/.lilka/` | Formato legado v4; **não** é lido nem escrito pelo harness v0 embutido |
| `<workspace>/.agents-tmp/` | Scratch efêmero para processos filhos (ACP/terminal); não faz parte do Harness versionável |

Um snapshot legado v4 que tenha sido arquivado manualmente pode permanecer em `.agents/lilka/harness-v4/` apenas como referência; o runtime v0 **não** o consulta.

## 2. Entidades principais

- **`HarnessProjectionStateEntity`** — projeção do estado harness por projeto (fluxos legados / dedicated)
- **`HarnessTrustDecisionEntity`** — decisões trusted/rejected por path+digest
- **`lilka.json`** — manifesto portátil (identidade, digests, tombstones, checkpoints)
- Eventos: **`HarnessEventV1`** (schema em `shared/schemas/harness-git.schema.ts`)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `status` | Query | Status harness / sync portátil do projeto |
| `initialize` | Mutation | Inicializa `.agents` a partir do snapshot local (SQLite) |
| `setSharing` | Mutation | Liga/desliga **Sincronizar `.agents`** (`harnessSharingEnabled`) |
| `ensureSharingFromDisk` | Mutation | Reativa sync quando há conteúdo no disco |
| `previewPortableMigration` | Query | **v0:** rejeita com `BadRequest` (sem UI de migração `.lilka` → `.agents`) |
| `executePortableMigration` | Mutation | **v0:** rejeita com `BadRequest` |
| `migrateV4` | Mutation | Compatibilidade interna / testes (não substitui o toggle de sync na v0) |
| `setHarnessRepository` | Mutation | Define repo Git dedicado do harness |
| `appendEvent` | Mutation | Append evento V1 (histórico legado) |
| `reconcile` | Mutation | Reconcilia estado local vs arquivos portáteis |
| `decideTrust` | Mutation | Trust/reject path |

## 4. Fluxos de execução

1. **Ativar sync** — o usuário liga **Sincronizar `.agents`**. Se ainda não existir árvore portátil, `setSharing` chama `initialize`, que projeta agents, agencies, skills, conversas e demais recursos do SQLite para `<workspace>/.agents/` (inclui `lilka.json` e diretórios Lilka).
2. **Sync contínuo** — mutações locais atualizam o SQLite e projetam de volta para `.agents`; edições externas (Git ou editor) entram por reconciliação e watcher.
3. **Desativar sync** — para leitura/escrita entre Lilka e `.agents`; **não** apaga arquivos nem o banco.
4. **Trust** — mudanças executáveis importadas exigem decisão humana antes da ativação.
5. **Legado** — projetos com `.lilka` embutido antigo não passam por wizard de migração na v0; o caminho suportado é habilitar sync para materializar `.agents` a partir do estado local atual.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Projects | snapshot build/apply, `harnessSharingEnabled`, adoption status |
| Git Status | estado de repositório (workspace e Harness dedicado) |
| Hooks | configuração por escopo e inspeção do plano efetivo |
| Memórias | SQLite como fonte de verdade; cópia em `memory/`, com principal `memory/memory.md` |
| ACPs | bindings na reconcile |
| Cloud Projects | bundles e sync remoto |

## 6. Arquivos-chave

- `src/server/shared/schemas/harness-git.schema.ts` — `HARNESS_DIRECTORY_NAME = '.agents'`
- `src/server/lilka/harness/harness.module.ts`
- `src/server/lilka/harness/inbound/routers/harness.router.ts`
- `src/server/lilka/harness/application/services/project-harness.service.ts`
- `src/server/lilka/harness/portable/portable-root-resolver.service.ts`
- `src/server/lilka/harness/application/services/harness-reconciliation.service.ts`

SDD e épicos: [dotagents-project-portability.md](../../sdd/dotagents-project-portability.md).
