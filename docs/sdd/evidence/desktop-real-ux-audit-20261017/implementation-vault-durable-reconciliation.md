# ETAPA 3 — reconciliação durável de candidatos do vault

## Contrato e segurança

`cloud_secret_vault_journal` registra cada candidato **antes** da escrita no vault. A reserva tem UUID de storage único, referência opaca pré-calculada e namespace explícito `cloud` ou `managed`. O registro não contém valor, token, chave, nome de usuário nem conteúdo cifrado. Adaptadores que não suportam reserva determinística falham antes do put. Metadata lógica mantém ID e versão próprios; a referência de storage não é reutilizada por uma tentativa posterior.

A reserva é confirmada numa transação independente. A escrita e a promoção fazem lock da linha do journal; metadata, auditoria e estado promovido entram na mesma transação. Perda do ACK do COMMIT não dispara delete cego. Uma leitura autoritativa posterior decide se existe referência ativa. Se PostgreSQL está indisponível, o candidato permanece cifrado e identificado para retry automático.

A reconciliação usa SKIP LOCKED e somente referências explicitamente identificadas no journal. Não enumera arquivos HASH do EncryptedFileVault nem deduz propriedade por idade. Antes de apagar, procura qualquer referência ativa em cloud metadata **e** managed project metadata, sem filtro de tenant: até um ponteiro estrangeiro ou inconsistente protege os bytes. Falha ao consultar autoridade impede a exclusão. Ausência do namespace managed é identificada explicitamente por pg_catalog durante rollout misto; quando a tabela existe, qualquer falha de consulta é fail closed. A migração managed complementar é de responsabilidade do root.

Rotação/revogação gravam intenção de aposentadoria na mesma transação da metadata. Referências anteriores ao journal também podem ganhar intenção, exclusivamente a partir da referência do segredo autorizado que está sendo rotacionado/revogado. Não se adota referência desconhecida encontrada em disco.

Tombstones aposentados permanecem duráveis e são revisitados em lotes limitados, ordenados por última verificação. Isso cobre uma escrita de filesystem que já estava em voo quando a conexão SQL morreu: uma publicação tardia não perde a trilha de ownership e é removida na próxima rodada. Um escritor tardio encontra o estado aposentado e não pode promover o candidato. Não há limpeza de proveniência por idade nem alegação de exclusão física imediata durante uma falha de conexão. A retenção desses registros tem custo de metadata por tentativa; é uma escolha explícita para preservar a reconciliação segura.

`resolveBindings` mantém SHARE lock da metadata ativa até concluir a leitura/decriptação. Rotação/revogação aguardam esse leitor; não podem apagar o ref autorizado entre o SELECT e vault.get.

## Integração operacional

A migração `CloudSecretVaultJournal1730000002600` é aditiva. O rollback do código preserva a tabela de proveniência; down não descarta candidatos/tombstones. O worker de manutenção existente executa reconciliação automaticamente, com fronteira de falha independente dos outros subsistemas. Falhas têm código genérico persistido, sem ref/valor nos logs.

`GET /v1/cloud/secrets/maintenance-status` exige `secrets:read` no tenant e mostra somente contagens, falhas de cleanup e última verificação. Não há configuração/destruição manual nova a expor via tool: a recuperação é obrigação automática do runtime. O endpoint não revela IDs de candidatos, referências, nomes nem valores.

## Validação

- `DATABASE_URL=<fixture PG local> bun test test/integration/server/cloud/cloud-secret-vault-reconciliation.integration.test.ts`: **9 pass, 34 assert**. PostgreSQL real em schema descartável isolado, duas conexões independentes e EncryptedFileVault real em diretório privado com chave sintética.
- Casos: intenção visível antes do put; COMMIT confirmado no banco e ACK perdido mantém valor ativo; ACK perdido na reserva não escreve bytes; crash pré-promoção e reabertura do vault permite cleanup; valor desconhecido permanece intacto; escrita tardia/tombstone/fencing; refs ativas de tenant estrangeiro e managed namespace protegidas; escritor em voo é pulado; falha do vault persiste e novo serviço retenta; reader lock bloqueia rotação durante decriptação; SQL indisponível impede delete.
- Execução integrada anterior da mesma rodada: baseline cloud-secret-management + reconciliação, **14 pass, 54 assert**. Após inclusão do teste de reserva ambígua, a suíte de reconciliação isolada passou 9/34; contagens sobrepostas não são somadas.
- `bun test test/unit/server/api/cloud/cloud-secrets.controller.test.ts test/unit/server/marketplace/cloud/callback-worker.service.test.ts`: **4 pass, 34 assert**, incluindo endpoint de observação autenticado e ausência de refs na resposta.
- `bunx tsc --noEmit` e `git diff --check`: clean.

A perda de ACK é injetada após o COMMIT real retornar; a escrita tardia é intercalada explicitamente depois da aposentadoria. Não foi derrubado o PostgreSQL compartilhado nem acessado um KMS externo. Os schemas, arquivos cifrados e chaves sintéticos da suíte são removidos ao concluir. Nenhum banco/vault pessoal foi usado. Os containers compartilhados de QA permanecem com o root.

## Paridade de observabilidade desktop e tools

`cloud_admin` expõe `getSecretMaintenanceStatus` sem parâmetros adicionais. A operação usa a sessão/tenant selecionados e GET `/v1/cloud/secrets/maintenance-status`. A resposta aplica projeção explícita para os três contadores de estado, `cleanupFailures` e `lastCheckedAt`; referências/valores e campos desconhecidos não chegam ao agente. O painel de administração oferece botão somente leitura com rótulos EN/PT/ES e lista de contadores, sem JSON bruto.

Validação: `bun test test/integration/server/lilka/remote-administration-tools.integration.test.ts test/unit/client/lilka/features/projects/harness/RemoteAdministrationPanel.dom.test.tsx` — 2 testes, 78 assertions, zero falhas. Cobertura: transporte GET, tenant confiável, rejeição de override, rejeição após mudança de conta, projeção sem referências/valores e renderização DOM localizada sem campo privado. Não houve operação mutante ou acesso a credenciais pessoais.

## Novo smoke integrado do runner após journal

Fixture isolada recriada em `/tmp/lilka-cloud-journal-qa`, API loopback `59411`, runner `59412`, cofre/assinatura/JWT sintéticos próprios. PostgreSQL/Redis dedicados compartilhados com a QA, sem reset. Scripts de provisionamento, prepare/seed e validação de worker do repositório foram utilizados. O preload aceita apenas o host de modelo revisado, autenticação sintética exata, modelo esperado, array de mensagens e orçamento de 100 chamadas; rejeita demais destinos. O primeiro hostname `.invalid` falhou na resolução do EgressPolicy antes do fetch; foi corrigido apenas na fixture para host resolvível, mantendo resposta local interceptada.

Run `cce988b4-6c68-4b10-b1fa-043ebe8d428a`: `succeeded`, task e sessão `completed`, 10 eventos, 6 checkpoints, 1 artifact e reserva liberada. Evidência sanitizada: `output/desktop-real-ux-audit-20261017/cloud-journal/worker-smoke.json`. Esse smoke usa o secret do seed; a prova específica de criação via tool/journal e rotação/revogação via UI integra a jornada adicional do agente raiz. Não equivale a OAuth real nem provedor externo.
