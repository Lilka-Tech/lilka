---
id: 11111111-1111-4111-8111-111111111306
title: "Comandos: /auditar-free-pool e /explorar-modulo com Lilka Free"
created_at: 2026-12-17T15:15:00.000Z
updated_at: 2026-12-17T15:15:00.000Z
---

# Comandos: /auditar-free-pool e /explorar-modulo com Lilka Free

## User

/auditar-free-pool

## Assistant

Auditoria do comando **`/auditar-free-pool`** concluída com sucesso:

| Camada | Status | Detalhes |
|---|---|---|
| Sem chave (`kilo-gateway`, `ovhcloud`) | **OK** | Modelos `$0` no Kilo Gateway + modelos open-weight na OVHcloud AI descobertos sem API key |
| OpenCode Zen (`opencode-zen`) | **OK** | Modelos `$0` filtrados via `zero-cost-zen`, chave isolada de `opencode-go` |
| Provedores com API key (20) | **OK** | Todos os 20 provedores HTTP cadastrados em `FREE_TIER_API_PROVIDERS` e no assistente **Configurar Lilka Free** |
| Isolamento HTTP | **OK** | Apenas os 22 provedores remotos HTTP participam do `Lilka Free` (ACPs, OAuth e provedores locais excluídos) |

Dica: digite `/` no campo de mensagem para testar também `/explorar-modulo`, `/revisar-seguranca`, `/gerar-teste-regressao`, `/review-pr`, `/audit-i18n` e `/verify-dotagents`.
