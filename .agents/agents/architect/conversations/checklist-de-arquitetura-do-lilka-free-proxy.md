---
id: 11111111-1111-4111-8111-111111111105
title: Checklist de arquitetura do Lilka Free Proxy
created_at: 2026-11-30T22:00:07.000Z
updated_at: 2026-12-15T15:41:01.763Z
---

# Checklist de arquitetura do Lilka Free Proxy

## User

Como funciona o roteamento automático entre provedores gratuitos no Lilka Free?

## Assistant

<thinking>
Mapeando o fluxo entre `LilkaFreeWizard`, `freeSetupRouter` e `isLilkaFreeModel`.
</thinking>

O `freeSetupRouter` agrega provedores OAuth, chaves gratuitas e ACPs saudáveis sob um único modelo virtual **`Lilka Free`** com fallback transparente.
