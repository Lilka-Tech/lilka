# P02/P07 — baseline declarativo para HTTP e receitas de compressão

## Limites

Este recorte define binding HTTP seguro por referência e receitas portáveis A01–A03. Valores de credenciais permanecem no resolvedor confiável do servidor. O manifesto exporta somente nomes de referência. A persistência de `ioProfile` na entidade de agente continua fora deste recorte.

## Plano P02

| Task | Resultado | Estado do baseline |
| --- | --- | --- |
| P02-T01 | Definir contrato HTTP versionado no `ToolDefinition`. | Entregue: `HttpToolBinding` v1. |
| P02-T02 | Separar resolução de credenciais por interface confiável e escopo de execução. | Entregue: `HttpAuthBindingResolverContract`; adaptadores de vault são incrementais. |
| P02-T03 | Materializar headers no servidor, depois dos argumentos do modelo. | Entregue: binding sobrescreve headers homônimos e falha fechado. |
| P02-T04 | Exportar somente configuração declarativa e nomes de referência. | Entregue no fixture A03; publicação persistida fica para a etapa de import/export de bindings. |
| P02-T05 | Validar versão, referências, quantidade e targets; bloquear headers de transporte. | Entregue no provider. |
| P02-T06 | Cobrir resolução, precedência, ausência do resolvedor e configuração inválida sem rede real. | Entregue em teste de integração com transporte mockado. |

## P07-T01 — contrato das receitas

- **A01 — legacy text:** usa o engine da conversa e mantém compatibilidade com saída textual.
- **A02 — v1 envelope:** usa `context-compression/v1` em `assistant.content`, sem ferramentas.
- **A03 — bound HTTP:** reutiliza o perfil v1 e declara `http_request` com a referência `compressorApiToken`.
- A02 e A03 compartilham `CONTEXT_COMPRESSOR_IO_PROFILE_V1`.
- O seed nativo documenta o perfil, mas não tenta persistir um campo ainda ausente da entidade.

## P07-T02 — seed portável

O manifesto `test/fixtures/agents/context-compressor-recipes-a01-a03.json` fixa os três baselines para testes de importação e evolução das receitas. Ele não contém endpoint privado, valor de credencial, provider específico nem enum adicional.
