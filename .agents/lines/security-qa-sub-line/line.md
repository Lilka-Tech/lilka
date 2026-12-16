---
entry: step:44444444-4444-4444-8444-444444444401
id: 33333333-3333-4333-8333-333333333301
name: Security & QA Sub-Line
stations:
  - agent: agent:22222222-2222-4222-8222-222222222205
    description: Runs i18n parity, typecheck, and layout smoke checks.
    id: step:44444444-4444-4444-8444-444444444402
    kind: quality_gate
    max_retries: 2
    name: QA Sign-off
    next:
      - step:44444444-4444-4444-8444-444444444403
      - step:44444444-4444-4444-8444-444444444404
  - description: Line automatic failure station. The task is routed here when an agent does not use send_task to indicate the next station.
    id: step:44444444-4444-4444-8444-444444444404
    kind: fail
    max_retries: 1
    name: Failed
  - agent: agent:22222222-2222-4222-8222-222222222204
    description: Audits process kill scoping, credential handling, and SQLite write safety.
    id: step:44444444-4444-4444-8444-444444444401
    name: Security Audit
    next:
      - step:44444444-4444-4444-8444-444444444402
      - step:44444444-4444-4444-8444-444444444404
  - description: "Line terminal station. The last work station completes the task with send_task targeting this station and the required label: cancelado, concluído, or falha."
    id: step:44444444-4444-4444-8444-444444444403
    kind: final
    max_retries: 1
    name: Completed
---

Nested verification sub-line running Security Audit followed by QA Sign-off.
