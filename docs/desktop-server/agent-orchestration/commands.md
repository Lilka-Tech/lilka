# Commands

## 1. Propósito

Gerencia **comandos slash** configuráveis — atalhos que disparam prompts, agencies ou scripts com parâmetros, permissões e histórico. Escopados por projeto.

## 2. Entidades principais

**`CommandEntity`** (`commands/domain/entities/command.entity.ts`):

- `id`, `name`, `description`, `projectId`
- Implementação: prompt template, agency target, ou script
- Parâmetros schema, permissões de execução
- Metadados de trigger e histórico de invocações

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryCommands` | Query | Lista comandos (filtro por projeto) |
| `queryCommandById` | Query | Detalhe |
| `createCommand` | Mutation | Cria comando |
| `updateCommand` | Mutation | Atualiza |
| `deleteCommand` | Mutation | Remove |
| `copyCommandToProject` | Mutation | Copia para outro projeto |

## 4. Fluxos de execução

1. Usuário define comando no Workshop (overview, parameters, permissions, implementation, triggers).
2. Invocação no chat via slash — cliente resolve comando e delega a Messages ou Tasks conforme implementação.
3. Copy cross-project replica definição com remapeamento de IDs locais.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Projects | escopo `projectId` |
| Messages | execução prompt-based |
| Tasks / Agencies | execução workflow-based |
| Triggers | podem referenciar commands |

## 6. Arquivos-chave

- `src/server/lilka/commands/commands.module.ts`
- `src/server/lilka/commands/inbound/routers/command.router.ts`
- `src/server/lilka/commands/domain/entities/command.entity.ts`
- `src/server/lilka/commands/domain/use-cases/`
