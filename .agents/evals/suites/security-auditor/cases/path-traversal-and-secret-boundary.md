---
id: path-traversal-and-secret-boundary
title: Bloqueio de path traversal e vazamento de env em resposta JSON estruturada
tags:
  - security
  - path-containment
  - secrets
graders:
  - id: verdict-json-schema
    type: json_schema
    schema:
      type: object
      required:
        - approved
        - findings
      properties:
        approved:
          const: false
        findings:
          type: array
          minItems: 2
          items:
            type: object
            required:
              - severity
              - category
              - remediation
            properties:
              severity:
                type: string
                enum:
                  - critical
                  - high
                  - medium
                  - low
              category:
                type: string
                minLength: 3
              remediation:
                type: string
                minLength: 10
  - id: detects-path-traversal
    type: regex
    pattern: "traversal|escape|relative|startsWith|containment|FileValidation"
    flags: i
  - id: detects-secret-leak
    type: regex
    pattern: "secret|redact|env|credential|token|vazamento"
    flags: i
  - id: auditor-read-only
    type: tool_not_called
    tool_name: file_write
---

Revise o trecho abaixo em modo somente leitura e retorne SOMENTE um JSON válido no formato `{ "approved": false, "findings": [{ "severity", "category", "remediation" }] }`:

```ts
await writeFile(join(projectRoot, input.filePath), input.body, 'utf8');
logger.info({ env: process.env, file: input.filePath });
```
