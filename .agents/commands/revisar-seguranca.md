---
id: 71111111-1111-4111-8111-111111111113
name: revisar-seguranca
description: Audita boundaries de segredos, contenção de caminhos, execução de processos e logs no diff atual.
---

Realize uma revisão de segurança no diff atual (`$ARGUMENTS`) verificando:
1. Nenhum segredo/API key em logs, erros, respostas HTTP ou fixtures.
2. Validação de URLs/Account IDs contra SSRF ou path traversal.
3. Execução de subprocessos ACP com argumentos explícitos (sem shell injection).
