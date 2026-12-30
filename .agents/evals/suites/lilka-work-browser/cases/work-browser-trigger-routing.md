---
id: work-browser-trigger-routing
title: Roteamento de disparo da skill lilka-work-browser
tags:
  - trigger-eval
trigger_tests:
  should_trigger:
    - "Troubleshoot tabs and run visual checks in the desktop Work Browser"
    - "Use page tools in Lilka Work Browser to inspect the active tab"
    - "Operating tabs and visual checks in the desktop browser"
  should_not_trigger:
    - "Refactor a NestJS repository adapter to use prepared SQL statements"
    - "Generate a regex to validate ISO-8601 dates"
    - "Update Portuguese translations for button labels in the i18n catalog"
graders:
  - id: work-browser-routing
    type: skill_triggered
    skill_slug: lilka-work-browser
    expected: true
---

Evaluate whether lilka-work-browser triggers only on desktop Work Browser tab, page tool, and visual check requests.
