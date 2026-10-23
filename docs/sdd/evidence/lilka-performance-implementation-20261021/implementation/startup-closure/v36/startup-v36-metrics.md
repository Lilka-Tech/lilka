# Startup e matriz V36: métricas reais

Fonte `3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96`. Duas matrizes combinadas:17 campanhas distintas aprovadas; negativos anteriores preservados.

| Perfil | Skills/files | Conteúdo bytes | Warm materialization ms | SQL conteúdo | FS read/write | Skip | Deferred SQL conteúdo | Deferred bytes conhecidos / rows desconhecidos |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| startup-small | 10/100 | 64000 | 15.023 | 0 | 0/0 | 30 | 100 | 365898/4116 |
| startup-representative | 1028/8056 | 45119058 | 530.370 | 0 | 0/0 | 1048 | 100 | 365898/4116 |
| startup-large | 2056/16112 | 90238116 | 1030.132 | 0 | 0/0 | 2076 | 100 | 365898/4116 |

Cada perfil executou corrupção de pacote, missing-file, interrupted-publication e relocated-project-subtree, além de três variantes de índices. IDs dos boots, hashes, caminhos dos reports e contadores completos estão no JSON.

SC21 wMfmI4 confirmou seis reinícios SIGKILL e zero reexecuções em cada fronteira. Cleanup agregado58/0 no report real.

Zero leituras/escritas de conteúdo aplica-se somente à fase warm skill-materialization. bootstrap-deferred e pre-listen têm consultas de conteúdo não zero. Timings de fases aninhadas não são somáveis; bytes de aliases desconhecidos não estão completos. Não há atribuição causal de CPU nem aceite estatístico de produção.
