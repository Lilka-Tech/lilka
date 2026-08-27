# Lilka Cloud SDD

Este diretório é a fonte de verdade para o discovery e a implementação de Lilka Cloud, webhooks multi-tenant e marketplace pago.

## Documentos

- [PRD](./cloud-monetization-prd.md)
- [Mapa de épicos](./epics/README.md)
- [Índice de cards](./cards/README.md)

## Ordem recomendada

```text
E01 Tenancy e identidade
 ├── E02 Billing e quotas
 ├── E03 Publicação cloud
 └── E06 Secrets e conectores
          |
E04 Webhook ingress ── E05 Execution plane
          |                    |
          └──── E07 Operação e observabilidade

E01 + E02 + E03 ── E08 Marketplace pago

E01..E08 ── E09 Produto, API e SDK ── E10 Segurança, compliance e lançamento
```

## Convenções

- IDs `E##` representam épicos; IDs `CLOUD-###` representam cards.
- Cada card deve entregar um incremento validável, não apenas criar estrutura.
- Todo dado operacional precisa de `tenantId`; `userId` identifica o ator, não o cliente.
- Queries e mutações multi-tenant devem receber o tenant do contexto autenticado, nunca confiar em tenant enviado livremente no payload.
- Eventos externos, billing e filas precisam de idempotência e replay seguro.
- Versões publicadas e executadas são imutáveis e identificadas por digest.
- Assinatura cloud, licença de pacote e papel de vendedor são entitlements separados.
- Nenhum card de UI é concluído sem o contrato de backend e um fluxo real correspondente.

## Definition of Done global

Um card só está concluído quando:

- migrations são reversíveis e compatíveis com dados existentes;
- autorização e isolamento entre tenants têm testes negativos;
- operações externas são idempotentes;
- logs e traces não expõem secrets ou payloads sensíveis;
- métricas e audit events relevantes foram adicionados;
- testes unitários e de integração passam pelo runner bounded do projeto;
- o fluxo real afetado foi exercitado em ambiente de desenvolvimento;
- documentação e contratos públicos foram atualizados.
