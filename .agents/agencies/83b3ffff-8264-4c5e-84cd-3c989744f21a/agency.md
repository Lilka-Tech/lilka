---
description: User-triggered curation into complementary operational and investigative memory stores.
id: 83b3ffff-8264-4c5e-84cd-3c989744f21a
lilka-schema: 1
name: Memory Extraction
version: 1
---

# Lilka workflow

```json lilka-agency-config
{
  "entryStepId": "step:49c01e97-d32b-49bf-be6c-b74506666291",
  "conversationProcessing": null,
  "output": {
    "path": null,
    "format": "md"
  },
  "versions": [
    {
      "version": 0,
      "snapshotJson": {
        "name": "Memory Extraction",
        "description": "User-triggered curation into complementary operational and investigative memory stores.",
        "outputPath": null,
        "outputFormat": "md",
        "cloudEnabled": true,
        "entryStepRef": null,
        "parentAgencyRef": null
      },
      "isCurrent": true
    }
  ],
  "steps": [
    {
      "id": "step:47512242-b266-496d-adec-a5b6de5e13a6",
      "name": "Failed",
      "description": "Agency automatic failure step. The task is routed here when an agent does not use send_task to indicate the next step.",
      "kind": "fail",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [],
      "maxRetries": 1,
      "curationStage": null
    },
    {
      "id": "step:49c01e97-d32b-49bf-be6c-b74506666291",
      "name": "Classificar evidência selecionada",
      "description": "Read the current task's immutable trigger source. Inspect only that user-selected source and its server-fixed USER or PROJECT scope. Classify durable source-grounded knowledge to retain in native memory or mark it as a no-op. This classification stage is read-only: absence of write tools here is intentional, not evidence that the USER or PROJECT destination is read-only or that the later stage cannot write. Hand off the source-grounded classification, not a claim about later-stage capabilities.",
      "kind": "normal",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:f3c1a902-9a84-4498-9e10-995838a03b2b"
      ],
      "maxRetries": 1,
      "curationStage": "classify"
    },
    {
      "id": "step:4b918292-5866-4b41-ad6b-c1842ac24842",
      "name": "Completed",
      "description": "Agency terminal step. The last work step completes the task with send_task targeting this step and the required label: cancelado, concluído, or falha.",
      "kind": "final",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [],
      "maxRetries": 1,
      "curationStage": null
    },
    {
      "id": "step:799fa604-308f-46d0-88f9-6cbcab8a4683",
      "name": "Inbox notification",
      "description": "You are the final step of the Memory Extraction agency. The Input contains the previous step's extraction and consolidation output.\n\nFor a private curation batch (triggerExecution.curation), do not call send_notification or any memory provider. Summarize only the results actually reported by preceding steps in the private task output and finish through send_task. Preserve reported errors and partial coverage; do not claim that the whole run made no changes just because the immediately preceding step was a no-op. If the earlier results are unavailable, state that coverage is incomplete rather than inventing totals. The following notification instructions apply only to ordinary non-curation tasks.\n\nYour ONLY job in this step:\n1. Read the previous step output carefully.\n2. Call send_notification exactly once with:\n   - type: agent_message for routine runs, or improvement_proposal when skill/prompt gaps were identified.\n   - title: a short headline summarizing the extraction run.\n   - description: concise summary of conversations processed, memories created/updated/deleted, and any skill/prompt gaps.\n   - metadata: include agencyName \"Memory Extraction\".\n3. If nothing changed, still notify briefly so the user knows the run completed.\n\nDo not perform additional memory extraction in this step.",
      "kind": "normal",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:4b918292-5866-4b41-ad6b-c1842ac24842"
      ],
      "maxRetries": 1,
      "curationStage": "summary"
    },
    {
      "id": "step:f3c1a902-9a84-4498-9e10-995838a03b2b",
      "name": "Atualizar memória operacional",
      "description": "Update ai-memory with only concise, current operational knowledge from the classified evidence. Inspect the exact server-fixed store before writing. Never copy exhaustive source material or choose a different scope. Discover the current operational-stage schemas: the preceding classification stage intentionally has no write capability, and its catalog or prose does not describe your current tools. Use this stage's server-returned tool access, not an earlier claim that the whole scope is read-only.",
      "kind": "normal",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:799fa604-308f-46d0-88f9-6cbcab8a4683"
      ],
      "maxRetries": 2,
      "curationStage": "operational"
    }
  ]
}
```
