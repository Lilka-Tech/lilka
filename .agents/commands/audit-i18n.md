---
id: 71111111-1111-4111-8111-111111111102
name: audit-i18n
description: Compara catálogos en.ts, pt.ts e es.ts para garantir 100% de paridade de chaves.
---

Compare `src/client/lilka/i18n/en.ts`, `src/client/lilka/i18n/pt.ts` e `src/client/lilka/i18n/es.ts`:
- Liste qualquer chave ausente ou sobrando em algum idioma.
- Identifique ocorrências residuais de termos obsoletos (`agency` / `agencies` / `step` onde deveria ser `Line` / `Station`).
- Proponha o patch mínimo para restaurar paridade total.
