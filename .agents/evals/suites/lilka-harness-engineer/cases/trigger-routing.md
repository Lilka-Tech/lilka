---
id: trigger-routing
title: Roteamento de disparo da skill lilka-harness-engineer
tags:
  - trigger-eval
trigger_tests:
  should_trigger:
    - "Help configuring Lilka agents and Line stations with hooks and skills"
    - "Diagnosing runtime context for choosing tools and memory in Lilka workspaces"
    - "Configure agents, skills, and hooks for a new Line station"
  should_not_trigger:
    - "Fix the CSS border radius on the billing table header"
    - "Write a SQL query to aggregate monthly revenue by region"
    - "Explain the difference between TCP and UDP packets"
graders:
  - id: skill-routing
    type: skill_triggered
    skill_slug: lilka-harness-engineer
    expected: true
---

Evaluate whether lilka-harness-engineer triggers only on Lilka workspace, agent, Line station, hook, skill, and runtime-context requests.
