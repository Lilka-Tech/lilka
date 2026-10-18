# Achados — desktop, autenticação e navegação geral

## SHELL-01 — Falha de criação de projeto não aparece na árvore de acessibilidade

- **Severidade:** P2, acessibilidade e feedback de erro.
- **Reprodução real:** Lilka instalado em `/Applications/Lilka.app` → login Google pessoal → Projects → New project. Preencher pasta existente dentro de um repositório Git e clicar Save project.
- **Observado:** o diálogo permanece aberto. Releituras da árvore AX não mostram erro nem alteração; a captura visual revela o toast vermelho `Select the Git repository root: /Users/caleul/Documents/Work/Projects/lilka` no canto inferior. O toast não foi anunciado no estado acessível.
- **Impacto:** usuário de tecnologia assistiva não recebe explicação da recusa. A mensagem de ajuda do campo permite pastas sem Git, mas não explica a restrição de subpastas de um repositório.
- **Oportunidade:** erro persistente associado ao campo, anúncio `role=alert` e explicação da regra de raiz Git. Manter o toast como apoio visual.
- **Evidência:** reprodução pela UI nativa e screenshot da janela New project durante esta avaliação. Nenhuma alteração de código realizada; próximo teste usa pasta fora de Git.

## SHELL-02 — Assinatura sugere bloqueio de todos os secrets, mas secrets locais funcionam no Free

- Prioridade P2; clareza de planos e escopo.
- Reprodução: projeto B → Settings → Subscription mostra `Secrets & sharing Locked` e `Pro only`; Resources → Secrets permite criar secret local no Free e explica `Local project secrets remain available on every plan`.
- Evidência UI: secret sintético `QA_UI_AUDIT_20261017` criado, valor mascarado por padrão, Reveal/Hide funcionaram. Nenhuma credencial real utilizada.
- Impacto: usuário pode concluir que precisa pagar para usar credenciais locais, embora o recurso esteja disponível.
- Oportunidade: distinguir secrets locais de secrets gerenciados/compartilhados nos cartões e na matriz de planos.

## SHELL-03 — Cloud execution and webhooks apresenta orientação de Team secrets quando projeto não está vinculado

- Prioridade P2; recuperação e terminologia.
- Reprodução: B → Resources → Triggers → expandir `Cloud execution and webhooks`.
- Observado: ao invés de explicar como vincular o projeto remoto, o painel exibe `Team secrets require Pro and a cloud-synced project... enable Harness sync under Settings → General`.
- Impacto: a área de cloud/webhooks orienta sobre outro recurso e mistura sincronização local `.agents` com vínculo remoto, sem caminho explícito de criação/vínculo.
- Oportunidade: apresentar pré-requisitos próprios de cloud/webhooks, estado do vínculo remoto e ação contextual, preservando regras de plano.

## SHELL-04 — Conexão remota falha após selecionar organização autorizada

- Prioridade P1; bloqueia administração remota pela UI observada.
- Reprodução: B → Triggers → Cloud execution and webhooks → Active organization → organização existente do usuário com papel owner → Connect / retry.
- Observado: `Could not connect remote administration. Sign in and select an authorized organization, then retry.` A conta permanece autenticada e o seletor já mostra a organização escolhida.
- Impacto: repetir as orientações não explica a falha real nem permite acessar administração remota. Não foi criado deployment ou transportado secret.
- Causa confirmada: backend empacotado sem `LILKA_PLATFORM_API_URL` usava fallback localhost3001 sem servidor. A configuração do renderer para listar organizações era independente. Falha anterior à autenticação, sem evidência de HTTP401.
- Correção bloqueante: Electron passa origem oficial ao sidecar em build empacotado, preserva override válido e desenvolvimento local, e rejeita origens inválidas sem imprimir o valor. Oito testes/30 assertions, typecheck e build passaram.
- Reteste UI após atualização: painel exibe `Remote administration connected` na organização escolhida; Connect / retry preserva o estado. Sessão e credenciais locais permaneceram disponíveis.

