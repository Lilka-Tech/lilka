# Agency Versions

## 1. Propósito

Versiona snapshots imutáveis de uma **agency** — permite salvar estado do grafo/steps como versão nomeada, consultar histórico e definir qual versão está **ativa** (`currentVersion`).

## 2. Entidades principais

**`AgencyVersionEntity`** (`agency-versions/domain/entities/agency-version.entity.ts`):

- `id`, `agencyId`, `label`, `createdAt`
- Payload serializado do grafo (steps, variáveis, configuração) no momento do snapshot
- Flag/indicador de versão corrente (via relação ou campo em agency)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryVersionsByAgency` | Query | Lista versões de uma agency |
| `queryVersionById` | Query | Detalhe de uma versão |
| `setCurrentVersion` | Mutation | Define versão ativa para execução |
| `saveAsNewVersion` | Mutation | Snapshot do estado atual como nova versão |

## 4. Fluxos de execução

1. Usuário edita agency no Workshop e aciona "Save as new version" → `SaveAsNewVersionUseCase` serializa estado atual.
2. Para rollback ou comparação, `queryVersionsByAgency` lista histórico; `setCurrentVersion` restaura qual versão tasks futuras usam.
3. Tasks em execução referenciam a versão corrente no momento do start.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agencies | FK `agencyId`, versão corrente |
| Steps | conteúdo versionado |
| Tasks | execução contra versão ativa |

## 6. Arquivos-chave

- `src/server/lilka/agency-versions/agency-versions.module.ts`
- `src/server/lilka/agency-versions/inbound/routers/agency-version.router.ts`
- `src/server/lilka/agency-versions/domain/entities/agency-version.entity.ts`
- `src/server/lilka/agency-versions/domain/use-cases/`
