# CLD-02 — API e worker locais com fixture isolada

Executado em 2026-10-17, no código do workspace atual. PostgreSQL 17 local `:55439` e Redis 7 `:56389`, fornecidos pela rodada de QA. Nenhuma conexão de produção nem credencial pessoal usada. API real `src/server/api/main.ts` em `127.0.0.1:59401`; worker real `src/server/runner/main.ts` em `127.0.0.1:59402`.

## Resultado verificado

- Provisionamento dedicado de tenant, usuário, projeto, plano QA e membership pelos scripts existentes; artefato publicado e aprovado pelo validador de produção. Allowlist explícita do tenant e digest; multi-tenant não habilitado.
- Secret sintético cifrado no vault de diretório temporário, binding de deployment, JWT QA sintético e chaves de assinatura exclusivas da fixture.
- POST autenticado de execução pela API → outbox/BullMQ → claim do worker → carregamento de bundle/vault → runtime de agência → checkpoint/journal → resultado, artefato e projeção da task → GET HTTP e reread PostgreSQL.
- Run `aa0006b7-7a9e-45ad-b9d8-887fd61b6462`: succeeded; task completed; uma tentativa succeeded; 10 eventos; seis checkpoints; uma sessão completed; um artefato; compute_ms medido 73; reserva de quota liberada.
- Bytes reais do artefato conferidos no disco: 406 bytes, SHA-256 `413abdc65c2150c827051edf3308cd775355685c6aa2a35da0ad11d76824f326`, duas entradas de trace, marcador esperado presente. Valores das quatro credenciais sintéticas ausentes dos bytes.
- Negativos HTTP reais: sem autenticação 401; tenant estrangeiro 404; projeto estrangeiro 404; nenhuma nova run criada.

Evidências sanitizadas: [worker](cloud-local-worker-evidence.json), [isolamento de acesso](cloud-local-access-evidence.json).

## Limite da prova

O transporte do modelo foi substituído exclusivamente por preload do processo QA do worker. A URL do contrato é HTTPS em um endereço reservado de documentação (`203.0.113.44`); o stub confere Authorization sintético, modelo e mensagens, retorna resposta determinística e recusa qualquer tráfego externo. O código de produção, allowlists de tenant/digest, validador de artefato, policy de egress, vault, quotas e guards da API permaneceram intactos. Não houve chamada a provedor pago nem prova de TLS/provedor externo nesta fixture.

Negativos adicionais executados e restaurados: membership viewer e plano Free retornaram 403 sem criar run; secret ausente retornou 400 antes do dispatch; versão de secret rotacionada para valor sintético inválido produziu falha real no worker (`928730b5-18b8-4fdb-a4ed-7f9a9dce69eb`, uma tentativa failed, quota liberada). Com apenas o worker da fixture parado, a run `f5e59f6b-fc1c-4c88-8ca1-5d1f67d7f002` permaneceu queued por cinco leituras HTTP e foi cancelada pela API sem tentativa e com quota liberada. O worker foi reiniciado; membership, plano, secret e vaultRef foram restaurados.

Evidências: [papel/plano](cloud-local-negative-role-plan-evidence.json), [secrets](cloud-local-negative-secret-evidence.json), [worker indisponível](cloud-local-negative-worker-evidence.json), [persistência da falha](cloud-local-e2e-evidence-rotated-secret.json).

A raiz também validou desktop empacotado→sidecar RPC→API→worker→resultado UI na run `9f5ebb5e-7507-4cb7-8e74-7c724430a971`, registrada no smoke targeted-packaged-cloud. Cancelamento de worker durante execução longa e transporte secreto iniciado pelo desktop permanecem provas separadas; não inferir esses aceites do cancelamento queued.

## Reprodução e cleanup

Scripts usados: `test/scripts/cloud-fixture-provision.ts`, `cloud-harness-live-fixture.ts prepare/seed`, `cloud-worker-e2e-validation.ts`, `cloud-artifact-disk-validation.cjs`. O script de validação aceita `CLOUD_FIXTURE_API_ORIGIN` HTTPS ou loopback HTTP explícito; origin padrão permanece inalterado. Configurações, sessão JWT e preload privados ficam apenas em `/tmp/lilka-qa-cloud-local-20261017`; não foram copiados para o repositório.

Processos permanecem ativos para a continuação do teste de desktop da raiz. Ao terminar, encerrar somente a API/worker da fixture, remover o diretório temporário e desmontar os containers QA segundo o ownership da raiz. Nenhum perfil/credential local pessoal foi modificado.