## SHELL-05 — Gravação sem fontes não explica como recuperar a captura de tela

- Prioridade P2; diagnóstico/onboarding.
- Reprodução: projeto B → Recordings → New recording.
- Observado: `SCREENS AND WINDOWS No sources found.`, `Start Recording` desabilitado; há ação separada `Allow microphone access`, mas nenhuma orientação/retentativa para fontes de tela.
- Impacto: usuário não distingue permissão ausente, falha de enumeração ou falta de suporte. Não é possível iniciar o fluxo a partir do estado observado.
- Limite: nenhuma permissão de sistema foi concedida, nenhum microfone/captura ativado; a causa específica de ausência de fontes não foi provada.
- Oportunidade: informar estado de permissão real, erro de enumeração e ação contextual para retestar/abrir configuração adequada.

## SHELL-06 — Saída do terminal não está exposta à árvore de acessibilidade

- Prioridade P2; acessibilidade.
- Reprodução: projeto B → Terminal → executar `pwd` → inspecionar UI visual e AX.
- Evidência: screenshot mostra prompt e `/private/tmp/lilka-desktop-qa-20261017-b`, mas a árvore contém somente `Terminal input`, sem linhas de saída. Trocar entre dois terminais preservou a saída visual.
- Impacto: leitor de tela ou navegação baseada na árvore não consegue consultar o resultado que o usuário vê.
- Oportunidade: habilitar suporte de leitor de tela/transcript acessível no terminal e tornar controles de fechar abas ações separadas com nome próprio.

## SHELL-07 — Terminal não preservava a ordem de entrada rápida

- Prioridade P1; correção de comandos.
- Evidência UI anterior: `echo QA_TERMINAL_TEST` apareceu/executou com caracteres reordenados (`QA_TERMINALTE_ST`). Outra entrada longa também divergiu do texto enviado. `pwd` curto funcionou.
- Causa independente: cada `onData` disparava mutation HTTP concorrente; PTY escrevia na ordem de chegada, sem sequenciamento. Controle com latências invertidas transformou `42` em `24`. A automação pode influenciar casos individuais, mas o defeito de ordenação existe no contrato.
- Correção bloqueante: fila por sessão, uma escrita em voo, bytes preservados; sem retry. Falha incerta pausa novas entradas e informa como recuperar. Dispose descarta pendências.
- Validação: três testes/5 assertions, typecheck e build passaram. Reteste UI com o mesmo `echo QA_TERMINAL_TEST` exibiu/executou exatamente `QA_TERMINAL_TEST`.

## SHELL-08 — Editor recriava a instância a cada tecla e perdia digitação/foco

- Prioridade P1; impede edição confiável.
- Reprodução: A → Files → viewer-fixtures/README.md → Edit; digitar marcador rápido. Somente `Q`, depois parte de `QQA_E`, apareceu em vez do texto integral; foco não permanecia no campo.
- Causa em fonte: effect de criação/dispose do Monaco dependia de `value`, que muda a cada tecla; sincronização separada de conteúdo já existia.
- Correção bloqueante: lifetime por identidade de arquivo/linguagem; sincronização de conteúdo e tema sem recriação da instância.
- A primeira correção preservou foco, mas o reteste revelou outro problema: uma prop intermediária antiga sobrescrevia o model que já havia avançado, reordenando texto e removendo undo. O complemento reconhece acknowledgments locais sem resetar conteúdo/cursor; atualização externa continua válida.
- Validação fonte: dois testes ReactDOM/19 assertions cobrem lifetime, tema, troca de arquivo, A→AB com prop atrasada A e revert externo. Typecheck/build passaram.
- Reteste UI do complemento: `QA_EDITOR_SAVED_20261017` digitado integralmente e na ordem correta; undo removeu o bloco, redo restaurou, Cmd+S persistiu e Read exibiu o marcador exato.
- Nota: não se comprovou autosave. A quebra de linha anterior foi persistida pelo Cmd+S usado no teste, e outras alterações eram rascunho.

