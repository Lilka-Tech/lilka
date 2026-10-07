---
description: Describe this workflow's purpose.
id: 127e310e-0570-4fa6-9deb-39cd3597cbf4
lilka-schema: 1
name: TESTES
version: 1
---

# Lilka workflow

```json lilka-agency-config
{
  "entryStepId": "step:49a892a7-7eb8-4598-82ba-b1ddc9764b1e",
  "conversationProcessing": null,
  "output": {
    "path": null,
    "format": "md"
  },
  "versions": [
    {
      "version": 0,
      "snapshotJson": {
        "name": "TESTES",
        "description": "Describe this workflow's purpose.",
        "outputPath": null,
        "outputFormat": "md",
        "cloudEnabled": true,
        "entryStepRef": "step:49a892a7-7eb8-4598-82ba-b1ddc9764b1e",
        "parentAgencyRef": null
      },
      "isCurrent": true
    }
  ],
  "steps": [
    {
      "id": "step:49a892a7-7eb8-4598-82ba-b1ddc9764b1e",
      "name": "New step",
      "description": "Describe the goal of this step.",
      "kind": "normal",
      "agentRef": "agent:c9c89026-73a0-44eb-9bb4-f46ce814455e",
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [],
      "maxRetries": 3,
      "curationStage": null
    },
    {
      "id": "step:54308a3a-da54-4ca2-8820-0aef497fd5fc",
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
      "id": "step:b4671ee3-072a-46f6-b536-96a44dc73b4d",
      "name": "Failed",
      "description": "Agency automatic failure step. The task is routed here when an agent does not use send_task to indicate the next step.",
      "kind": "fail",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [],
      "maxRetries": 1,
      "curationStage": null
    }
  ]
}
```
