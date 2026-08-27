# E09 — Produto, API e SDK

## Objetivo

Tornar configuração, operação e consumo de Lilka Cloud acessíveis sem intervenção manual da equipe Lilka.

## Resultado esperado

Cliente escolhe tenant, assina, publica, cria endpoint, testa evento, acompanha run, configura callback e consulta uso pela UI ou API.

## Decisões

- UI sempre exibe tenant ativo e impacto da troca;
- wizard conduz pela ordem deployment → secrets → endpoint → teste;
- API pública possui tokens escopados e documentação gerada;
- SDK inicial é TypeScript e encapsula idempotência, polling e verificação de callback;
- mensagens de erro distinguem auth, entitlement, quota, validação, fila e execução.

## Cards

[CLOUD-080–087](../cards/E09-produto-api-sdk-cards.md)

## Critério de conclusão

Um usuário novo completa sozinho o fluxo Datadog → agência → callback e um segundo usuário do tenant acompanha a run conforme seu papel.
