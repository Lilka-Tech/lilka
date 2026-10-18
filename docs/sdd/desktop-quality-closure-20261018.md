# Fechamento de qualidade — voz, autenticação e harness

Rodada concluída em 18/10/2026 no workspace e branch `main` existentes. As entregas abaixo passaram pela revisão dos subagentes, integração e QA. O aplicativo instalado e as credenciais pessoais foram preservados. O candidato local não foi publicado nem substituiu `/Applications/Lilka.app`.

## Entregas e aceite

| Domínio | Resultado implementado | Evidência de aceite |
| --- | --- | --- |
| Voz | Modelo configurável em Settings > Voice e Console > Transcription; preferência local compartilhada; catálogo de sete modelos; disponibilidade, download explícito, cancelamento e reparo seguro | UI real selecionou `tiny`; reload preservou a preferência; o sidecar do aplicativo empacotado transcreveu fala sintética usando a preferência, sem override e sem download implícito |
| Integridade dos modelos | SHA-256 oficial, arquivos temporários privados, publicação exclusiva, bloqueio entre processos, rejeição de symlinks e tratamento de perda do lock | Testes de concorrência, corrupção, cancelamento, falha e comprometimento do lock; HEAD dos seis arquivos oficiais retornou 200, sem baixar novos pesos |
| Tools de voz | `list_transcription_models` informa configuração e disponibilidade sem alteração; áudio/vídeo seguem a preferência; falha ao ler configuração não substitui silenciosamente o modelo; `pt-BR` normaliza para `pt` no Whisper | Testes do serviço, tools e registro, incluindo transcrição real e caminhos de falha |
| OAuth | Callback PKCE antecipado preservado, consumo único, timeout, cancelamento, substituição com CAS e refresh protegido contra respostas antigas | Callback HTTP → token HTTP → catálogo autenticado → SQLite criptografado com endpoints de teste controlados; replay, concorrência e erros transitórios/permanentes exercitados |
| Delegação ACP | Spawn, equipe e advisors usam agentes persistidos do mesmo projeto, com engine e permissões próprias; orçamento, identidade, ciclos, cancelamento e idempotência verificados | Subprocesso ACP de teste → bridge MCP → executor nativo real; interface do modelo determinística; negativos e recuperação exercitados |
| Resultados desconhecidos | `inspect_delegation` somente leitura; tela paginada permite reconciliar recibo inativo mediante confirmação e CAS, preservando resultado desconhecido e auditoria | Firefox headless com SQLite real: cancelar preservou `running`; confirmar gerou `reconciled`; reload manteve estado e removeu ação; nenhuma reexecução autorizada |
| Hooks | Outbox durável antes do append, fsync, ACK, replay idempotente, quarentena, recuperação justa em lotes e correlação por tool call | Falha pré-append e processo encerrado com SIGKILL após persistência; novo backend recuperou eventos sem executar hooks novamente |
| UI e idiomas | Cópias EN/PT/ES coerentes, chaves ausentes corrigidas, campos e landmark de configurações revisados | 9 testes globais de i18n, 23.440 assertions; navegação por teclado, foco contido, Escape e restauração de foco na confirmação |

A preferência de voz pertence à instalação. Alterá-la não sincroniza pesos nem configuração para workers cloud. Modelos ausentes exigem download explícito; o endpoint exige `confirmDownload: true` e rejeita nomes ou URLs arbitrários.

A reconciliação de um recibo desconhecido é uma decisão operacional auditada. Ela não transforma o resultado em sucesso, não desfaz efeitos anteriores e não libera repetição automática. A recuperação do journal de hooks também não promete execução exatamente uma vez de efeitos externos: ela recupera os registros persistidos sem repetir ações.

## Validação executada

| Verificação | Resultado |
| --- | --- |
| Regressão isolada por arquivo | **123 arquivos, 872 testes, zero falhas** |
| i18n global | **9 testes, 23.440 assertions, zero falhas** |
| Outbox, writer, hooks e observabilidade | **19 testes, 90 assertions, zero falhas** |
| Store de modelos e HTTP | **6 testes, 43 assertions, zero falhas** |
| Serviço de transcrição, tools e registro | **25 testes, 99 assertions, zero falhas** |
| ACP, delegação e recibos | **50 testes, 228 assertions**, mais DOM **1 teste/18 assertions**; detalhes por lote no relatório do domínio |
| OAuth backend e DOM | **29 testes/114 assertions** e **2 testes/12 assertions** |
| Codegen, manifesto, TypeScript e runtime policy | Passaram; manifesto com 1.499 arquivos/1.388 lotes |
| Runtime, Vite e electron-builder macOS arm64 | Passaram; candidato local sem assinatura de distribuição |
| Smoke do candidato empacotado | Passou: uso sem login, permissões, áudio, editor e seleção/persistência/transcrição real de voz |
| WebMCP no Electron nativo | Passou nos estados habilitado/desabilitado |
| `git diff --check` | Passou |

