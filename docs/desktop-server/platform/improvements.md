# Improvements

## 1. Propósito

Propostas de **melhoria assistida** — agentes sugerem mudanças (tools, agents, etc.) que o usuário aprova ou rejeita antes de aplicar.

## 2. Entidades principais

**`ImprovementProposalEntity`** (`improvements/domain/entities/improvement-proposal.entity.ts`):

- `id`, `status` (pending/applied/rejected)
- `targetType`, `targetId`, `diff` ou payload de mudança
- Metadados de origem (tool `propose_improvement`)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryProposals` | Query | Lista propostas |
| `getProposal` | Query | Detalhe |
| `createProposal` | Mutation | Cria (via tool ou UI) |
| `applyProposal` | Mutation | Aplica mudança |
| `rejectProposal` | Mutation | Rejeita |

## 4. Fluxos de execução

1. Tool `improvement` cria proposal durante chat.
2. Usuário revisa no Console Updates ou inline.
3. `applyProposal` executa mutação no target (agent, tool config, etc.).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | `improvement.tools.ts` |
| Agents / Tools | targets de mudança |
| Client Console | section `updates` |

## 6. Arquivos-chave

- `src/server/lilka/improvements/improvements.module.ts`
- `src/server/lilka/improvements/inbound/routers/improvement.router.ts`
- `src/server/lilka/tools/outbound/tools/lilka/improvement.tools.ts`
