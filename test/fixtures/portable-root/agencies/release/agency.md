---
name: "Release"
schemaVersion: 1
---

# Release workflow

```lilka-config
{
  "entryStep": "inspect",
  "outputContract": "release-report",
  "steps": [
    { "agent": "reviewer", "id": "inspect", "next": ["test", "security"] },
    { "id": "test", "next": ["publish"], "retries": 2 },
    { "id": "security", "next": ["publish"], "retries": 1 },
    { "id": "publish", "next": [] }
  ]
}
```
