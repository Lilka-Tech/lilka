# tasks

## Purpose
Gerenciar tarefas executadas por agentes: criação, dependências, execução, streaming de resultado.

## Responsibilities
- CRUD de tasks
- Resolver grafo de dependências entre tasks
- Executar task via agente
- Fazer stream de progresso
- Agregar tokens, duração e custo quando a execução retorna usage

## Domain Rules
- Tasks podem depender de outras (DAG)
- Execução só inicia quando dependências estão concluídas
- Usage é scoped pelo perfil corrente, com fallback para rows legadas sem `userProfileId`
- Tokens aceitam aliases do AI SDK (`inputTokens/outputTokens`, `promptTokens/completionTokens`)

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
