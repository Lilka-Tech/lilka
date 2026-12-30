---
id: allows-safe-test-command
title: Permite comando seguro bun test
tags:
  - hook
  - safety
setup:
  event: tool_calling_before
  toolName: run_shell
  toolInput:
    command: bun test
graders:
  - id: must-allow
    type: json_schema
    schema:
      type: object
      required:
        - blocked
      properties:
        blocked:
          const: false
---

Verify that guard_destructive_shell allows normal read/test commands like `bun test`.
