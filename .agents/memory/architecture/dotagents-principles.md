<!-- lilka-memory-v1 {"id":"f5382a41-8383-4f9c-9850-fd532886a275","title":"dotagents-principles.md","deleted":false,"createdAt":"2026-12-16T03:52:39.828Z"} -->
# Princípios DotAgents (.agents/)

## Fonte de verdade em disco
- O diretório `.agents/` é agnóstico de vendor e versionável no repositório (exceto `.sdk/` e `.env*`).
- Edições externas (via editor, git pull ou outro agente) hidratam o banco local automaticamente via `HarnessProjectionRefreshService`.
- Edições feitas pela interface do Lilka projetam de volta de forma atômica para `.agents/`.

## Hierarquia de escopos
1. **Projeto** (`<repo>/.agents/`): configuração efetivamente aplicada em runtime.
2. **Console / Usuário** (`~/.agents/`): referência global de provedores, catálogo de modelos e templates reutilizáveis que o projeto pode clonar para o próprio `.agents/`.
