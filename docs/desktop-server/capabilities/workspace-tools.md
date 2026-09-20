# Workspace Tools

## 1. Propósito

Subconjunto de tools registradas no catálogo **`workspace`** — inclui as **8 ferramentas de Knowledge Labs** e outras operações de workspace. Módulo Nest separado (`WorkspaceToolsModule`) que estende o registro sem acoplar domain de KL ao core de tools.

## 2. Entidades principais

Não possui entidades próprias — usa `ToolEntity` do módulo Tools com `group: workspace`.

Tools de Knowledge (ver `KNOWLEDGE-LABS.md`):

| Tool | Função |
|------|--------|
| `query_knowledge_labs` | Descobre labs |
| `search_knowledge` | Busca conteúdo |
| `read_knowledge_source` | Lê estrutura/source |
| `propose_knowledge_note` | Propõe nota (aprovação humana) |
| `generate_knowledge_artifact` | Cria artifact draft |
| `query_knowledge_notes` | Lista notas |
| `query_knowledge_artifacts` | Lista artifacts |
| `add_knowledge_source` | Adiciona source |

## 3. Procedures tRPC

Nenhuma procedure dedicada — expostas via catálogo de tools (`queryTools`, `queryCapabilityCatalog`) e executadas em runtime pelo `ToolRegistryAdapter`.

## 4. Fluxos de execução

1. Agente com permissão de workspace tool invoca via LLM function call.
2. Handler valida `projectId` ativo — nunca cruza fronteira de projeto.
3. Writes permanentes passam por notes/artifacts com governança humana.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | registro e discovery |
| Knowledge Labs | use-cases de search/add/propose |
| Tool Call Permissions | allowlist |
| Messages | execução em chat/tasks |

## 6. Arquivos-chave

- `src/server/lilka/tools/workspace-tools.module.ts`
- `src/server/lilka/tools/outbound/tools/lilka/` — implementações workspace
- `src/server/lilka/knowledge-labs/KNOWLEDGE-LABS.md` — contrato das 8 tools
