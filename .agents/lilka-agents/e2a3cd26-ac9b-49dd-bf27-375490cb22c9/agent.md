---
description: ""
enabled: true
id: e2a3cd26-ac9b-49dd-bf27-375490cb22c9
lilka-schema: 2
name: Free Agent
---

# System prompt



# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": [
    "acp-provider:47325b11-bc9d-425b-b82b-25148cf888c5",
    "acp-provider:11a83326-ecdc-4064-93f5-257e2ca86083",
    "model:d0deb16d-855c-4a11-966e-d091abbd3b95",
    "model:e0baf098-184b-48e9-afc5-e1aa9e982dfa",
    "model:cc97b54a-8902-49b0-a733-0a09c397271e"
  ],
  "modelRequirements": [
    "model:d0deb16d-855c-4a11-966e-d091abbd3b95"
  ],
  "generationModelRef": null,
  "modelDependencies": [
    {
      "ref": "model:cc97b54a-8902-49b0-a733-0a09c397271e",
      "name": "openrouter/free",
      "remoteId": "openrouter/free",
      "providerName": "openrouter"
    },
    {
      "ref": "model:d0deb16d-855c-4a11-966e-d091abbd3b95",
      "name": "auto",
      "remoteId": "openrouter/auto",
      "providerName": "github-copilot-account"
    },
    {
      "ref": "model:e0baf098-184b-48e9-afc5-e1aa9e982dfa",
      "name": "deepseek-v4-flash-free",
      "remoteId": null,
      "providerName": "opencode"
    }
  ],
  "acpDependencies": [
    {
      "ref": "acp-provider:47325b11-bc9d-425b-b82b-25148cf888c5",
      "name": "Kilo",
      "registryId": "kilo"
    },
    {
      "ref": "acp-provider:11a83326-ecdc-4064-93f5-257e2ca86083",
      "name": "OpenCode",
      "registryId": "opencode"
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
      "id": "47325b11-bc9d-425b-b82b-25148cf888c5",
      "ref": "acp-provider:47325b11-bc9d-425b-b82b-25148cf888c5"
    },
    {
      "type": "acp",
      "id": "11a83326-ecdc-4064-93f5-257e2ca86083",
      "ref": "acp-provider:11a83326-ecdc-4064-93f5-257e2ca86083"
    },
    {
      "type": "model",
      "id": "d0deb16d-855c-4a11-966e-d091abbd3b95",
      "ref": "model:d0deb16d-855c-4a11-966e-d091abbd3b95"
    },
    {
      "type": "model",
      "id": "e0baf098-184b-48e9-afc5-e1aa9e982dfa",
      "ref": "model:e0baf098-184b-48e9-afc5-e1aa9e982dfa"
    },
    {
      "type": "model",
      "id": "cc97b54a-8902-49b0-a733-0a09c397271e",
      "ref": "model:cc97b54a-8902-49b0-a733-0a09c397271e"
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
