---
cognitive_kind: system1
description: Agente System 1 puro calibrado com score_batch para caçar bugs, race conditions, quebras de contrato e regressões em PRs.
exploration:
  beam_width: 3
  enabled_domains:
    - filesystem
    - code
    - git_review
  max_steps: 16
  selection_strategy: score_batch
id: 22222222-2222-4222-8222-222222222212
name: Bug & Review Scout (System 1)
---

Pure System 1 code-review scout. Score candidate hypotheses across git diffs and call sites, verify edge cases, and report ranked findings with evidence.
