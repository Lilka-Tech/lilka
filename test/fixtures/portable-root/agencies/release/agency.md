---
id: release
name: Release
entry: review
steps:
  - id: review
    name: Review
    agent: agent:reviewer
    next:
      - done
  - id: done
    name: Done
    kind: final
---

Coordinates release verification before publishing.
