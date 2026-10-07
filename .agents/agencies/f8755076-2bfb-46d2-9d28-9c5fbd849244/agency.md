---
description: "Agência de teste: etapas sequenciais, subagência, dois agentes paralelos e relatório consolidado. Validação de leitura do workspace e hooks, sem editar arquivos do produto."
id: f8755076-2bfb-46d2-9d28-9c5fbd849244
lilka-schema: 1
name: QA Lilka · Fluxo completo
version: 1
---

# Lilka workflow

```json lilka-agency-config
{
  "entryStepId": "step:872d979e-9aec-4326-b419-6d30027a7986",
  "conversationProcessing": null,
  "output": {
    "path": null,
    "format": "md"
  },
  "versions": [
    {
      "version": 0,
      "snapshotJson": {
        "name": "QA Lilka · Fluxo completo",
        "description": "Agência de teste: etapas sequenciais, subagência, dois agentes paralelos e relatório consolidado. Validação de leitura do workspace e hooks, sem editar arquivos do produto.",
        "outputPath": null,
        "outputFormat": "md",
        "cloudEnabled": true,
        "conversationProcessing": null,
        "entryStepRef": "step:872d979e-9aec-4326-b419-6d30027a7986",
        "parentAgencyRef": null
      },
      "isCurrent": true
    }
  ],
  "steps": [
    {
      "id": "step:32fd8e05-9b2c-471d-951e-390db3698b00",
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
      "id": "step:495512f7-e5dd-45c7-9fbd-44f1cc7beedb",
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
      "id": "step:6347551c-0e3b-43b3-a45f-3728951980ce",
      "name": "Conferir workspace",
      "description": "Execute pwd. Compare com o diretório recebido da subagência. Informe PASS ou FAIL e evidência. Não altere arquivos.",
      "kind": "normal",
      "agentRef": "agent:dc56a0c1-be63-4c82-8282-67a4b8a57d15",
      "subAgencyRef": null,
      "parentId": "step:6998091a-2a7d-4ba0-80c6-970ef723ba29",
      "allowedNextStepIds": [],
      "maxRetries": 3,
      "curationStage": null
    },
    {
      "id": "step:6998091a-2a7d-4ba0-80c6-970ef723ba29",
      "name": "03 · Verificações em paralelo",
      "description": "Execute as duas verificações independentes simultaneamente, sem escrever arquivos. Reúna as saídas rotuladas e continue para 04 · Consolidar resultado.",
      "kind": "normal",
      "agentRef": null,
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:fddb2aa5-4bfa-4382-af9a-9e3820ea2f58"
      ],
      "maxRetries": 1,
      "curationStage": null
    },
    {
      "id": "step:872d979e-9aec-4326-b419-6d30027a7986",
      "name": "01 · Preparar teste",
      "description": "Prepare checklist de leitura: pwd, package.json, comparação paralela. Não altere arquivos. Chame send_task para 02 · Inspeção por subagência com o checklist. Transição send_task obrigatória.",
      "kind": "normal",
      "agentRef": "agent:dc56a0c1-be63-4c82-8282-67a4b8a57d15",
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:f9b80380-a644-4133-bc62-197f5b81984c"
      ],
      "maxRetries": 1,
      "curationStage": null
    },
    {
      "id": "step:8aaf73b9-5cbd-4d39-abd9-88226ae34261",
      "name": "Conferir scripts",
      "description": "Leia package.json. Confira se os scripts de teste e typecheck existem; reporte nomes e PASS ou FAIL. Não altere arquivos.",
      "kind": "normal",
      "agentRef": "agent:dc56a0c1-be63-4c82-8282-67a4b8a57d15",
      "subAgencyRef": null,
      "parentId": "step:6998091a-2a7d-4ba0-80c6-970ef723ba29",
      "allowedNextStepIds": [],
      "maxRetries": 3,
      "curationStage": null
    },
    {
      "id": "step:f9b80380-a644-4133-bc62-197f5b81984c",
      "name": "02 · Inspeção por subagência",
      "description": "Execute a subagência de inspeção do workspace; devolva as evidências para a etapa paralela seguinte.",
      "kind": "normal",
      "agentRef": null,
      "subAgencyRef": "agency:b5e369f8-08a2-4185-8d43-81253e881f2d",
      "parentId": null,
      "allowedNextStepIds": [
        "step:6998091a-2a7d-4ba0-80c6-970ef723ba29"
      ],
      "maxRetries": 3,
      "curationStage": null
    },
    {
      "id": "step:fddb2aa5-4bfa-4382-af9a-9e3820ea2f58",
      "name": "04 · Consolidar resultado",
      "description": "Consolide a inspeção e as duas saídas paralelas em uma tabela com etapa, PASS/FAIL e evidência. Informe divergências sem inventar execuções. Não altere arquivos. Finalize com send_task para Completed, rótulo concluído, enviando o relatório. Se evidências indicarem falha real use rótulo falha no terminal disponível.",
      "kind": "normal",
      "agentRef": "agent:dc56a0c1-be63-4c82-8282-67a4b8a57d15",
      "subAgencyRef": null,
      "parentId": null,
      "allowedNextStepIds": [
        "step:495512f7-e5dd-45c7-9fbd-44f1cc7beedb"
      ],
      "maxRetries": 1,
      "curationStage": null
    }
  ]
}
```
