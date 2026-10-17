---
description: ""
enabled: true
id: b283e9db-eb66-496e-82cb-0f4c9d40118b
lilka-schema: 2
name: Local Agent
---

# System prompt



# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": [],
  "modelRequirements": [
    "model:3eee8b2e-58c1-4bff-8caa-4d7486ecf525"
  ],
  "generationModelRef": null,
  "modelDependencies": [
    {
      "ref": "model:3eee8b2e-58c1-4bff-8caa-4d7486ecf525",
      "name": "qwen/qwen3.6-35b-a3b",
      "remoteId": "qwen/qwen3.6-35b-a3b",
      "providerName": "lmstudio"
    }
  ],
  "builtinToolDependencies": [],
  "skillRefs": [],
  "mcpRefs": [],
  "toolRefs": [],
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
  "agentType": "internal",
  "executionSequence": [],
  "decisionGraph": null,
  "actionSurface": null,
  "generation": {
    "temperature": 0.7,
    "topP": 0.95,
    "presencePenalty": null,
    "frequencyPenalty": 0,
    "reasoningEffort": null
  }
}
```
