# Integração e revisão de performance na dev

Base: `2ce2eaea2ffff3b312ce0bcaad968d28a591a223`. Origem: alterações sem commit da worktree `test/performance`, baseada em `4a8c446e3`.

## Escopo incorporado

33 arquivos do harness original, ajuste do setup E2E para Fastify e override de brace-expansion para minimatch@9. Lockfile regenerado com Bun1.4.0 e instalação frozen validada. Nenhum arquivo de src alterado. Relatórios gerados ficam ignorados; baselines originais permanecem históricos.

## Achados corrigidos

- Processo sem exit status podia contar como sucesso; todos os filhos agora usam bounded e status ausente falha.
- Baseline ausente, casos faltantes ou ambiente incompatível podiam produzir falsa aprovação. Agora são inconclusivos e impedem aprovação com fail-on-regression.
- Carga HTTP com erros podia sair0; agora sai1, com timeout por request e fechamento em finally. Prova negativa:1029 respostas404, saída1.
- Avaliação LLM explicitamente habilitada não executava nada e saía0; agora sai2. Desabilitada continua skip0.
- Quantidade zero de amostras não era rejeitada. Agora há validação de iterações/duração; agregação evita expansão de arrays grandes em argumentos.
- Macros agora verificam HTTP e falha de seed, com fechamento em finally; schema benchmarks verificam a intenção válida/inválida das fixtures antes de medir.
- --scales vazio/inválido recebia TypeError indireto: erro explícito e testes de execução positivo/negativo. Removida serialização sem uso.

## Validação

Tudo pelo wrapper bounded:10/10 suítes do harness;6 testes de regressão (8 asserções);5 E2E de providers;typecheck;build (cliente,website,runner);bun install frozen. O teste inicial dos helpers reproduziu3 falhas, corrigidas. Schema preflight e scales positivo passaram; HTTP404/scales inválido saíram1 e LLM habilitado saiu2, como esperado.

Logs locais em output/playwright/board-completion/performance-*.log. Os tempos desta execução são funcionais, não comprovação de melhoria de performance; nenhuma otimização de produto foi aplicada.

## Revisão complementar OCR

Execução limitada a90s, saída124/statusfailed, resultado parcial com5 apontamentos;24/31 itens não concluídos. Não equivale a aprovação. Reconciliação: override supostamente ignorado rejeitado (lockfile resolve TypeORM/glob/minimatch/brace-expansion2.1.4, frozen e E2E passam);scales inválido corrigido;mediumJson morto removido;alerta hipotético de secret scanning rejeitado (fixtures sintéticas necessárias ao contrato de redação);fallback duplicado removido. JSON parcial mantido somente em output/playwright/board-completion/performance-ocr-partial.json.

## Limites

Macro inicializa uma fatia de três módulos;happy-dom não mede layout/paint;parse de snapshot inclui structuredClone;CoV por operação não mede incerteza entre execuções. Planos históricos não justificam remover redação/validação. LLM não implementado. As cinco pendências anteriores do board não são resolvidas por esta integração.
