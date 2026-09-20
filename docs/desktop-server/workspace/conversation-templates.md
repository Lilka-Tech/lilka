# Conversation Templates

## 1. Propósito

Templates reutilizáveis de **prompt inicial** por projeto — aceleram criação de conversas com contexto pré-definido.

## 2. Entidades principais

**`ConversationTemplateEntity`** (`conversation-templates/domain/entities/conversation-template.entity.ts`):

- `id`, `projectId`, `name`, `content` (prompt template)
- Metadados de ordenação e timestamps

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `listByProject` | Query | Templates do projeto |
| `create` | Mutation | Cria template |
| `update` | Mutation | Atualiza |
| `delete` | Mutation | Remove |

## 4. Fluxos de execução

1. Usuário gerencia templates na UI de projetos.
2. Ao criar conversa, cliente pode aplicar template como primeira mensagem ou system context.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Projects | escopo `projectId` |
| Conversations | consumo na criação de chat |

## 6. Arquivos-chave

- `src/server/lilka/conversation-templates/conversation-templates.module.ts`
- `src/server/lilka/conversation-templates/inbound/routers/conversation-template.router.ts`
- `src/server/lilka/conversation-templates/domain/entities/conversation-template.entity.ts`
