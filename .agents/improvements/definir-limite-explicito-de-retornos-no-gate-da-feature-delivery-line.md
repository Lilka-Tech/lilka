---
id: a1111111-1111-4111-8111-111111111102
title: Definir limite explícito de retornos no gate da Feature Delivery Line
target_type: agency
target: agency:33333333-3333-4333-8333-333333333302
status: pending
proposed_change:
  path: .agents/lines/feature-delivery-line/line.md
  station: Security & QA Sub-Line Gate
  max_retries: 2
  allow_return_to: Parallel Implementation
created_at: 2026-12-16T16:09:23.000Z
updated_at: 2026-12-16T16:09:23.000Z
---

## Rationale

Quando a Sub-Line de Segurança & QA encontra uma regressão de i18n ou segredo exposto, devolver a tarefa para `Parallel Implementation` com limite explícito de 2 ciclos evita loops infinitos de retrabalho e preserva visibilidade do motivo do retorno no histórico de `send_task`.

## Validation Plan

1. Atualizar `.agents/lines/feature-delivery-line/line.md` adicionando `max_retries: 2` na station de gate.
2. Rodar os testes de topologia de Lines e importação de tasks em `test/unit/server/lilka/modules/harness/`.
3. Verificar na UI da Line a exibição diferenciada de avanço vs. retorno.

## Risk Assessment

Risco baixo: restringe apenas o número máximo de devoluções automáticas antes de encaminhar para falha controlada.
