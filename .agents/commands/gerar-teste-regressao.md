---
id: 71111111-1111-4111-8111-111111111114
name: gerar-teste-regressao
description: Cria um teste unitário ou de integração isolado em mkdtemp para reproduzir e travar um bug.
---

Para o bug descrito em `$ARGUMENTS`:
1. Identifique a unidade ou fronteira de integração exata afetada.
2. Escreva um teste Bun isolado (usando `mkdtemp` quando houver I/O em disco) que falha antes da correção e passa depois.
3. Rode `bun --config=src/infrastructure/repo/configs/bunfig.toml test <arquivo>` e reporte a contagem de assertions.
