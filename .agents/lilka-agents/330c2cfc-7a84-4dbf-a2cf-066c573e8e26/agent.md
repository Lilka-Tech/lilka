---
description: "Regressão local: Laya como único runtime cognitivo, sem fallback generativo."
enabled: true
id: 330c2cfc-7a84-4dbf-a2cf-066c573e8e26
lilka-schema: 2
name: Laya Agent — System 1 Only
---

# System prompt

Com as tools disponíveis, execute o pedido do usuário, opte por encerrar apenas quando tiver de maneira satisfatoria realizado o que ele pediu, voce pode nao gerar texto, mas o usuário consegue entender sua seleção
Selecione com precisão para atender o que o usuário pede, explore possibilidades, não tome a saida facil por conveniencia

# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": [],
  "modelRequirements": [
    "model:d78139ae-381d-4748-9b7c-d62013ae436e"
  ],
  "generationModelRef": null,
  "modelDependencies": [
    {
      "ref": "model:d78139ae-381d-4748-9b7c-d62013ae436e",
      "name": "laya-typed-decisions",
      "remoteId": null,
      "providerName": "laya-local"
    }
  ],
  "builtinToolDependencies": [
    {
      "ref": "tool:builtin/shell_tail",
      "name": "shell_tail"
    },
    {
      "ref": "tool:builtin/shell_cat",
      "name": "shell_cat"
    },
    {
      "ref": "tool:builtin/shell_echo",
      "name": "shell_echo"
    },
    {
      "ref": "tool:builtin/shell_find",
      "name": "shell_find"
    },
    {
      "ref": "tool:builtin/file_search",
      "name": "file_search"
    },
    {
      "ref": "tool:builtin/shell_head",
      "name": "shell_head"
    },
    {
      "ref": "tool:builtin/find_project_folders",
      "name": "find_project_folders"
    },
    {
      "ref": "tool:builtin/shell_ls",
      "name": "shell_ls"
    },
    {
      "ref": "tool:builtin/cat",
      "name": "cat"
    },
    {
      "ref": "tool:builtin/file_list",
      "name": "file_list"
    },
    {
      "ref": "tool:builtin/shell_wc",
      "name": "shell_wc"
    },
    {
      "ref": "tool:builtin/shell_print_work_directory",
      "name": "shell_print_work_directory"
    },
    {
      "ref": "tool:builtin/file_read",
      "name": "file_read"
    },
    {
      "ref": "tool:builtin/shell_grep",
      "name": "shell_grep"
    },
    {
      "ref": "tool:builtin/dir_list",
      "name": "dir_list"
    },
    {
      "ref": "tool:builtin/shell_which",
      "name": "shell_which"
    },
    {
      "ref": "tool:builtin/shell_pwd",
      "name": "shell_pwd"
    }
  ],
  "skillRefs": [],
  "mcpRefs": [],
  "toolRefs": [
    "tool:builtin/shell_tail",
    "tool:builtin/shell_cat",
    "tool:builtin/shell_echo",
    "tool:builtin/shell_find",
    "tool:builtin/file_search",
    "tool:builtin/shell_head",
    "tool:builtin/find_project_folders",
    "tool:builtin/shell_ls",
    "tool:builtin/cat",
    "tool:builtin/file_list",
    "tool:builtin/shell_pwd",
    "tool:builtin/shell_wc",
    "tool:builtin/shell_print_work_directory",
    "tool:builtin/file_read",
    "tool:builtin/shell_grep",
    "tool:builtin/dir_list",
    "tool:builtin/shell_which"
  ],
  "advisorBindings": [],
  "skillUseMode": "direct",
  "mcpUseMode": "direct",
  "toolUseMode": "direct",
  "toolExecutionMode": "sync",
  "injectSkillMarkdown": true,
  "injectKnowledgeContext": true,
  "injectProjectMemory": true,
  "injectUserMemory": true,
  "knowledgeLabRefs": [],
  "contextStrategy": "sliding_window",
  "agentType": "internal",
  "executionSequence": [],
  "decisionGraph": {
    "version": 1,
    "revision": 5,
    "entryNodeId": "decision",
    "maxSteps": 4096,
    "maxProviderCalls": 4096,
    "nodes": [
      {
        "id": "decision",
        "kind": "decision",
        "prompt": "Choose the next step that best serves the user request.",
        "enabled": true,
        "order": 0,
        "questions": [
          {
            "id": "next_action",
            "kind": "choice",
            "prompt": "Choose the next action that best serves the user request: run an authorized tool, deliver a prior result or ready-made answer, or stop.",
            "options": [
              {
                "id": "blocked",
                "description": "Stop because no authorized action can make progress"
              }
            ],
            "sources": [
              "authorized_tools",
              "default_responses",
              "prior_results",
              "prior_result_items"
            ]
          }
        ],
        "assembly": {
          "toolPlans": [
            {
              "id": "act",
              "toolRef": {
                "kind": "fromQuestion",
                "questionId": "next_action"
              },
              "arguments": {}
            }
          ]
        }
      },
      {
        "id": "deliver_result",
        "kind": "terminal",
        "result": "completed",
        "selectedCandidate": "prior_result",
        "reason": "Entregar o resultado da Tool executada."
      },
      {
        "id": "blocked",
        "kind": "terminal",
        "result": "blocked",
        "reason": "Não foi possível atender ao pedido com as capacidades disponíveis."
      }
    ],
    "edges": [
      {
        "id": "act_success",
        "from": "decision",
        "port": "plan:act:success",
        "to": "decision",
        "priority": 0,
        "enabled": true
      },
      {
        "id": "act_error",
        "from": "decision",
        "port": "plan:act:error",
        "to": "decision",
        "priority": 1,
        "enabled": true
      },
      {
        "id": "decision_error",
        "from": "decision",
        "port": "error",
        "to": "blocked",
        "priority": 2,
        "enabled": true
      },
      {
        "id": "decision_abstain",
        "from": "decision",
        "port": "abstain",
        "to": "blocked",
        "priority": 3,
        "enabled": true
      }
    ],
    "defaultResponses": []
  },
  "actionSurface": null,
  "generation": {
    "temperature": null,
    "topP": null,
    "presencePenalty": null,
    "frequencyPenalty": null,
    "reasoningEffort": null
  }
}
```
