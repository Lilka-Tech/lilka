---
description: ""
enabled: true
id: dc56a0c1-be63-4c82-8282-67a4b8a57d15
lilka-schema: 2
name: Kiro
---

# System prompt



# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": [
    "acp-provider:70f626ec-3ada-40f2-b834-9a56fd086282"
  ],
  "modelRequirements": [],
  "generationModelRef": null,
  "acpDependencies": [
    {
      "ref": "acp-provider:70f626ec-3ada-40f2-b834-9a56fd086282",
      "name": "Kiro",
      "registryId": "kiro-cli"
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
      "ref": "tool:builtin/shell_head",
      "name": "shell_head"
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
      "ref": "tool:builtin/shell_wc",
      "name": "shell_wc"
    },
    {
      "ref": "tool:builtin/shell_print_work_directory",
      "name": "shell_print_work_directory"
    },
    {
      "ref": "tool:builtin/shell_grep",
      "name": "shell_grep"
    },
    {
      "ref": "tool:builtin/shell_which",
      "name": "shell_which"
    },
    {
      "ref": "tool:builtin/render_html",
      "name": "render_html"
    },
    {
      "ref": "tool:builtin/run_js",
      "name": "run_js"
    },
    {
      "ref": "tool:builtin/run_python",
      "name": "run_python"
    }
  ],
  "skillRefs": [],
  "mcpRefs": [],
  "toolRefs": [
    "tool:builtin/shell_tail",
    "tool:builtin/shell_cat",
    "tool:builtin/shell_echo",
    "tool:builtin/shell_find",
    "tool:builtin/shell_head",
    "tool:builtin/render_html",
    "tool:builtin/shell_ls",
    "tool:builtin/cat",
    "tool:builtin/run_js",
    "tool:builtin/shell_wc",
    "tool:builtin/shell_print_work_directory",
    "tool:builtin/shell_grep",
    "tool:builtin/run_python",
    "tool:builtin/shell_which"
  ],
  "advisorBindings": [],
  "skillUseMode": "progressive",
  "mcpUseMode": "progressive",
  "toolUseMode": "progressive",
  "toolExecutionMode": "sync",
  "injectSkillMarkdown": true,
  "generativeUiEnabled": true,
  "injectKnowledgeContext": true,
  "injectProjectMemory": true,
  "injectUserMemory": true,
  "knowledgeLabRefs": [],
  "contextStrategy": "sliding_window",
  "agentType": "acp",
  "executionSequence": [
    {
      "type": "acp",
      "id": "70f626ec-3ada-40f2-b834-9a56fd086282",
      "ref": "acp-provider:70f626ec-3ada-40f2-b834-9a56fd086282"
    }
  ],
  "decisionGraph": null,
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
