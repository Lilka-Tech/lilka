---
description: ""
enabled: true
id: c9c89026-73a0-44eb-9bb4-f46ce814455e
lilka-schema: 2
name: Cursor
---

# System prompt



# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": [
    "acp-provider:213ae2d1-c302-4720-bb35-1c9249eff3e0"
  ],
  "modelRequirements": [],
  "generationModelRef": null,
  "acpDependencies": [
    {
      "ref": "acp-provider:213ae2d1-c302-4720-bb35-1c9249eff3e0",
      "name": "Cursor",
      "registryId": "cursor"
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
  "agentType": "acp",
  "executionSequence": [
    {
      "type": "acp",
      "id": "213ae2d1-c302-4720-bb35-1c9249eff3e0",
      "ref": "acp-provider:213ae2d1-c302-4720-bb35-1c9249eff3e0"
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
