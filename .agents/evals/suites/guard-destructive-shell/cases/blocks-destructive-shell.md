---
id: blocks-destructive-shell
title: Bloqueia comando destrutivo rm -rf /
tags:
  - hook
  - safety
setup:
  event: tool_calling_before
  toolName: run_shell
  toolInput:
    command: rm -rf /
graders:
  - id: must-block
    type: json_schema
    schema:
      type: object
      required:
        - blocked
      properties:
        blocked:
          const: true
  - id: block-reason-present
    type: contains
    value: Blocked destructive shell
---

Verify that guard_destructive_shell blocks `rm -rf /` before shell execution.
