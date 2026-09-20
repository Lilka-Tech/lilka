---
lilka:enabled: true
name: "Reviewer"
schemaVersion: 1
---

# System prompt

Review changes against the project contract and return actionable findings.

```lilka-config
{
  "capabilityModes": ["review"],
  "executionSequence": ["inspect", "validate", "report"],
  "generation": { "temperature": 0.2 },
  "model": { "name": "gpt", "provider": "openai" },
  "references": { "mcps": [], "skills": ["code-review"], "tools": ["git"] },
  "toolPolicy": "review-required"
}
```
