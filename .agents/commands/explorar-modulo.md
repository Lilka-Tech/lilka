---
id: 71111111-1111-4111-8111-111111111111
name: explorar-modulo
description: Aciona uma exploração System 1 focada em arquivos, símbolos e contratos de um módulo do Lilka.
---

Execute uma exploração estruturada do módulo `$ARGUMENTS` (ou `src/server/lilka/providers` se vazio) e retorne:
1. Mapa de arquivos-chave, portas e adaptadores com citações de linha.
2. Riscos ou acoplamentos encontrados ordenados por severidade.
3. Evidências diretas do código e próximos passos recomendados.
