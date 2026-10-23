# R02 — direção da próxima análise após V10

## Estado verificado e limite desta nota

O typecheck V10 passou com exit 0. A campanha CI executou os 109 arquivos registrados: 600 testes passaram, nenhum arquivo falhou e a attestation dos inputs permaneceu `unchanged`. Ambos correspondem ao fingerprint `9f36eb7b5fdd56828d9e74d4b1324e78c606e7112485763329aaf5fadb7148a7`.

Fontes: `typecheck-v10-result.json`, `desktop-ci-results-v10.json` e respectivos logs nesta pasta. Esses resultados verificam os contratos executados. Não demonstram aprovação integral de SC01–SC38, equivalência de produção ou conclusão total do plano.

Na emissão desta nota, a matriz packaged V10 está em execução sob responsabilidade do root. Crash literal, upgrade do bundle original para o candidato no mesmo SQLite e soak ainda precisam do resultado efetivo dessa campanha. Estado `running`, preparação do cenário, fixture verde ou sucesso de uma versão anterior não contam como PASS V10. Esta nota não altera os resultados nem antecipa o fechamento desses gates.

## Sinal de idle já observado

Há um par diagnóstico original versus candidato V6, anterior à V10: aproximadamente 30 segundos de janela visível com `rb-aurora`, após os mesmos dois turnos HTTP e dois ACP. A média de CPU observada caiu de **59,69% para 1,52% de um núcleo lógico**. O original apresentou um canvas decorativo; o candidato estático apresentou zero. O artefato é `idle-original-vs-candidate-v6-diagnostic.json`.

Esse par sustenta investigar o trabalho decorativo como mecanismo relevante para CPU em idle. Não mede ventoinhas, temperatura, energia ou GPU. Não é uma distribuição estatística, não comprova o comportamento V10 e não deve ser convertido em p95 ou garantia de redução de consumo. Os dois lados usaram `outerSeatbeltOnly`, sem equivalência aos flags de produção. A janela oculta ficou indisponível por capacidade CDP. A amostragem pode perder processos encerrados e picos intermediários; somas de RSS e footprint não representam RAM física exclusiva.

## Verificações locais que ainda dependem do packaged real

| Caminho | Oráculo necessário antes de registrar PASS |
|---|---|
| Crash literal e reconnect | SIGKILL dos PIDs pertencentes ao harness, saída confirmada, mesmo SQLite privado, recuperação do prefixo confirmado sem redispatch, identidade única e reconciliação terminal; separar dados provisórios nunca commitados. |
| Evicção e replay | Exceder a janela RAM durante execução ativa, observar gap explícito, paginação SQL com commits atrasados, handoff de controles atuais, nenhum ABC duplicado/perdido e terminal após drain durável. |
| Upgrade original → V10 | Primeiro boot do bundle original preservado em dados novos, seeds pelas APIs originais, quatro turnos duráveis; parar processos e abrir o candidato verificado no mesmo banco, sem override de synchronize. Conferir mensagens/runs/skills, índices e quota. Não substituir esse caso por uma projeção SQL de poucas entidades. |
| Soak e repetições | Ciclos completos com checkpoint por identidade, filas/reservas retornando ao estado esperado, contadores realmente observados, zero processos owned após cleanup e nenhuma perda funcional. Uma inclinação isolada de RSS não prova vazamento nem ausência de vazamento. |

Falhas desses casos devem gerar reprodução e correção local. Não são gates externos apenas porque a execução packaged exige mais tempo. Os resultados reais da matriz devem apontar os hashes e logs correspondentes; uma correção posterior exige novo build e invalida a atribuição do resultado ao fingerprint anterior.

## Gates externos e capacidades ausentes

- **Chromium e GPU em configuração de produção:** validar em runner compatível com o sandbox interno normal. O modo funcional macOS mantém a política externa, mas desabilita explicitamente o sandbox aninhado; seus tempos e renderização não fecham esse gate.
- **Energia, térmica e ventoinhas:** medir com ferramentas e hardware adequados, sob condições de energia e temperatura registradas. CPU de processo é apenas um indicador indireto.
- **Windows e Linux:** executar os cenários nativos nas plataformas correspondentes. Windows Job Objects continuam como lacuna concreta de implementação/ownership, além da falta de execução naquele hardware; não devem ser classificados apenas como teste externo já pronto.
- **Permissões e superfícies nativas:** captura, acessibilidade, janelas ocultas/minimizadas, agentes/frame/renderização e downloads reais exigem capacidade do runner e fixtures autorizadas. Um adaptador simulado não comprova a concessão/perda de permissão ou o comportamento do sistema operacional.
- **Contexto real de download:** testar ciclo e cleanup na superfície desktop real com arquivos fixture, sem recorrer a contas, credenciais ou conteúdo pessoal. A indisponibilidade dessa superfície deve permanecer explícita.

O ledger POSIX verifica identidades observadas e descendentes próprios. Ele não estabelece contenção de um fork hostil que se destaque antes da observação, nem substitui container/conta isolada/Job Object. Esses limites não devem ser convertidos em garantia universal de cleanup.

## Medição e critério R02

1. Reutilizar a referência original preservada por modo explícito `immutableReference`, com pin externo revisado, inventário de fonte/bundle e receipt original. O candidato usa o receipt estrito do checkout congelado. Não gerar um receipt novo para fazer bytes antigos parecerem build corrente.
2. Fixar workload, volume, cadência das fixtures, cenário visível/oculto, flags, hardware e perfil de dados. Registrar quais caches são quentes ou frios; novo processo não significa cache de disco frio. Comparar baseline e candidato em pares, alternando a ordem.
3. Executar sem builds, typechecks e campanhas concorrentes; registrar atividade do host, modo de energia e limitações de observação. Se o ruído impedir atribuição, marcar a medição inconclusiva e repetir. Não remover amostras depois de ver o resultado sem regra prévia registrada.
4. Para startup, usar pelo menos **10 repetições pareadas** para mediana. Reportar p95 somente com **30 ou mais execuções** e intervalo de incerteza. Um par de idle não satisfaz esses requisitos.
5. Para streaming, coletar milhares de eventos e pelo menos **10 runs** comparáveis; agrupar por run, preservando a dependência entre eventos. Não tratar tokens do mesmo run como amostras independentes. Percentis de cauda, especialmente p99, exigem no mínimo **1.000 eventos**, além da quantidade adequada de runs.
6. Preservar os domínios de relógio. Usar diferenças de CPU acumulada para CPU, clocks monotônicos compatíveis para latência e referências de trace para correlação. Não subtrair timestamps de relógios independentes sem sincronização definida.
7. Exigir mecanismo e qualidade junto ao tempo: menos consultas/bytes/trabalho decorativo, caps observados, prefixo e estado final corretos, sem deslocar custo para clique, replay ou disco. Separar picos, patamar pós-ciclo e retenção intencional de um crescimento persistente reproduzível.

A quota diagnóstica de **256 MiB / 1 milhão de linhas lógicas**, com reservas terminais, mede conteúdo lógico contabilizado. Ela não limita diretamente arquivo SQLite, WAL, índices, backups ou snapshots do filesystem. Mensagens e checkpoints funcionais seguem contratos próprios. A R02 deve apresentar esses contadores junto à medição de disco físico e às respectivas limitações, sem somá-los como se fossem a mesma grandeza.

A próxima priorização deve confrontar o inventário original com os artefatos V10 concluídos: cada gargalo residual precisa de workload reproduzível, custo atribuível e impacto funcional. Manter separados defeito implementacional, validação local pendente, limite conhecido e gate externo. Não encerrar SCs inteiros por associação a um teste unitário verde.
