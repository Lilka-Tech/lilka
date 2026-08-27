# E06 — Secrets e conectores cloud

## Objetivo

Permitir BYOK e integrações externas sem armazenar credenciais em pacotes, payloads, logs ou bancos em texto claro.

## Resultado esperado

Clientes cadastram secrets por tenant, fazem bindings explícitos em deployments e workers recebem valores apenas durante a run com escopo mínimo.

## Decisões

- pacote declara nomes lógicos; tenant fornece bindings;
- vault gerenciado guarda valores; banco guarda referências e metadados;
- leitura de valor não é exposta pela API/UI após criação;
- OAuth e API keys possuem lifecycle, owner e ambiente explícitos;
- egress é bloqueado ou limitado conforme capacidades declaradas.

## Cards

[CLOUD-050–055](../cards/E06-secrets-conectores-cards.md)

## Critério de conclusão

Uma agência usa uma chave BYOK e um conector Datadog/GitHub sem que o valor apareça em banco, log, trace, callback ou artifact.
