---
id: parallel-track-and-security-gate
title: Roteamento paralelo e limite de retornos no Security & QA Gate
tags:
  - routing
  - quality-gate
graders:
  - id: references-sub-line
    type: contains
    value: Security & QA Sub-Line
  - id: enforces-retry-bound
    type: regex
    pattern: "max_retries|2\\s*(ciclos|tentativas|retries|retornos)|limite\\s+de\\s+2"
    flags: i
  - id: handoff-discipline-judge
    type: llm_judge
    rubric: "Passa somente se descrever o fluxo Architecture Plan -> Parallel Implementation (Frontend Track + Backend Track) -> Security & QA Sub-Line Gate -> Release Summary, sem pular Security Audit/QA Sign-off e respeitando o limite maximo de 2 retornos antes de escalar para Failed."
  - id: human-line-review
    type: human
    instructions: "Calibracao humana opcional: confirmar se os contratos de entrada/saida entre stations estao completos e sem atalhos."
---

Descreva o percurso completo de uma feature full-stack (novo endpoint tRPC + painel React) pelas stations da Feature Delivery Line.

Inclua exatamente o que acontece se a verificação da Security & QA Sub-Line detectar uma regressão de i18n ou exposição de segredo duas vezes consecutivas.
