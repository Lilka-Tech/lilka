# Plugins

## 1. Propósito

**Plugins nativos** — extensões empacotadas (local ou Git) com versões, secrets, trust e bindings a agentes. Validação de manifest e componentes.

## 2. Entidades principais

- **`PluginEntity`** — plugin instalado, scope (global/project)
- **`PluginVersionEntity`** — versões imutáveis
- **`PluginComponentEntity`** — componentes bindáveis
- **`PluginAgentBindingEntity`** — agent ↔ component
- **`PluginSecretEntity`** / **`PluginRequirementEntity`**

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `listPlugins` | Query | Lista instalados |
| `inspectPlugin` / `importPlugin` | Mutation | Local path |
| `inspectPluginFromGit` / `importPluginFromGit` | Mutation | Import Git |
| `setPluginTrust` | Mutation | Trust flag |
| `setPluginSecret` / `deletePluginSecret` | Mutation | Secrets |
| `listPluginVersions` / `diffPluginVersion` | Query | Versioning |
| `activatePluginVersion` / `rollbackPlugin` | Mutation | Ativa/rollback |
| `bindPluginComponent` / `unbindPluginComponent` | Mutation | Bindings |
| `listAgentPluginBindings` | Query | Bindings do agente |
| `removePlugin` | Mutation | Remove plugin |

## 4. Fluxos de execução

1. Inspect → validação → import persiste versão inicial.
2. Activate version aplica componentes; rollback reverte.
3. Agent bindings expõem capabilities do plugin no runtime.

### Component kind `action_surface`

Manifest em `action-surface/manifest.yaml` (declarativo) ou `runtime: sandbox` com `sandboxEntry`. Após bind no agente, o manifest vira um `ActionProvider` aditivo (`extension:{id}`) no ciclo choice da Action Surface. Requer plugin trusted/active.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agents | bindings |
| Marketplace | entrega de plugins pagos |
| Messages | execução via componentes |

## 6. Arquivos-chave

- `src/server/lilka/plugins/plugins.module.ts`
- `src/server/lilka/plugins/inbound/plugin.router.ts`
- `src/server/lilka/plugins/application/services/native-plugin.service.ts`
