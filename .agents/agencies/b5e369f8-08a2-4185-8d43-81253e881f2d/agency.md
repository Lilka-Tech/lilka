---
description: "Subagência QA: lê pwd e package.json, preserva arquivos e devolve evidências pela transição de conclusão."
id: b5e369f8-08a2-4185-8d43-81253e881f2d
lilka-schema: 1
name: QA Lilka · Inspeção do projeto
version: 1
---

# Lilka workflow

```json lilka-agency-config
{
  "entryStepId": "step:c908a410-cd78-422f-8695-39a8f5794de9",
  "conversationProcessing": null,
  "output": {
    "path": null,
    "format": "md"
  },
  "versions": [
    {
      "version": 0,
      "snapshotJson": {
        "name": "QA Lilka · Inspeção do projeto",
        "description": "Subagência QA: lê pwd e package.json, preserva arquivos e devolve evidências pela transição de conclusão.",
        "outputPath": null,
        "outputFormat": "md",
        "cloudEnabled": true,
        "conversationProcessing": null,
        "entryStepRef": "step:c908a410-cd78-422f-8695-39a8f5794de9",
        "parentAgencyRef": null
      },
      "isCurrent": true
    }
  ],
  "steps": [
    {
      "id": "step:2c007a0f-6335-42e2-b8af-18e2985da8a2",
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
      "id": "step:a613a216-8483-4c78-a395-0d2253fc1580",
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
      "id": "step:c908a410-cd78-422f-8695-39a8f5794de9",
      "name": "Inspecionar workspace",
      "description": "Teste de leitura do Lilka. Execute pwd e leia package.json. Informe o diretório, nome do pacote e scripts de validação encontrados, sem alterar arquivos. Ao terminar use send_task com destino à etapa Completed e rótulo concluído; envie as evidências como mensagem de transição. Não finalize sem send_task.",
      "kind": "normal",
      "agentRef": "agent:dc56a0c1-be63-4c82-8282-67a4b8a57d15",
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:a613a216-8483-4c78-a395-0d2253fc1580"
      ],
      "maxRetries": 1,
      "curationStage": null
    }
  ]
}
```
