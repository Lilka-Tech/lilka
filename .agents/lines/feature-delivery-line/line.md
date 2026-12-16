---
entry: step:44444444-4444-4444-8444-444444444411
id: 33333333-3333-4333-8333-333333333302
name: Feature Delivery Line
stations:
  - description: Runs Frontend Engineer and Backend Engineer in parallel branches before converging.
    id: step:44444444-4444-4444-8444-444444444412
    name: Parallel Implementation
    next:
      - step:44444444-4444-4444-8444-444444444415
  - description: Delegates verification to the nested Security & QA Sub-Line.
    id: step:44444444-4444-4444-8444-444444444415
    kind: quality_gate
    max_retries: 2
    name: Security & QA Sub-Line Gate
    next:
      - step:44444444-4444-4444-8444-444444444416
    sub_line: agency:33333333-3333-4333-8333-333333333301
  - agent: agent:22222222-2222-4222-8222-222222222201
    description: Synthesizes changes, test evidence, and dotagents verification report.
    id: step:44444444-4444-4444-8444-444444444416
    name: Release Summary
    next:
      - step:44444444-4444-4444-8444-444444444417
      - step:44444444-4444-4444-8444-444444444418
  - description: "Line terminal station. The last work station completes the task with send_task targeting this station and the required label: cancelado, concluído, or falha."
    id: step:44444444-4444-4444-8444-444444444417
    kind: final
    max_retries: 1
    name: Completed
  - description: Line automatic failure station. The task is routed here when an agent does not use send_task to indicate the next station.
    id: step:44444444-4444-4444-8444-444444444418
    kind: fail
    max_retries: 1
    name: Failed
  - agent: agent:22222222-2222-4222-8222-222222222201
    description: Defines tRPC contracts, UI states, and test matrix.
    id: step:44444444-4444-4444-8444-444444444411
    name: Architecture Plan
    next:
      - step:44444444-4444-4444-8444-444444444412
      - step:44444444-4444-4444-8444-444444444418
  - agent: agent:22222222-2222-4222-8222-222222222203
    description: Adds listSessionProcesses and stopSessionProcess to TerminalRouter.
    id: step:44444444-4444-4444-8444-444444444414
    name: Backend Track
    parent: step:44444444-4444-4444-8444-444444444412
  - agent: agent:22222222-2222-4222-8222-222222222202
    description: Builds ReviewTerminalPanel list + process dropdown and cleans MessagesList.
    id: step:44444444-4444-4444-8444-444444444413
    name: Frontend Track
    parent: step:44444444-4444-4444-8444-444444444412
---

End-to-end delivery line with architecture planning, parallel Frontend + Backend implementation, and a nested Security & QA sub-line gate.
