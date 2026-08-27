# E08 — Marketplace pago

## Objetivo

Permitir venda de pacotes publicados, entrega automática ao comprador e retenção de comissão pelo Lilka.

## Resultado esperado

Uma venda real produz order, payment, ledger, entitlement e obrigação de payout consistentes; refund/dispute é reversível e auditável.

## Decisões

- uma compra contém um listing/version e um vendedor no MVP;
- preços usam minor units e moeda ISO;
- vendedor passa por onboarding antes de publicar pago;
- Stripe Connect é candidato principal, sujeito a validação regional/fiscal;
- licença de pacote não concede assinatura cloud;
- entitlement aponta para origem financeira e pode ser revogado sem apagar histórico.

## Cards

[CLOUD-070–079](../cards/E08-marketplace-pago-cards.md)

## Critério de conclusão

Em modo de teste, compra, comissão, payout, refund e dispute reconciliam com o ledger e alteram acesso exatamente uma vez.