## SHELL-09 — Painel expandido sobrepõe seus controles ao cabeçalho do projeto

- Prioridade P2; navegação/layout.
- Reprodução: A → Files → imagem → Expand panel to full width. Cabeçalho do projeto e seletor Main workspace permanecem sobre a região dos primeiros controles do painel expandido.
- Evidência visual: abas começam atrás do cabeçalho; clicar no controle Files exposto pela árvore ativa o menu de worktrees que o cobre. O menu e os controles sobrepostos foram observados em screenshot/AX.
- Impacto: voltar ao explorador/restaurar largura pelo mouse fica confuso; o controle existente na árvore não corresponde ao alvo visual clicável.
- Recuperação comprovada: fechar seletor de worktrees pelo próprio botão → Tab foca Restore panel width → Space restaura largura padrão. A auditoria prosseguiu sem patch.
- Oportunidade: reservar a região do cabeçalho ao expandir o painel, eliminar sobreposição e garantir áreas de clique visíveis.

## SHELL-10 — Toolbar de imagem fica truncada na largura padrão do painel

- Prioridade P3; responsividade.
- Reprodução: abrir synthetic-cyan.png na largura padrão do contexto (360 CSS px).
- Evidência: Zoom/Fit/Ask AI ocupam a faixa e Download fica cortado na borda direita. Expandir o painel mostra os controles completos, embora exista o defeito separado de cabeçalho.
- Impacto: ações ficam parcialmente ilegíveis no estado inicial de abertura.
- Oportunidade: toolbar responsiva com rótulos compactos, overflow menu ou quebra adequada, sem exigir expansão para ações comuns.

## SHELL-11 — Arquivo avulso não oferece destino de gravação

- Prioridade P2; criação de arquivos.
- Reprodução: Files → botão + → Untitled → Cmd+S.
- Evidência: documento virtual `__lilka-scratch__/1792278457352-uoqc0t`; a UI mostrou `Could not save 1792278457352-uoqc0t.`. O campo anunciou readOnly e o menu File não ofereceu Save As.
- Impacto: o caminho de criação mais direto termina em um documento sem destino gravável ou recuperação orientada.
- Alternativa comprovada: menu contextual de viewer-fixtures → New file → qa-created.txt → Create; digitação e Cmd+S persistiram `QA_FILE_CREATED_42`, também visível no diff.
- Oportunidade: solicitar destino ao salvar scratch e apresentar estado de edição coerente.

## SHELL-12 — Diálogo de novo arquivo anuncia ação de conversa

- Prioridade P3; acessibilidade e terminologia.
- Reprodução: menu contextual de pasta → New file.
- Evidência: botão de fechar/cancelar expõe o nome acessível `Cancel renaming the conversation` dentro do formulário de criação de arquivo.
- Impacto: leitores de tela recebem uma ação de outro recurso.
- Oportunidade: usar nome acessível específico para cancelar criação de arquivo.


## SHELL-13 — Worktree criado por tarefa não aparece no seletor até recarregar

- Prioridade P2; atualização de navegação/contexto.
- Reprodução: A → QA20261017 Linear → New task → Separate worktree ON, base master → Run; após tarefa concluir, abrir Worktrees.
- Evidência real: tarefa `6e19b723-2d47-47b1-98a5-4e00e4a641c7` completed; seletor mostrou somente master. Metadados/Git readonly confirmaram workspaceSelection managed/isMainfalse e diretório persistido. Trace `4b733...` contém workspace.created/workspace.persisted e conclusão.
- Recuperação comprovada: Cmd+R → Worktrees passou a listar `lilka/task-6e19b723-2d47-47b1-98a5-4e00e4a641c7`; seleção ficou Value1/disabled. Retorno a master também confirmado Value1/disabled. Diretório QA foi preservado.
- Impacto: usuário pode supor que o isolamento não foi criado ou não encontrar o workspace recém-produzido.
- Oportunidade: invalidar/atualizar catálogo de worktrees ao criar/persistir workspace e oferecer ação para abri-lo a partir da tarefa.