Os lotes focados se sobrepõem à regressão; seus números não devem ser somados. A regressão foi executada por arquivo para isolar mocks e fixtures. Testes com banco cloud da rodada anterior continuam registrados como históricos; não foram apresentados como nova execução nesta rodada.

O smoke de desempenho coletou amostras do conjunto de processos: aproximadamente 1,32 GB de RSS inicial e 1,39 GB após os ciclos. Isso é uma observação deste ambiente, sem orçamento de desempenho definido; não comprova ausência de vazamentos de longa duração.

Comandos principais:

```sh
python3 output/desktop-quality-closure-20261018/isolated-regression/run.py
bun test test/unit/client/lilka/i18n/i18n.test.ts
bun run build:desktop-runtime
ELECTRON=true bunx vite build --config src/client/lilka/vite.config.ts
CSC_IDENTITY_AUTO_DISCOVERY=false bunx electron-builder --config src/infrastructure/repo/electron-builder.yml --dir --mac
LILKA_QA_CHECK_VOICE=1 LILKA_TEST_TIMEOUT_MS=180000 bun run test:bounded -- bun test/scripts/desktop-qa-pending-packaged-smoke.mjs
bun run test:bounded -- bun test/scripts/work-browser-webmcp-electron-smoke.mjs
```

O runner de regressão preservado registra os arquivos e resultados usados nesta execução. Os logs, JSONs, fingerprint de fontes e hashes do candidato estão em [output/desktop-quality-closure-20261018](../../output/desktop-quality-closure-20261018). O candidato está em `dist-electron-out/mac-arm64/Lilka.app`. O fingerprint identifica o workspace com alterações locais; não representa um commit publicado.

## Limites de aceite ainda existentes

Não há correção de código conhecida em aberto nos domínios acima. Há três requisitos que não receberam aceite integral:

1. **OAuth real OpenAI/Copilot:** falta uma conta QA licenciada e substituível com consentimento. A descoberta via Access Broker não encontrou essa conta. A integração local completa passou, mas não substitui autorização e execução nos provedores reais. Nenhuma conta pessoal foi usada como fixture.
2. **Substituição segura de conta Copilot:** permanece bloqueada explicitamente para uma conexão existente. `COPILOT_HOME` não comprova isolamento do Keychain; falta um contrato suportado pelo CLI para preparar a nova conta sem afetar a anterior. Desbloquear esse fluxo sem essa garantia violaria a preservação de credenciais.
3. **VoiceOver humano:** os testes de DOM, teclado e AX disponíveis passaram; uma avaliação humana com leitor de tela permanece necessária para esse aceite específico.

Portanto, esta entrega fecha as correções e o QA local viável, mas não declara zero pendências externas. Os pré-requisitos e as limitações estão registrados, sem mascarar esses itens como sucesso.

## Preservação e limpeza

As seis tabelas locais de credenciais e a chave do cache mantiveram os hashes anteriores: **sete verificações passaram**. Somente os booleanos foram registrados em `credential-preservation.json`; o baseline privado foi removido. O processo do aplicativo instalado, PID 9040, permaneceu ativo. Perfis de teste, processos auxiliares e fixtures de voz/recibos foram encerrados e removidos; portas 5176/56765/5177/63205 ficaram livres. O cache pessoal de pesos foi somente lido para o teste real.

## Relatórios dos domínios

- [Voz](evidence/desktop-real-ux-audit-20261017/phase4-voice.md)
- [OAuth](evidence/desktop-real-ux-audit-20261017/phase4-oauth.md)
- [Harness e recibos](evidence/desktop-real-ux-audit-20261017/phase4-harness.md)
- [Outbox de hooks](evidence/desktop-real-ux-audit-20261017/phase4-outbox.md)
- [QA independente](evidence/desktop-real-ux-audit-20261017/phase4-qa.md)
