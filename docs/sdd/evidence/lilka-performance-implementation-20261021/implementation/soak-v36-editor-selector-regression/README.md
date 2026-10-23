# Regressão do seletor do editor no soak V36

O soak10 de V36 completou um ciclo e falhou no ciclo2 esperando Monaco visível. Evidência negativa original: `/private/tmp/lilka-quality-kkW9CD/artifacts/soak-manifest.json` e screenshot. Nenhum aceite de soak é inferido dessa execução.

Causa de contrato identificada: `getByRole(button, name:/fixture-editor-retention.ts/).first()` também encontra `Close fixture-editor-retention.ts` no tab persistido, antes do botão de abrir na árvore. Screenshot mostrou explorer sem editor. A hipótese de click em Close é sustentada por source e reprodução DOM independente; não houve interceptação do handler no app.

Correção harness: botão público `aside[aria-label] button[title="fixture-editor-retention.ts"]:visible`, exatamente um match, sem `.first()`. Registra aria/title/text dos candidatos antes do click. Teste HappyDOM usa os atributos reais de Close/Reload e árvore, demonstra o falso match antigo e seleção nova; duplicados continuam visíveis e rejeitados pelo driver.

`selector-7pass` preserva output/registro real dos7 testes após essa mudança. O reteste expanded seguinte VB4HP0 abriu o arquivo certo, mas falhou em wheel: após atingir interior na ação3, o helper reinjetava wheel durante smooth scrolling e nunca via duas amostras estáveis. Essa falha é distinta do seletor e permanece negativa.

Correção complementar: ao atingir interior após diminuição real versus primeiro índice, observar sem novo wheel até duas amostras iguais. Novos eventos só quando fora do interior, máximo16 ações e20s total. Abort/deadline permanecem estritos. Fixture determinística de scroll lento, que seria reiniciado por cada ação, completa com uma ação; instabilidade até deadline e16 ações sem movimento continuam falhando.

`selector-and-smooth-wheel-8pass` é o focused mais recente:8PASS0, processo privado H01 Jgm6Gq. Não é attestation global nem prova packaged. Monaco real, wheel nativo, posição intermediária, igualdade antes/depois hide, dirty, undo exato e disco intacto permanecem obrigatórios. Produto V36 não foi alterado por essas correções de harness.

Status: aguardando peer final e reteste real do root; independent10/30/60min devem executar novamente, sem promover ciclo parcial a PASS.

## Nova precondição de explorer após tab persistido

O soak seguinte WNanrw falhou no ciclo2 antes de abrir arquivo: Monaco já estava aberto e árvore oculta. O seletor exato deixou de clicar em Close, mas faltava navegar ao explorer. WorkSpaceFilesPanel usa hideExplorerTab; o controle real é Files do painel. Primeiro click ativa Files, segundo click quando ativo chama navigateToFilesRoot, sem fechar tabs.

O helper agora exige segmento/trigger públicos únicos, faz click, aguarda data-active=true e clica novamente. Só usa essa navegação na abertura inicial da etapa; hide/show posterior continua retendo o viewport. Teste renderiza ReviewPanelViewToggle real com estados files/conversations/browser e tab restaurado, usando apenas Icon decorativo substituído;9PASS0 L9NVJg. Arquivos produto intactos. Reteste rápido real3ciclos e depois soaks independentes continuam pendentes neste registro.

## Buffer completo como oráculo de undo

Soak10 mEM4bu falhou no ciclo6 após5 ciclos aprovados: janela visível após undo563..599 sem HARNESSUNSAVED, mas comparação com janela inicial falhou. O snapshot inicial ainda não era persistido e podia ser transitório após MetaEnd; essa evidência não demonstra corrupção do buffer.

O oráculo agora compara o buffer completo com o fixture exato, incluindo newline, via ações nativas. Primeiro preenche/copia um sentinel novo no composer privado, cola e verifica o próprio sentinel para provar frescor; limpa, SelectAll+Copy no editor, Paste no composer e compara todos os caracteres; limpa em finally sem Send. Falhas de ambas cópias não podem passar por clipboard antigo igual ao original. Registra apenas chars/SHA256/mismatchoffset e a antiga janela/geometria para diagnóstico. Sem clipboard API, Monaco model API ou mutação React privada. Scroll hide/restore continua uma asserção independente exata.

Focused final10PASS0 yqnhrL inclui sentinel-copy-failed, stale-original, newline ausente e alteração no meio do arquivo. Não é aceite packaged nem substitui os soaks; root fará lane rápida repetida antes de CI/10/30/60min. Produto inalterado.
