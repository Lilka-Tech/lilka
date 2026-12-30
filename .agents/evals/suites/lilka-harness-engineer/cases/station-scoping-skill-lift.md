---
id: station-scoping-skill-lift
title: Escopo de station por stationConfig.harness sem 1-station Line
tags:
  - skill-lift
  - lines
compare_skill_lift: true
graders:
  - id: mentions-station-config
    type: regex
    pattern: "stationConfig\\.harness|stationConfig"
    flags: i
  - id: rejects-single-station-line
    type: regex
    pattern: "1-station|uma\\s+station|single[- ]station|n[aã]o\\s+cri(e|ar)\\s+uma\\s+line"
    flags: i
  - id: harness-scoping-rubric
    type: llm_judge
    rubric: "Passa somente se orientar a restringir tools/memoria por station usando stationConfig.harness (onde []/false restringe e omitir herda sem mutar o agente compartilhado) e proibir a criacao de uma Line com apenas 1 station."
---

Preciso restringir as tools e a memória de projeto apenas na station de Quality Reviewer sem alterar o agente compartilhado com outras stations.

Também quero saber se vale criar uma Line com apenas 1 station para rodar essa única verificação isolada.
