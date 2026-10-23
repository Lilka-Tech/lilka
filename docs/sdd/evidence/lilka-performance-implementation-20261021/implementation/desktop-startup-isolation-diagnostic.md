# Diagnóstico do encerramento no harness desktop

Data: 21/10/2026. O PID 6926 era uma execução **do build local de teste** iniciada pelo harness. Nenhum comando abriu ou alterou `/Applications/Lilka.app`. Não há evidência de que esse crash tenha sido causado pelo consumo investigado originalmente.

## Falha observada e correções do isolamento

1. **SIGTRAP antes do backend (PID 6926).** Stderr: `FATAL:electron/shell/app/electron_main_delegate_mac.mm:65] Unable to find helper app`. Os helper bundles estavam presentes. O kernel registrou `file-read-metadata /Users/caleul` negado durante descoberta do bundle. A política foi ajustada para permitir somente metadados dos ancestrais declarados do repo/runtime. Leitura de dados pessoais e `.env` continuou negada. O runner ganhou regressão para reconhecer `signalCode`, falhar imediatamente e executar cleanup; antes aguardava o deadline quando `exitCode` era null.
2. **Seatbelt aninhado incompatível (PID 9851 e helpers).** Com a descoberta resolvida, o kernel registrou `forbidden-sandbox-reinit`; helpers não conseguiram inicializar o sandbox interno do Chromium. A solução local é um modo **explícito e somente de teste**, `--outer-seatbelt-only`, habilitado apenas depois das provas do sandbox externo da mesma execução. Não existe fallback automático. Ele passa `--no-sandbox` somente ao processo de teste; o sandbox externo herdado continua bloqueando rede pública, leitura do HOME pessoal (com exceções declaradas de repo/runtime), `.env`, lookup de `securityd` e escrita fora do root. O aplicativo/produto e suas configurações instaladas não receberam essa opção.
3. **Socket singleton no temporário global (PID 12416).** Stderr: `Failed to create socket directory`; kernel negou criar `T/scoped_dir...` fora do root. `MAC_CHROMIUM_TMPDIR` foi identificado no binário Electron e configurado no ambiente do harness. A tentativa seguinte efetivamente passou a usar `root/tmp/scoped_dir.../SingletonSocket`. Não foi necessário alterar `main.ts`, ignorar `requestSingleInstanceLock` ou abrir o temporário global. Um experimento de `app.setPath('temp')` chegou a ser escrito, mas foi integralmente revertido antes de rebuild; o source fingerprint original foi confirmado novamente.
4. **Bind AF_UNIX privado (PID 13749).** O kernel negou `network-bind` no socket singleton já dentro do root. A política passou a permitir bind/conexão Unix apenas sob o root privado. A prova usa um socket privado funcional e outro externo vivo que deve continuar inacessível.
5. **Proteção de providers locais durante bootstrap.** Foi identificado que o seed pode consultar LMStudio/Ollama sem chave. A política nega explicitamente portas locais padrão 1234, 1235, 3000, 3001, 5173 e 11434 em IPv4/IPv6. A prova exige EPERM/EACCES e um teste com sentinel TCP sintético vivo recebe zero conexões. Um novo literal de endpoint nos nove arquivos monitorados fora do inventário bloqueia o preflight; novos arquivos ou URLs compostas não são detectados automaticamente. Esse perfil inicial aceita somente DB novo; não é uma allowlist completa de todo serviço arbitrário em loopback.

Nenhum teste dessa sequência enviou prompts a providers reais. As execuções anteriores aos ajustes de singleton encerraram antes de iniciar o backend. As execuções seguintes usaram DB/root exclusivos e fixtures HTTP/ACP locais, com guardas verificados antes de abrir o app.

## Resultado funcional posterior

A execução `31819fab-ab1f-4d6a-a103-b9d429c9ca79` terminou em `quality-passed-performance-inconclusive`. O fluxo percorreu Electron empacotado, UI/preload, backend real, adapter/SDK HTTP real e processo ACP fixture. Dois turnos HTTP e dois ACP foram comparados na UI/API e em leitura independente do SQLite em arquivo; ambas conversas tinham exatamente dois usuários e dois assistentes concluídos com identidade de geração. O cleanup confirmou saída dos PIDs registrados e observados; o supervisor não garante captura de um double-fork que nasça e se desassocie entre amostras de 100 ms. O resultado final não tinha erros de protocolo ACP.

O primeiro roteiro ACP assumia que o mesmo processo atenderia os dois turnos, mas o app abriu um processo novo para o segundo. A fixture passou a selecionar o turno pelo conteúdo exato do envelope e a submeter a sequência a um oráculo global entre PIDs; duplicação/ordem indevida continua falhando. Isso é compatibilidade do roteiro, não prova de reutilização de processos corrigida.

Esta execução **não valida performance de produção**: `chromiumInnerSandbox=false`, `productionFlagsEquivalent=false`; o host tinha cargas concorrentes e não houve baseline estatística controlada. Footprint físico e permissões nativas não foram medidos por esse slice. Tools, times, captura nativa e autenticação cloud não eram cobertos. O gate de sandbox/renderização equivalente a produção requer runner/VM dedicado que permita o sandbox interno normal do Chromium.

## Preservação da referência original

A referência foi preservada em `dist-harness-baselines/20261021-909ab09d-source-reference`, sem criar ou trocar branch. Inclui fonte de 3.062 entradas, receipt original e clone APFS do `.app` de 863 entradas. O fingerprint da fonte arquivada e fonte antes/depois permaneceu `909ab09d2a79c1a912785ffdc7203432a28dc4eca9811ccb6fa6e6774685f13f`. A árvore completa original antes/depois coincidiu com a cópia, incluindo dados, tipos, links e bits executáveis.

- SHA-256 da referência: `ee0e593d70df4149ce1d56209000fc09325ddc0fc8463ce2f1ab72ae5605d7f5`.
- SHA-256 da árvore do bundle: `ca001c7040356faf9d933c4d70a79f741c380742da6f255266029f227b4d84e0`.

São atestados locais de integridade por hash, sem assinatura criptográfica de identidade. O modo de execução `immutableReference` ainda precisa ser implementado; a preservação não enfraquece o preflight do candidato nem transforma a referência funcional em baseline de performance equivalente a produção.

## Evidências locais

Logs de execução e diagnóstico permanecem em `/tmp/lilka-performance-implementation-20261021`: `quality-smoke-baseline.log`, `quality-smoke-diagnose.log`, `quality-smoke-after-metadata.log`, `quality-smoke-outer-seatbelt.log`, `quality-smoke-chromium-temp.log`, `quality-smoke-prompt-diagnostic.log`, `local-service-live-sentinel.log` e `baseline-preservation-result.json`. O resultado funcional e ledger estão em `/private/var/folders/j4/dx_nrn3d6sxclvnsw52kxkfh0000gn/T/lilka-quality-8cN1oN/artifacts`. Os relatórios descrevem capacidade e ausência de métricas explicitamente; zero de amostra não substitui medição ausente.

A política não equivale a um usuário de sistema separado nem impede acesso a todo possível segredo em JSONs do repo ou caminhos fora do HOME. A allowlist de ambiente e DB novo reduzem a superfície; não há claim de isolamento universal de credenciais.
