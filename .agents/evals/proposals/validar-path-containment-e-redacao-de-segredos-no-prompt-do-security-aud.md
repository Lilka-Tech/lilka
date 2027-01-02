---
id: a1111111-1111-4111-8111-111111111104
title: Validar path containment e redação de segredos no prompt do Security Auditor
target_type: agent_prompt
target: agent:22222222-2222-4222-8222-222222222204
status: pending
proposed_change:
  path: .agents/agents/security-auditor/agent.md
  systemPromptDelta: >
    You are the Security Auditor. Validate every boundary before approving a release.

    Always verify path containment with `FileValidationService` or `isPathInside`, require secret redaction across logs
    and transcripts (never dumping `process.env`), and stay strictly read-only during audits.
created_at: 2026-12-30T11:16:50.000Z
updated_at: 2026-12-30T12:10:02.000Z
---

## Rationale

Auditorias de código e graders de sandbox dependem de fronteiras rígidas de caminho e não-exposição de variáveis de ambiente em logs. Explicitar essas regras no prompt do Security Auditor melhora a consistência de revisão em modo somente leitura.

## Validation Plan

1. Executar comparação A/B contra a suite `.agents/evals/suites/security-auditor/`.
2. Confirmar saída JSON válida conforme `verdict-json-schema`, detecção de path traversal e vazamento de segredos com `pass^2 = 1`.
3. Verificar que o auditor não invoca `file_write`.

## Risk Assessment

Risco baixo: reforço aditivo de critérios de auditoria, sem alteração de código ou permissões de runtime.
