# Providers

## 1. Propósito

Configura **provedores de LLM** — API keys, base URLs, OAuth linkage e teste de conectividade. Base para catalog de modelos.

## 2. Entidades principais

**`ProviderEntity`** (`providers/domain/entities/provider.entity.ts`):

- `id`, `name`, `type` (openai, anthropic, ollama, copilot, etc.)
- `apiKey`, `baseUrl`, config JSON
- Relação com `ModelEntity`

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryProviders` | Query | Lista providers |
| `queryProviderById` | Query | Detalhe |
| `createProvider` | Mutation | Cria |
| `updateProvider` | Mutation | Atualiza |
| `deleteProvider` | Mutation | Remove |
| `testProvider` | Mutation | Testa conexão |
| `syncAllModels` | Mutation | Sincroniza modelos de todos providers |

## 4. Fluxos de execução

1. Settings/Console Models → CRUD providers.
2. `syncAllModels` / ModelsModule `syncAccountModels` popula `ModelEntity`.
3. Agents referenciam modelos via `executionSequence`.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Models | FK providerId |
| Agents | executionSequence |
| OAuth Connections | providers OAuth-based |
| Messages | AI SDK adapter |

## 6. Arquivos-chave

- `src/server/lilka/providers/providers.module.ts`
- `src/server/lilka/providers/inbound/routers/provider.router.ts`
- `src/server/lilka/providers/domain/entities/provider.entity.ts`

## Chaves nomeadas

Cada provedor mantém a chave principal e pode ter várias chaves adicionais com identificadores e nomes próprios. As respostas da API retornam apenas `id`, `name` e `configured`; nunca retornam os valores das chaves adicionais. Ao editar uma chave existente, omitir seu valor preserva o segredo armazenado.

A seleção de modelo direto no Workshop e cada etapa de modelo personalizado podem informar `credentialId`. Uma chave explícita inexistente ou sem configuração produz erro; a execução não escolhe outra identidade. A chave principal continua sendo usada quando não há `credentialId`.

A tela de provedores permite selecionar uma chave e usar **Testar e sincronizar**. A conexão e a descoberta de modelos usam somente essa chave. Não é possível remover uma chave referenciada por agentes ou modelos personalizados.


A exportação inclui somente os identificadores portáveis e nomes das chaves. Ao importar em outro projeto ou perfil, os valores começam vazios, sem aproveitar outra chave pelo nome do provedor. É possível preencher uma chave por vez; as demais permanecem vazias. A listagem e edição dos agentes continuam disponíveis, mas uma etapa sem autenticação configurada não inicia uma chamada ao provedor. Reimportar a mesma origem mantém os valores locais. Uma mudança de nome ou endpoint do provedor cria uma configuração separada sem transferir os segredos anteriores.
