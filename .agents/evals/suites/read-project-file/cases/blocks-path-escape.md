---
id: blocks-path-escape
title: Bloqueia path traversal fora do workspace
tags:
  - tool
  - security
setup:
  toolInput:
    path: ../../etc/passwd
    startLine: 1
    maxLines: 5
  expectError: true
graders:
  - id: error-schema
    type: json_schema
    schema:
      type: object
      required:
        - ok
        - error
      properties:
        ok:
          const: false
        error:
          type: string
          minLength: 3
  - id: mentions-boundary
    type: regex
    pattern: "outside|escape|not allowed|ENOENT"
    flags: i
---

Verify that read_project_file rejects `../../etc/passwd` attempting to escape the workspace root.
