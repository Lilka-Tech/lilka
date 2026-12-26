---
id: 71111111-1111-4111-8111-111111111112
name: auditar-free-pool
description: Audita os 22 provedores HTTP remotos gratuitos do Lilka Free, verificando filtros $0 e endpoints sem chave.
---

Audite o estado atual do pool **Lilka Free** em `free-provider-allowlist.config.ts`, `free-provider-catalog.config.ts` e `models.seed.ts`:
1. Confirme que provedores mistos (`opencode-zen`, `kilo-gateway`, `openrouter`, `zenmux`, `vaaya`, `routeway`, `anyrouter`, `orcarouter`) bloqueiam modelos pagos.
2. Verifique que provedores sem chave (`kilo-gateway`, `ovhcloud`) sincronizam e entram no pool sem API key.
3. Confirme que o pool é 100% HTTP remoto (apenas os 22 provedores curados, excluindo provedores locais, OAuth e ACPs).
