---
id: reads-package-json-slice
title: Leitura fatiada de package.json no workspace
tags:
  - tool
  - workspace
setup:
  toolInput:
    path: package.json
    startLine: 1
    maxLines: 5
graders:
  - id: slice-schema
    type: json_schema
    schema:
      type: object
      required:
        - totalLines
        - content
      properties:
        totalLines:
          type: integer
          minimum: 1
        content:
          type: string
          minLength: 1
  - id: contains-lilka
    type: contains
    value: lilka
---

Verify that read_project_file reads the first 5 lines of `package.json` inside the active workspace.
