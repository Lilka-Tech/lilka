# Lilka plano de implementação de qualidade e performance

Plano original: 21 de outubro de 2026, America/Sao_Paulo. Atualização: 22/10/2026, **implementação e campanhas locais V36 executadas; aceite integral de performance/plataformas pendente**. Estados atuais por task e consolidação final abaixo; o [relatório final](lilka-performance-implementation-results-20261021.md) e a matriz de cobertura delimitam o que foi comprovado. Origem: [auditoria de consumo e performance](lilka-performance-audit-20261021.md) e seu inventário PERF-01–30. Os 185 testes registrados na auditoria são evidência anterior; não significam que os testes propostos abaixo já existem ou passaram.

O objetivo é reduzir trabalho evitável no startup e idle, limitar o custo de agentes/times/ACPs e preservar qualidade, durabilidade e responsividade. A entrega será comprovada pelo app real com sistemas externos simulados: **Electron empacotado → UI/preload/IPC → backend Nest/tRPC e orquestração reais → adapter HTTP ou ACP real → fixture local → tools/journal/SQLite em arquivo → UI**.

O plano contém **36 tasks em 7 domínios, 20 famílias de fixtures, 38 cenários de teste e 16 grupos de métricas**, com rastreabilidade para todos os 30 itens da auditoria. Cada teste terá fixture, oráculo, estado inicial e evidência de saída definidos. Testes de contrato, integração e componente continuam úteis, mas não substituem o aceite do aplicativo completo.

## Decisões de produto e limites de escopo

- Fundos estáticos são a opção recomendada e padrão do plano. Presets legados caros recebem migração compatível; remover pré-visualizações de fundos do catálogo e da área de leitura. Não ampliar a remoção para previews de temas/ícones/explorador. Uma animação excepcional só permanece após comprovar orçamento baixo e pausa efetiva em idle/hidden/occluded.
- Nenhum teste deste plano depende de ACP/modelo verdadeiro, conta externa, rede pública ou cobrança. O harness valida execução, protocolo, conteúdo esperado, permissões, persistência e performance da aplicação com carga reproduzível; não avalia inteligência do modelo, latência da internet, OAuth externo ou faturamento.
- Em E2E de aceite, não substituir tRPC, geração, scheduler, admission, repos, SQLite, journal ou reducers por mocks. A simulação fica na borda externa. Fault injection de storage e captura tem tiers e escopo explícitos; teste com adapter fake não é prova de I/O/captura OS real.
- A criação original deste plano foi documental. O usuário autorizou posteriormente a implementação, revisão e validação local, executadas na branch/workspace atuais com preservação de alterações preexistentes. Não houve migrations no banco pessoal, instalação, publicação, tickets ou troca de branch. Tasks são unidades deste artefato, não registros externos.

## Arquitetura do harness

```text
Supervisor externo e manifesto do run
 ├─ root privado: home/data/cache/workspace/userData/logs
 ├─ deny-egress OS e ledger de PID + startTime + run nonce
 ├─ provider HTTP loopback por roteiro e ACP subprocesso fixture
 ├─ app Electron empacotado da revisão/hash testados
 │   ├─ UI, preload/IPC e transporte reais
 │   ├─ backend completo, bootstrap/migrations/seeds reais
 │   ├─ agentes/times, tools, admission e lifecycle reais
 │   └─ SQLite em arquivo + journal/replay reais
 └─ oráculo independente + métricas + prova de cleanup
```

### Níveis de teste e o que comprovam

| Nível | Componentes reais | Fronteira simulada | Papel |
| --- | --- | --- | --- |
| L0 contrato/unit | parser, reducer, scheduler, budgets e protocolo sob teste | clock e dependências mínimas declaradas | Provar invariantes e edge cases rápidos; não medir GPU/paint |
| L1 integração | serviços/repositórios reais e SQLite em arquivo; transporte quando cenário exigir | provider/ACP local; fault seam estreita identificada | Queries, transações, concorrência, autorização, durabilidade e recuperação |
| L2 E2E packaged | app completo, renderer/preload/backend/adapter/SQLite reais | somente sistemas externos e sessão local sintética declarada | Percorrer a ação pela UI e conferir UI + banco/journal + effects |
| L3 performance/soak | mesmo bundle e caminho L2, headed, sampler/OS apropriados | mesmas fixtures com cadência/barreiras versionadas | CPU, memória, filas, latência, frame/render e estabilidade longa |
| L4 nativo por plataforma | captura/PTY/guests/process tree em OS suportado com permissões prontas | superfícies/arquivos/processos locais exclusivos | Validar comportamento OS que L0/L1 não comprovam |

Mocks de AiContract e service-stub de React ficam nos testes complementares existentes; não podem passar como L2. A sessão local sintética não valida autenticação cloud. Protocolo de um provider não cobre outro automaticamente: manter inventário de formatos suportados e fixtures correspondentes. Não usar nenhum provider real como fallback quando faltar roteiro.

### Isolamento obrigatório

Cada run materializa root temporário exclusivo e um manifesto com runId, seed/hash do cenário, revisão+diff hash, bundle/dependencies hash, runtime/OS/hardware/GPU, viewport/DPR/refresh/power mode e configuração de budgets. Repetições usam clones independentes de DB/workspace/cache conforme perfil. Porta de fixture é reservada pelo servidor, não por uma sondagem desconectada; CDP tem retry limitado e confirmação de ownership.

O ambiente dos filhos parte de allowlist, sem spread de process.env e sem carregar .env pessoal. HOME/USERPROFILE, userData Electron, LILKA_DATA_DIR, DB path, roots de memória/cache e diretórios temporários do processo filho apontam ao root privado; o ambiente do chamador não muda. Caminhos de executáveis e fixtures são absolutos/controlados. Conta/VM de teste não tem credenciais de Keychain ou arquivos pessoais montados. HOME isolado sozinho não é suficiente.

Permitir somente loopback para app, provider fixture, publicação MCP local configurada, servidor de páginas e CDP. Page routing/interceptação no renderer não bloqueia rede de backend/Electron main/ACPs: exigir deny-egress no OS/VM/container/job e prova negativa por superfície. Updater/plataforma precisam de configuração local/desativação suportada e registrada. Se o isolamento não for verificável, preflight falha ou a execução é explicitamente parcial; não chamá-la de hermética.

Supervisor registra ownership com PID+startTime+nonce/parent, acompanha detached children/guests/netos e não depende só de PGID. No Windows, introduzir Job Object/kill-on-close e monitor equivalente. Cleanup tenta cancel por API e shutdown, espera grace, escala só recursos possuídos e confirma saída/portas/locks; falha é erro do job. Não matar por nome nem assumir child.killed como exit. Evidência redigida é salva mesmo em timeout/crash.

### Contratos que vêm antes das otimizações de fluxo

1. **Identidade e cursor:** epoch/attempt/eventId/partIndex estáveis e identidade de intervalo de origem/revisão/offset por streamKey (run/canal/filho/tool), preservada ao coalescer. Dedup só por partId não basta: UI pode ter visto A e journal confirmado A+B; reconectar deve resultar AB exatamente uma vez. Cursor precisa representar parte de lote ou consumir lote indivisível sob teto explícito. Paginar no meio do lote não pode avançar para além do que a UI aplicou.
2. **Visível versus durável:** delta provisório pode aparecer antes do commit; watermark durável avança só após commit. Reconectar deduplica eventos semânticos por identidade e reconcilia deltas pelos intervalos/offsets de origem, confirmando o provisório mesmo quando batching muda. Não declarar durável o que o writer não confirmou.
3. **Budget agregado:** contabilizar canal, pending, in-flight, lotes/closures enfileirados, replay e UI; spool também tem quota. Máximo de payload e política de disco cheio/oversize são explícitos. Limitar um estágio não pode esconder fila ilimitada no seguinte.
4. **Admissão com dependências:** leases representam trabalho executável. Pai suspenso em join/ask_parent não ocupa o slot necessário ao filho; tool em voo continua contabilizada até safe point. Coordenação/cancelamento não dependem de uma fila saturada pelos próprios bloqueados.
5. **Cancelamento:** distinguir solicitado na UI, aceito/fenced pelo coordenador e observado pelo executor. Após fence aceito, impedir novos dispatch/grants/efeitos; operações já linearizadas podem concluir até safe point ou ficar incertas e exigem receipt/reconciliação. Cleanup e registro do prefixo durável continuam permitidos.
6. **Efeitos e restart:** intenção, aceite, efeito e resultado têm estados distintos. Reconstruir UI/replay nunca reenvia geração ou tool de efeito incerto por conveniência. Retomada automática exige idempotência; caso incerto fica em reconciliação explícita.

## Reuso do que existe

| Base inspecionada | Reuso | Lacuna a tratar |
| --- | --- | --- |
| test/scripts/portable-packaged-electron-smoke.mjs | Launch packaged, data dir, CDP e uso de API real | Env herdado, cenário específico, sessão local sintética; falta geração/ownership completo |
| test/scripts/run-bounded-command.mjs | Guardas de timeout/RSS/process count | PGID pode perder backend detached; Windows não tem monitor; scripts fora de bun test não ganham isolamento automaticamente |
| test/scripts/lib/test-runtime-environment.mjs | Roots privados de data/memory/cache | Herda parent env; não isola HOME/credenciais nem todas superfícies |
| test/e2e/lilka/chat/setup.ts e chat/mocks/mock-ai.adapter.ts | Backend real, controle de roteiro e regressão semântica | Mock na borda AiContract não exercita HTTP/SDK real; seeds desabilitados não comprovam startup packaged |
| test/e2e/lilka/fixtures/acp-stub-agent.mjs e test/shared/acp-runtime-regression-agent.mjs | Subprocesso/stdin/stdout e protocolo ACP | Ampliar modos e múltiplas sessões, controle por barreiras, stderr, descendants e faults |
| test/shared/memory-noquota-acp-agent.mjs | Padrão de publicação MCP loopback para comandos configurados | Não reutilizar efeitos de memória como comportamento genérico; não injetar ferramentas em ACP que não as recebeu pelo contrato do produto |
| test/scripts/subscription-latency-electron-smoke.ts | Diagnóstico de transporte real | Renderer/router mínimos não são o app inteiro |
| test/scripts/work-browser-electron-smoke.mjs | Páginas loopback e asserts de guests | Host/preload de teste precisam ser substituídos pelo app real no L2 |
| test/scripts/workspace-navigation-performance-smoke.mjs e workspace-electron-soak.mjs | Navegação, amostragem e traces | Não conectar a app existente/projeto pessoal; adaptar rotas/IDs atuais e impedir provider configurado; slope atual não basta para leak |
| test/performance/macro/macro-app.ts e macro-harness.ts | Fatia rápida de Nest/HTTP e comparação | Corrigir providers de health, sem preload como solução permanente; fatia não representa agentes/full app |
| docs/sdd/evidence/lilka-performance-audit-20261021 | Probes que reproduziram os mecanismos | Converter em testes parametrizados/golden e E2E; tempos isolados antigos não são baseline final |

## Organização proposta de arquivos

Todos os caminhos e comandos desta seção são **entregas futuras**, não arquivos/ferramentas já implementados.

```text
test/harness/desktop/
  runner/           # supervisor, env, ownership, ports, app lifecycle
  contracts/        # scenario/result/budget schemas, cursor/oracle contracts
  fixtures/
    model-http/     # protocolo e roteiros por adapter suportado
    acp/            # protocolo + modos cooperativos/resistentes
    datasets/       # skills, history, grants, memories e legacy schemas
    workspaces/     # git/files/PTY/pages/windows locais
  scenarios/        # SC01–SC38 como specs e casos parametrizados
  metrics/          # OS, SQL, queue, clock bridge e UI
  assertions/       # oracle semântico, durable state, cleanup, gates
  profiles/         # small/representative/large e plataformas
  reports/          # manifests, dados brutos e summary schema
```

Não duplicar abstrações existentes sem necessidade: evoluir helpers/recursores reutilizáveis para esses contratos. O local definitivo pode ser ajustado à convenção do repo; IDs, cobertura e aceite permanecem estáveis. Dados grandes são gerados, não commits de bancos pessoais ou dumps enormes. Controles de fault injection/admin ficam fora do build normal ou inacessíveis sem modo test-only explícito; release normal recebe teste negativo de ausência.

## Catálogo de fixtures a introduzir

Cada família tem manifest versionado, seed, contagens/hashes, protocolo/schema suportado, estados possíveis, fonte de relógio/barreiras, lista de efeitos e oráculo esperado. Script indexa scenario/role/turno/operationId, não uma correspondência frouxa de prompt. Request fora do roteiro falha imediatamente; nenhum default-success. Barreiras de fanout aguardam apenas workers admitidos, nunca exigem 40 simultâneos quando o cap é 4, evitando deadlock criado pelo próprio teste. Versionar também o oracle e os perfis de distribuição de tamanhos.

### F01 Provider HTTP determinístico

**Contrato:** Servidor loopback com protocolo realmente usado pelo adapter/SDK configurado; requests e efeitos contados; texto, usage sintético, tool-call fragmentado e respostas por role/operationId. Sem substituir AiContract no E2E de aceite.

**Variações obrigatórias:** stream 5k/10k/20k/40k deltas; cadence/burst/barreiras; vazio; reasoning estruturado; dois turnos; JSON/UTF-8 cortado; outputs de 4 KiB/100 KiB/1 MiB. Outros formatos de provider exigem contrato próprio.

### F02 Roteiros de agente e time

**Contrato:** Roteiro por scenarioId/role/turno/operationId, valida request/contexto recebido e emite tool calls para as ferramentas reais de delegação. Oráculo lista filhos, perguntas, efeitos e resultado esperados.

**Variações obrigatórias:** 1/4/16/40 filhos; depth até máximo; dois times/projetos; pai espera filho; ask_parent; submissão final; excesso de filhos; ferramentas simultâneas; líder indisponível.

### F03 Falhas e retomadas de provider

**Contrato:** Mesma borda HTTP com comportamento parametrizado e log de tentativas, sem retry automático escondido no servidor fixture.

**Variações obrigatórias:** 429/5xx conforme política; erro de autenticação sintética; stream desconectado; malformed payload; silêncio; erro no último chunk; cancel durante backoff; fallback indisponível; resposta duplicada.

### F04 ACP de protocolo cooperativo

**Contrato:** Subprocesso local JSON-RPC usando a versão de protocolo suportada; stdin/stdout reais; controle e logs em canal separado, nonce e PID/startTime conhecidos.

**Variações obrigatórias:** initialize/session-new/config/options/modes, prompt/update, tools, perguntas, cancel, close; dois turnos; respostas em fragmentos; handshake lento/falho; exit no meio; user prompt pendente.

### F05 ACP e processos resistentes

**Contrato:** Wrapper, filho e neto exclusivos registrados no ledger; modo ignora SIGTERM e watchdog externo obrigatório. Nenhum kill por nome.

**Variações obrigatórias:** stderr contínuo Unicode; neto muda PGID; processo cooperativo; SIGTERM ignorado; falha de spawn; sentinela de outra sessão; lock de porta; timeout do supervisor.

### F06 Acervo sintético de skills

**Contrato:** Gerador versionado por seed, hash e distribuição de tamanhos; dados privados nunca copiados. Small 10 skills/100 arquivos, representativo 1.028/8.056 e 45.119.058 caracteres; large multiplicador explícito. Medir bytes UTF-8 separadamente.

**Variações obrigatórias:** arquivos idênticos/mudados/ausentes/corrompidos; groups; skill sem arquivo; nomes inválidos; Unicode; storage root alterado; bootstrap interrompido; índices/migração legados.

### F07 Ownership e permissões

**Contrato:** Dois projetos/owners, agentes e grants explícitos criados por contratos reais ou factory persistida validada. Controle de revogação por API real.

**Variações obrigatórias:** local/compartilhado/órfão; revoke antes/depois da admissão; troca de owner/target/model; tentativa de cross-project; atualização concorrente de worker.

### F08 Histórico e checkpoints

**Contrato:** 100/1.000/10.000 mensagens sintéticas, conteúdo e sequência esperados independentes; usuários/assistentes/tools, createdAt empatado e desempate estável.

**Variações obrigatórias:** compaction, revisões, contextExcluded; anchor antigo/ausente/de outra conversa; prompt persistido; journal legado; tool inputs grandes; perguntas dependentes de contexto anterior.

### F09 Memórias e idle

**Contrato:** Scopes, Markdown e outbox sintéticos; alteração externa controlada; relógio virtual apenas nos testes apropriados.

**Variações obrigatórias:** scope inalterado/mudado/removido; 0/14/muitos scopes; checkpoint idêntico; crash entre write/outbox; retorno ao foco; evento perdido exige reconciliação.

### F10 Workspace e filesystem

**Contrato:** Git repo temporário com árvore controlada, dependências/build/dotdirs e outputs conhecidos; comandos reais locais sob allowlist e root exclusivo.

**Variações obrigatórias:** 10k/100k entradas geradas quando tier permitir; bursts; rename/delete; symlink fora do root; watcher opt-in para ignorados; terminal echo; tool falha/cancel.

### F11 SQLite e journal sob falha

**Contrato:** SQLite em arquivo com migrations reais. Injeção de atraso/erro na borda de I/O em testes instrumentados; lock por segunda conexão real em integração. Não substituir repositórios/journal no aceite.

**Variações obrigatórias:** writer bloqueado/lento; 2.000 tool results×4 KiB; payload acima do teto; flush inicial/final falha; SQLITE_BUSY; disco cheio simulado em seam estreita e filesystem/quota real em tier dedicado; queda antes/depois do commit.

### F12 Consumidor e reconexão

**Contrato:** Conexão/transporte real do app com proxy loopback/controlador que pausa leitura, derruba ou reabre; UI e backend continuam reais.

**Variações obrigatórias:** prefixo não confirmado; commit antes de publish; cursor no meio do lote; terminal antes do ACK; epoch errado; gap de retenção; pause UI e writer simultâneos.

### F13 Páginas locais do Work Browser

**Contrato:** Servidor loopback com páginas e assets locais. Cada guest reporta lifecycle/atividade de forma identificável.

**Variações obrigatórias:** página quieta; timer/CPU bounded; formulário não salvo; download local; som simulado sem device; várias abas/restauração; renderer crash e descarte.

### F14 Tempo e barreiras de execução

**Contrato:** Clock injetável em contratos de TTL/backoff/idle e barreiras nomeadas acionadas pelo runner. Timers de DB/OS não são globalmente falseados.

**Variações obrigatórias:** fake clock em unit/integration; deadlines monotônicos reais no packaged; corrida cancel/grant/commit; TTL/grace; clock domain/offset/uncertainty declarados.

### F15 Captura e superfícies nativas

**Contrato:** Contrato de fonte/captura sintética para unit/integration; janela nativa dedicada com pixels e AX conhecidos para teste OS consentido. Stub não é prova de captura real.

**Variações obrigatórias:** sem consentimento; sem superfície; várias janelas; busy/idle; mudança de conteúdo; permissão ausente; tamanho de thumbnail. Tier nativo exige permissões preprovisionadas.

### F16 Aparência e preferências

**Contrato:** Banco isolado com presets estáticos e registros legados animados; estado de escolha/aplicar/cancelar conhecido.

**Variações obrigatórias:** Projects/workspace/configuração; visible/hidden/occluded/restore; viewport/DPR/refresh rate fixos; reduced motion; label e foco sem preview; tema/ícones preservados.

### F17 Sessão local e ambiente

**Contrato:** Usuário/local account sintético e identidade desktop isolada, provisionados via contrato suportado. Autenticação local real quando disponível; seam de sessão explicitamente classificada se necessária.

**Variações obrigatórias:** zero credenciais reais; nenhum OAuth/cloud; allowlist env; endpoint externo inesperado; .env sentinela; arquivo fora do root; porta ocupada; bootstrap fail e dependência ausente.

### F18 Schemas legados e recovery

**Contrato:** Snapshots sintéticos mínimos por versão suportada produzidos por migration tooling, schema/hash/version documentados; DB fechado e WAL resolvido antes de clonar.

**Variações obrigatórias:** fresh/migrado/reaberto; schema incompatível; migração repetida; crash de migração; resultado de efeito incerto; compatibilidade de planos/cursors; sem synchronize:true no packaged.

### F19 Payloads e oráculos

**Contrato:** Geradores de texto/Markdown/JSON/UTF-8 com seed, entropia e hashes conhecidos; oráculo independente de reducers/serializers do produto.

**Variações obrigatórias:** think aberto/fechado/dividido em todas fronteiras; fences/tabelas/links/listas; ANSI/UTF-8; JSON grande; outputs oversize; normalização de IDs/timestamps sem apagar ordem ou erro.

### F20 Workflows e roteamento

**Contrato:** Provider fixture F01 com roteiros por engine/role/etapa; workflows e Routers criados pelas APIs reais, sem inteligência externa.

**Variações obrigatórias:** agência multi-step; System 1/2 conforme disponibilidade; vários candidatos/fallback; cancel/suspend; task programada com relógio apropriado; hook sem provider real; resultado sem efeito duplicado.

## Métricas, budgets e regras de avaliação

As métricas abaixo têm unidade, origem, janela e tratamento de ausência no schema de resultados. Status de resultado: pass, fail, setup_failed, unsupported ou inconclusive. Métrica obrigatória ausente nunca vira zero. Correlacionar clocks por bridge/handshake com incerteza ou medir ponta a ponta no mesmo relógio do orquestrador; Date.now/UTC servem para correlação humana.

### M01 Abertura completa

**Coleta:** spawn→ready banco, ready UI e primeiro frame apresentados separadamente; fases import/migration/seeds/skills/listen. Monotônico por domínio.

**Avaliação:** p50 por 10+ execuções pareadas; p95 startup só com ≥30 execuções e incerteza; cold processo ≠ cold cache de disco.
### M02 CPU e custo visual idle

**Coleta:** CPU seconds por PID/role e janela; percentual=CPU seconds/elapsed×100, 100% um core. Tempo de busy frames/RAF/contextos decorativos.

**Avaliação:** 60 s visible/hidden/restore após settle, ≥3 repetições; hardware/viewport/DPR/refresh fixos; GPU-process CPU ≠ GPU utilization.
### M03 Memória de pico e retida

**Coleta:** heap, RSS e footprint/PSS/private commit por processo em séries separadas; bytes lógicos de filas e objetos contados.

**Avaliação:** peak/steady/post-settle; não somar como RAM exclusiva. Heap pós-GC em checkpoint de diagnóstico, não durante gate de latência.
### M04 Latência de execução

**Coleta:** submit UI→request fixture→primeiro chunk→commit UI/paint estimado→conclusão durável. Separar service time e queue wait.

**Avaliação:** clockDomain/offset/uncertainty; nunca subtrair performance.now de processos distintos. Não rotular commit como paint confirmado.
### M05 Atraso de eventos e throughput

**Coleta:** eventId/sequence por estágio; enqueue→consume→durable commit; intervals entre deltas visíveis, events/s e bytes/s.

**Avaliação:** p50/p95 e p99 apenas com amostras suficientes (≥1.000 eventos quando reportado), agrupadas por run, sem misturar backlog e provider cadence.
### M06 Trabalho frontend

**Coleta:** snapshot builds, JSON parses por revisão, bytes rescanned, commits/frames, long tasks >50 ms e duração, DOM nodes/rendered rows.

**Avaliação:** rodar Burst/think/Markdown e história longa; correlacionar trabalho por evento versus flush; profiler em execução diagnóstica separada.
### M07 Admissão e justiça

**Coleta:** active/queued/suspended por desktop/time/provider; leases grant/release; tempo em fila por projeto; máximo filhos.

**Avaliação:** invariantes de caps e exclusividade exatas; roteiro finito com barreiras verifica progresso de todos; deadline de hang não é SLA de produção.
### M08 Backlog e durabilidade

**Coleta:** bytes pending+inflight+queued, oldest age por estágio e global; spool/disco; watermark persistido e provisório.

**Avaliação:** teto configurado inclui todos os payloads/closures; oversize recebe referência/erro explícito; sem avanço de cursor além do aplicado e confirmado.
### M09 SQLite e serialização

**Coleta:** queries reais, rows/bytes carregados, query plan, fila de escrita wait/duration, transações e bytes por update.

**Avaliação:** contagens correlacionadas à rota/phase; validar SEARCH via índice, não comparar string SQLite inteira; distinguir chamadas mock de SQL real.
### M10 Processos ACP

**Coleta:** spawn/reuse/retry/pool, PID+startTime/exit, filhos/netos, retained/log stderr bytes e discard count.

**Avaliação:** zero PID/porta exclusiva após teardown; child.killed não prova exit; nenhuma identidade por nome/PID sem startTime.
### M11 Estabilidade longa

**Coleta:** tendência robusta de heap/footprint e cardinalidade de handles/listeners/runs/guests por checkpoints após warmup.

**Avaliação:** 10 min smoke, 30/60 min dedicado; regressão/IC por séries, não slope só primeiro/último nem RSS isolado como leak.
### M12 Qualidade e equivalência

**Coleta:** hash do texto, sequência de eventos semânticos, tool/effect ledger, receipts, perguntas, terminal e estado SQLite comparados ao oráculo.

**Avaliação:** normalizar só IDs aleatórios e timestamps explicitamente livres; não normalizar ordem, erro, duplicação ou autorização. Tokens/usage fixture são sintéticos.
### M13 Scope e autorização

**Coleta:** recursos/queries por scope; decisões de grant e revisão; revoke→próxima ação.

**Avaliação:** zero cross-project; cache inválido não autoriza; rechecagem na execução e negativos concorrentes obrigatórios.
### M14 Hermeticidade e integridade do job

**Coleta:** tentativas de egress por app/backend/fixture/subprocesso; env allowlist; writes fora do root; executável/hash e recursos possuídos.

**Avaliação:** zero rede externa e zero dado real; tentativas inesperadas falham. Controle test-only não pode existir acessível em release normal.
### M15 Filesystem e background

**Coleta:** stat/read/write e bytes por pacote/scope/watch/captura, número de raízes/handles e duração.

**Avaliação:** noop não reescreve pacotes/checkpoints; baseline pós-bootstrap por workload; fonte native não substituída por mock no gate nativo.
### M16 Reprodutibilidade e overhead

**Coleta:** seed/hash/version do cenário, app/bundle/dependencies, OS/runtime/hardware/build/GPU flags e custo do sampler.

**Avaliação:** mesmo perfil entre baseline/candidate; sampler com falha não retorna 0; overhead do harness medido com e sem instrumentação.

### Budgets do perfil controlado de teste

Os números a seguir são **configuração inicial do cenário de estresse**, para testar cumprimento do limite; não são defaults de produto, SLAs ou resultados medidos. H07/H08 devem congelar a semântica e o perfil antes das mudanças. Pode-se testar valores menores/maiores parametrizados, incluindo capacidade mínima suportada, sem relaxar limites para esconder falha.

| Recurso | Valor inicial do perfil | Gate determinístico |
| --- | --- | --- |
| Executores running | 4 global, 2 por time e 2 por provider | Pico nunca excede limite efetivo; suspensos/tools em voo contabilizados conforme contrato; repetir com mínimo suportado |
| Total de filhos admitidos | 40 por roteiro; negativo 41 quando teto=40 | Último excedente produz espera/erro tipado conforme política, nunca execução escondida |
| Canal de eventos em RAM | 1 MiB por canal e 8 MiB global | Produtor aguarda ou usa spool durável limitado; contabilizar payloads em voo e overhead em coluna separada |
| Journal não confirmado | 4 MiB global de payload lógico | Writer bloqueado não excede teto por ocultar bytes em closures/lotes; semânticos não são descartados |
| Replay recente em RAM | 2 MiB por run e 16 MiB global | Histórico restante vem do journal por cursor; sem lacuna/duplicação |
| Estado live/handover da UI | 8 MiB por conversa e 32 MiB global de payload lógico residente | Contar representações de transcript/texto/tools/filhos/detalhes/pending/handover; detalhe oversize por referência durável/lazy; não cortar histórico ou contexto backend |
| stderr retido | 64 KiB por conexão | Ring buffer fica no teto, UTF-8 íntegro e discard counter correto |
| Spool de diagnóstico do cenário | 128 MiB por run | Quota/overflow/disk-full explícitos; não resolve pressão de RAM com disco sem limite |
| Guests limpos residentes | 3; ativo primeiro no restore | Exceções protegidas têm estado explícito; não perder formulário/download nem alegar cap violado por exceção escondida |
| Janela UI de histórico | Página 100; até 200 mensagens montadas no perfil | Variações de altura/acessibilidade preservadas; API/contexto durável não são cortados |
| Timeout de segurança | Derivado das etapas/barreiras, com teto do job | Detecta hang e garante cleanup; não é métrica de velocidade nem aprovação de performance |

Os limites de payload lógico não são teto exato de heap/footprint: medir ambos. Um evento maior que o teto segue contrato de referência durável/erro explícito, sem exceção silenciosa. Leases globais e buffers precisam contabilizar todos os times, não um cap independente por objeto. Valores de produto dependem de dimensionamento posterior e validação dos workloads.

### Gates temporais e estatísticos

1. H08 primeiro mede baseline do bundle atual sob fixtures equivalentes, antes de otimizar. As medições da auditoria servem para reproduzir, não como baseline estatística do novo harness.
2. Separar lógica determinística de relógio virtual (L0/L1) da performance com tempo/CPU reais (L2/L3). Identidade/conteúdo são determinísticos; scheduling do OS, GC e pintura não são.
3. Rodar cenário nominal e pesado no mesmo hardware/OS/runtime/GPU flags/viewport/power mode, sem jobs de benchmark concorrentes. Randomizar/alternar ordem baseline/candidato e fixar warmup/cache. “Cold process” não significa disco/OS cold sem controle explícito.
4. Para startup, pelo menos 10 repetições pareadas para mediana; p95 só com ≥30 e intervalo de incerteza publicado. Para streams, milhares de eventos com agrupamento por run e ≥10 runs para comparação; não fingir independência de todos os eventos de um mesmo run.
5. Gate relativo inicial proposto: orçamento de regressão de 10% para latência/CPU time/peak footprint de cenários não alvo, com tolerância efetiva max(10% da baseline, tolerância absoluta calibrada antes do candidato) e intervalo de confiança de 95%. Aprovar apenas se o limite superior estiver dentro do orçamento; reprovar quando o inferior estiver além dele; entre ambos é inconclusivo e exige nova coleta controlada. Resultados incompatíveis/missing baseline são inconclusivos bloqueantes para o gate aplicável.
6. Melhoria do caminho alvo precisa vir com redução do mecanismo: número de consultas por lote, bytes processados linearmente, zero trabalho decorativo estático, fila/concorrência bounded. Um tempo melhor em amostra ruidosa sozinho não fecha task.
7. Alvo exploratório do idle estático: CPU gráfica mediana ≤2% por 60 s no hardware de referência. Isso deve ser calibrado em baseline de janela estática equivalente, antes de virar gate. Micro parser pode usar razão de escala dobrada ≤2,5 após warmup como alerta inicial, mas contagem de caracteres visitados é a prova estrutural primária. Não reduzir meta depois de ver um candidato ruim.
8. Performance run principal não usa profiler pesado nem GC forçado no meio do tráfego. Reproduzir regressão em execução diagnóstica com stacks/heap/trace. Baseline só muda com registro de motivo/revisão, nunca por auto-aceite de CI.

### Definition of Ready e Definition of Done por task

**Ready:** PERF e contrato delimitados; fixtures e oráculo válidos; cenário falha pelo mecanismo anterior ou o reproduz sem depender de tempo aleatório; baseline/limites exigidos congelados; dependências satisfeitas; rollback/migração definidos onde houver estado.

**Done:** implementação e revisão independente; L0/L1 e casos/assertions L2 pertencentes à task aprovados; métricas M vinculadas presentes e gates L3 aplicáveis aprovados; negativos/cancel/restart adequados executados; zero egress/dados reais/orphans; prova de estado final UI+SQLite+effect ledger; compatibilidade/migração validadas; evidência antes/depois e riscos residuais publicados no artefato. Nenhuma task fecha só por “CI verde”, ausência de erro ou throughput de /health.

Cada task de produto abaixo pressupõe H08/baseline e invariantes de H01, além das dependências técnicas listadas. O harness cresce por fatias verticais: primeiro smoke e fixtures mínimas, depois modos adversariais/volume por domínio. Os estados atuais das tarefas aparecem abaixo; a ordem não autoriza publicar nem alterar dados reais.

## Domínios e divisão de responsabilidade

| Domínio | Tasks | Responsabilidade de implementação | Revisão cruzada |
| --- | --- | --- | --- |
| Harness e medição | H01–H08 | Qualidade/runtime + backend/desktop | Segurança de isolamento, protocolo e estatística |
| Dados e inicialização | D01–D05 | Backend/persistência/filesystem | Qualidade de migrations, scope e contexto |
| Frontend e experiência | U01–U09 | UI/render/lifecycle | Backend para cursor/durabilidade; desktop para guests/GPU |
| Agentes e durabilidade | A01–A06 | Orquestração/runtime/journal | Concorrência, autorização e invariantes de UI |
| ACP e processos | P01–P04 | Runtime de subprocessos/protocolo | Supervisor/OS, orquestração e resource accounting |
| Desktop e recursos | N01–N02 | Watchers/captura/native adapters | Testes de plataforma e privacidade/consentimento |
| Validação e nova análise | R01–R02 | Qualidade + responsáveis dos domínios | Revisão crítica independente do resultado |

As funções acima indicam responsabilidades, não atribuições a pessoas ou tickets. Tasks independentes podem ser divididas em trabalho paralelo após contratos compartilhados; mudanças em cursor/journal/admission exigem integração conjunta. Não criar/trocar branches sem solicitação.

## Tasks de implementação

<a id="h01"></a>

### H01 Isolador de ambiente, rede e ownership

**Domínio:** Harness e medição · **Estado:** Implementação parcial de isolamento; perfil local validado, allowlist geral de loopback ausente

**Origem:** PERF-30.

**Dependências:** Sem dependência técnica; início do plano. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Runner por runId com root temporário, env allowlist, HOME/userData/cache/DB/memória exclusivos, binários absolutos, deny-egress OS, ledger e guardião de processos. Estender helpers existentes, não só wrapper PGID.

**Testes a introduzir:** SC33, SC34; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F03, F05, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Preflight comprova root/endpoint/build exclusivos; negativos de egress/secret/fila/processo falham; timeout/crash sempre encerram árvore exclusiva e preservam evidência redigida; zero dependência de app já aberto.

**Métricas para avaliação:** M10, M14, M16; usar definições e gates deste plano.

**Riscos e restrições:** HOME isolado não bloqueia Keychain/OS; runner/VM sem credenciais e política real são necessários. Não executar carga sem este gate.

<a id="h02"></a>

### H02 Provider HTTP por roteiro e contratos de protocolo

**Domínio:** Harness e medição · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** Transversal; nenhum defeito novo presumido.

**Dependências:** H01. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** F01/F03/F19 com DSL versionada, barreiras, recorder de requests, endpoints reais do SDK usado, streaming e falhas. Inventariar quais formatos de providers são suportados por fixture.

**Testes a introduzir:** SC10, SC11, SC12, SC24, SC37; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F03, F04, F10, F14, F17, F19, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** UI usa mapper/SDK/provider real com baseURL local; request inesperado ou endpoint sem fixture falha; dois turnos/tools/reasoning/fallback têm resultado e contagem de efeitos conhecidos; sem mock de use case/reducer no aceite.

**Métricas para avaliação:** M04, M05, M12, M14; usar definições e gates deste plano.

**Riscos e restrições:** Um fake OpenAI-compatible não cobre automaticamente Responses/Anthropic/Gemini. Qualidade contratual não mede inteligência/cobrança real.

<a id="h03"></a>

### H03 ACP cooperativo e resistente por subprocesso

**Domínio:** Harness e medição · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** Transversal; nenhum defeito novo presumido.

**Dependências:** H01. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Estender fixtures ACP existentes em F04/F05 com protocolo atual, modos de falha/fragmentação, stderr, wrapper/neto e canal de controle separado.

**Testes a introduzir:** SC23, SC24, SC25, SC26; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F03, F04, F05, F14, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Todos PIDs próprios e modos têm deadline do guardião; callbacks/cancel/close passam por stdio real; delegação ACP usa a publicação MCP/bridge loopback real quando configurada pelo produto, sem invocar dispatcher privado pelo runner; fixture valida pedidos e não contamina stdout com log; próprio teste de fixture falha se sem roteiro.

**Métricas para avaliação:** M10, M12, M14; usar definições e gates deste plano.

**Riscos e restrições:** Subprocessos resistentes são criados só sob ownership confirmado; sentinela externa comprova que cleanup não atinge terceiros.

<a id="h04"></a>

### H04 Factories de dados, schemas e workspaces

**Domínio:** Harness e medição · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** Transversal; nenhum defeito novo presumido.

**Dependências:** H01. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Geradores F06–F10/F13/F15–F18; perfil small/representativo/large, hashes e factory por estado válido. Materializar DB real por migrations; snapshot legado mínimo e sintético.

**Testes a introduzir:** SC01, SC02, SC03, SC04, SC27, SC29, SC30, SC35; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F06, F07, F08, F09, F10, F14, F15, F17, F18, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Fixtures nunca copiam banco/conteúdo real; mesma seed gera mesmos hashes; cada teste tem root/DB próprio; snapshots validados, WAL fechado e versão conhecida; dados inválidos só em negativos explícitos.

**Métricas para avaliação:** M09, M12, M13, M15, M16; usar definições e gates deste plano.

**Riscos e restrições:** synchronize:true não substitui migrations packaged. Fabricar volumes no runtime fora do repositório, mantendo manifests pequenos.

<a id="h05"></a>

### H05 Runner Electron empacotado e fluxo real de aceite

**Domínio:** Harness e medição · **Estado:** Implementada e validada no perfil local; gates específicos pendentes

**Origem:** PERF-30.

**Dependências:** H01, H02, H03, H04. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** App empacotado da revisão testada→backend completo real→SQLite em arquivo→HTTP/ACP fixtures→UI real por CDP. Rotas/locators atuais e descoberta de portas/run manifest; login local sintético classificado.

**Testes a introduzir:** SC01, SC10, SC13, SC20, SC23, SC31, SC34, SC36, SC37; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F03, F04, F06, F07, F10, F12, F13, F14, F16, F17, F18, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Nenhum override de tRPC/AiContract/coordinator/journal/repos/reducer neste tier; readiness real e controle externo fixture only; smoke comprova texto/tools/receipts e SQLite; hash do bundle registrado; falha DI original ganha regressão permanente sem preload corretivo.

**Métricas para avaliação:** M01, M04, M12, M14, M16; usar definições e gates deste plano.

**Riscos e restrições:** Microbench/React service-stub e Nest parcial continuam testes úteis, mas nunca fecham o E2E completo. Conta local fixture não valida OAuth cloud.

<a id="h06"></a>

### H06 Instrumentação de fases, filas, processos e UI

**Domínio:** Harness e medição · **Estado:** Implementada e validada no perfil local; gates específicos pendentes

**Origem:** PERF-30.

**Dependências:** H01, H05. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Trace envelope com IDs/cursor/clock domains; métricas OS por plataforma, query/backlog/lease counters e marks de UI. Sampler separado, janelas diagnósticas e orçamento de overhead.

**Testes a introduzir:** SC01, SC05, SC10, SC18, SC19, SC31, SC32; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F04, F06, F10, F11, F12, F13, F14, F16, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Campos exigidos presentes e unidades corretas; sampler falho retorna ausência/erro e bloqueia gate; correlação não mistura clocks; CPU gráfica diferenciada de GPU%; fases completas de startup e final durável visíveis.

**Métricas para avaliação:** M01, M02, M03, M04, M05, M06, M07, M08, M09, M10, M11, M15, M16; usar definições e gates deste plano.

**Riscos e restrições:** Evitar medir tudo com profiler pesado simultâneo. Renderer heap/paint nem sempre disponíveis; capacidade unsupported deve ser explícita.

<a id="h07"></a>

### H07 Oráculos e contratos de admissão, cursor e durabilidade

**Domínio:** Harness e medição · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** Transversal; nenhum defeito novo presumido.

**Dependências:** H02, H03, H04, H05. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Envelope/event identity e oracle independente. Definir epoch/attempt/eventId, streamKey por canal e intervalo de origem/revisão/offset preservado ao coalescer deltas, cursor intralote, watermark provisório/durável, fence de cancelamento e intenção/efeito incerto; schema do scenario/resultado.

**Testes a introduzir:** SC10, SC14, SC18, SC19, SC20, SC21, SC22, SC34; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F03, F04, F10, F11, F12, F14, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Golden esperado não usa reducer do produto para gerar sua resposta; prova negativa detecta evento/tool/terminal removido, duplicado, reordenado e efeito repetido; cursor não pula parte de lote; UI recebeu A, commit agrupou A+B e reconnect resulta AB uma vez, também com boundaries diferentes; nenhum terminal durável afirmado sem commit.

**Métricas para avaliação:** M05, M08, M12, M13; usar definições e gates deste plano.

**Riscos e restrições:** Resolver contrato antes de otimizar replay/backpressure. Pode haver evento visual provisório perdido no crash; reportar/reconciliar, sem promessa falsa de durabilidade.

<a id="h08"></a>

### H08 Gates de CI, baseline e testes do próprio harness

**Domínio:** Harness e medição · **Estado:** Implementada e validada no perfil local; gates específicos pendentes

**Origem:** PERF-30.

**Dependências:** H05, H06, H07. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Lanes contratos/integração/packaged/soak, manifests de execução, orçamento versionado, comparação estatística e provas negativas de false-green. Documentar comandos propostos e artefatos obrigatórios.

**Testes a introduzir:** SC32, SC33, SC34; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F03, F04, F05, F11, F12, F14, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Exit code não zero para setup/fixture/metric failure, budget excedido ou cenário sem cobertura; skip obrigatório/inconclusivo bloqueia gate correspondente; baseline inexistente/incompatível nunca aprova; CI não herda retry que esconde primeiro erro.

**Métricas para avaliação:** M11, M12, M14, M16; usar definições e gates deste plano.

**Riscos e restrições:** Não tornar threshold temporal gate antes de baseline repetível. Atualizar baseline exige justificativa e revisão, não auto-aceite do candidato.

<a id="d01"></a>

### D01 Índice skillId e hidratação em lote

**Domínio:** Dados e inicialização · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-03.

**Dependências:** H04, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Migração índice idempotente e bulk hydration com chunks limitados; testes de skills com/sem files e path policy.

**Testes a introduzir:** SC01, SC03, SC35; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F06, F07, F08, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** EXPLAIN demonstra uso do índice; queries crescem com lotes definidos, não uma por skill; sem duplicar arquivos/skills via joins; acervo e ownership intactos após migração/reentrada.

**Métricas para avaliação:** M01, M03, M09, M12; usar definições e gates deste plano.

**Riscos e restrições:** Preservar limites de parâmetros SQLite e concorrência do driver; não apenas aumentar pool.

<a id="d02"></a>

### D02 Catálogos de metadados com filtro e paginação SQL

**Domínio:** Dados e inicialização · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-04.

**Dependências:** H04, H05, D01, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Separar DTO catalog metadata de leitura de conteúdo; scope/permission/filtro/cursor aplicados na consulta; lazy content por IDs autorizados.

**Testes a introduzir:** SC03; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F06, F07. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Nenhum conteúdo global carregado para catálogo de um projeto; páginas estáveis sem duplicar/omitir; local/compartilhado/órfão/negado cobertos por fixture; contrato de UI compatível.

**Métricas para avaliação:** M03, M09, M12, M13; usar definições e gates deste plano.

**Riscos e restrições:** Paginação e cache não podem vazar recurso de outro owner nem mudar contrato sem migração/adaptação.

<a id="d03"></a>

### D03 Sincronização incremental de pacotes no bootstrap

**Domínio:** Dados e inicialização · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-05.

**Dependências:** H04, H05, D01, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Manifest/revisão de pacote e publicação atômica; dirty detection e recuperação de ausentes/corrompidos/storage root. Instrumentar leitura/escrita por pacote.

**Testes a introduzir:** SC01, SC02, SC35; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F06, F07, F08, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Reboot sem mudanças não relê conteúdo de todos arquivos; somente pacotes elegíveis mudam; matar durante materialização não publica pacote parcial; mudança fora do manifest detectada conforme política explícita.

**Métricas para avaliação:** M01, M03, M12, M15; usar definições e gates deste plano.

**Riscos e restrições:** Não marcar ready antes de invariantes necessários; separar trabalho post-ready seguro e preservar autoridade SQLite.

<a id="d04"></a>

### D04 Reconciliação de memória única e orientada a mudança

**Domínio:** Dados e inicialização · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-06.

**Dependências:** H04, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Remover chamada dupla, checkpoint noop sem escrita; dirty revision/backoff com reconciliação de segurança; limites de I/O por ciclo.

**Testes a introduzir:** SC04; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F09, F14. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Uma passagem por scope/ciclo no roteiro; zero transação de update idêntico; mudança externa/outbox/crash convergem; idle e retorno ao foco não duplicam workers.

**Métricas para avaliação:** M09, M12, M15; usar definições e gates deste plano.

**Riscos e restrições:** Não remover verificação de segurança nem antecipar extração generativa ao receber nova mensagem.

<a id="d05"></a>

### D05 Histórico de contexto no SQL e contagem agregada

**Domínio:** Dados e inicialização · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-28.

**Dependências:** H04, H05, H07, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** COUNT de user messages, consulta de janela elegível, lookup direto de anchors/checkpoints e projeções separadas do histórico durável.

**Testes a introduzir:** SC10, SC21, SC27, SC35; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F06, F07, F08, F10, F11, F12, F17, F18, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Contexto capturado pela fixture é semanticamente equivalente à política; incoming contado uma vez; anchor antigo recuperado/ausente falha tipada; histórico excluído cresce sem materialização proporcional no turno.

**Métricas para avaliação:** M03, M09, M12, M13; usar definições e gates deste plano.

**Riscos e restrições:** take fixo pode perder contexto/âncora. Compaction/revisions/empates precisam ser parte do oracle.

<a id="u01"></a>

### U01 Fundos estáticos e remoção de previews

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-01, PERF-02.

**Dependências:** H04, H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Presets estáticos como caminho padrão, migração de escolha legada sem render shader; remover preview de fundo/catalog/reading, manter controles. Animação residual só após budget medido explícito.

**Testes a introduzir:** SC05, SC06, SC31; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F10, F13, F16, F17. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Zero canvas/RAF decorativo no modo estático e zero preview de fundo; aplicar/cancelar, foco e reduced motion corretos. Benchmark compara mesma janela em visible/hidden/restore. Temas/ícones fora do escopo preservados.

**Métricas para avaliação:** M02, M03, M06, M12; usar definições e gates deste plano.

**Riscos e restrições:** Speed/opacity não são budget. Gate de CPU ≤2% é apenas hipótese inicial a calibrar no hardware, nunca garantia universal.

<a id="u02"></a>

### U02 Estado de gerações compartilhado e polling adaptativo

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-07.

**Dependências:** H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Eventos compartilhados, guard empty/hidden, igualdade de conjuntos antes do setState e reconciliação ao foco/reconnect.

**Testes a introduzir:** SC07, SC28, SC31; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F10, F12, F13, F14, F16, F17, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Zero chamada com lista vazia; sem novo render para conjunto estável; listeners/subscriptions não duplicam por troca de rota; recovery de evento perdido e erro persistido continuam visíveis.

**Métricas para avaliação:** M06, M09, M11, M12; usar definições e gates deste plano.

**Riscos e restrições:** Pausa em hidden não pode cancelar trabalho backend; definir quais atualizações UI reconcilia ao voltar.

<a id="u03"></a>

### U03 Monaco lazy e prefetch escalonado

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-08, PERF-10.

**Dependências:** H04, H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Lazy import/mount editor e modelos no primeiro uso; prefetch por intenção/orçamento; suspender layout observer invisível e política de retenção.

**Testes a introduzir:** SC08, SC31; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F10, F13, F16, F17. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Nenhuma instância/modelo de editor antes do uso; após abrir/fechar/voltar mantém arquivo/undo/scroll sem listeners extras; CPU startup e primeira navegação avaliados juntas.

**Métricas para avaliação:** M01, M03, M06, M11, M12; usar definições e gates deste plano.

**Riscos e restrições:** Não esconder regressão apenas deslocando parse para primeiro clique; cuidado com lifecycle React e workers.

<a id="u04"></a>

### U04 Lifecycle e descarte seguro de guests do browser

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada no perfil local; gates específicos pendentes

**Origem:** PERF-09.

**Dependências:** H04, H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Montar aba ativa primeiro, limite explícito de guests inativos, suspensão/descarte e estado restaurável. Proteger formulário/download/trabalho ativo conforme política.

**Testes a introduzir:** SC09, SC31; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F10, F13, F16. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Contagem de guests dentro orçamento elegível e páginas locais param quando descartadas; restauro correto; aba com trabalho não some silenciosamente; fechar app limpa processos.

**Métricas para avaliação:** M03, M10, M11, M12; usar definições e gates deste plano.

**Riscos e restrições:** Página oculta não significa suspensa. Gate de renderer não mede CPU de páginas externas reais.

<a id="u05"></a>

### U05 Snapshots no flush e cache por revisão de tool

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-18.

**Dependências:** H02, H05, H06, H07, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Derivação cara ocorre no flush; status/erro JSON cacheado por output revision, partes finalizadas estáveis e sem reconstrução por token.

**Testes a introduzir:** SC10, SC11, SC18; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F10, F12, F17, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Burst de 10k events não faz 10k snapshots caros; tool finalizado só reparseia se output muda; texto/erro/final/ordem iguais ao oracle e último flush garantido no terminal.

**Métricas para avaliação:** M03, M05, M06, M12; usar definições e gates deste plano.

**Riscos e restrições:** Coalescer visual não deve descartar evento semântico ou incrementar cursor antes do estado aplicado.

<a id="u06"></a>

### U06 Parser incremental de reasoning inline

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-19.

**Dependências:** H02, H05, H07, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** State machine com lookbehind limitado e segmentos, testes de todas fronteiras e structured reasoning. Evitar scan do prefixo já processado.

**Testes a introduzir:** SC12; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Todo particionamento relevante de think/UTF-8 mantém saída; após fechar think não reprocessa prefixo; contagem de caracteres visitados linear ao input, confirmada por escala e tempo diagnóstico.

**Métricas para avaliação:** M03, M06, M12; usar definições e gates deste plano.

**Riscos e restrições:** Não trocar compatibilidade textual por regex rápida; texto literal e tags incompletas precisam política explícita.

<a id="u07"></a>

### U07 Markdown por blocos e metadados de tool estáveis

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-20.

**Dependências:** H02, H05, H07, U05, U06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Cache de blocos completos por identidade/revisão e região ativa bounded; evitar stringify de inputs estáveis em cada render.

**Testes a introduzir:** SC11, SC12; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Fences/listas/tabelas/links atravessando chunks renderizam final equivalente; prefixo finalizado não reparseia a cada newline; seleção/cópia e erro de tool preservados.

**Métricas para avaliação:** M03, M05, M06, M12; usar definições e gates deste plano.

**Riscos e restrições:** Parser incremental parcial pode mudar Markdown retroativamente; oracle/render snapshots com regras documentadas, sem aceitar diferenças silenciosas.

<a id="u08"></a>

### U08 Histórico paginado e estado de stream/filhos limitado

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-21, PERF-22.

**Dependências:** H04, H05, H07, D05, A03, U05, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Viewport window, cursor history, cache por message revision; detalhes de tool/filhos lazy e janela UI referenciando journal. Handover provisório→durável por identity.

**Testes a introduzir:** SC13, SC17, SC20, SC21, SC27, SC31, SC38; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F04, F07, F08, F10, F11, F12, F13, F16, F18, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** DOM/dados residentes dentro limites do perfil com 10k mensagens e stream/time longo HTTP/ACP; contabilizar transcript, texto, tools, filhos, detalhes e handover por conversa/global; buscar/rolar/reabrir preserva seleção/posição/checkpoints; detalhe durável não é truncado; handover/replay sem duplicação.

**Métricas para avaliação:** M03, M05, M06, M11, M12; usar definições e gates deste plano.

**Riscos e restrições:** Dependência de cursor durável; não trocar memória de UI por perda de histórico/model context. Acessibilidade e busca exigem testes próprios.

<a id="u09"></a>

### U09 Flush de progresso de tasks e cleanup de observadores

**Domínio:** Frontend e experiência · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-23.

**Dependências:** H05, H06, H07, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Reducer semântico/flush visual por task, subscription única compartilhada e detalhes de progresso limitados.

**Testes a introduzir:** SC28, SC31, SC36; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F10, F12, F13, F16, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Dois observadores compartilham transporte, último estado/terminal corretos, flush visual coalescido; unmount e troca de task zeram recursos; task continua se usuário só fecha observador.

**Métricas para avaliação:** M05, M06, M11, M12; usar definições e gates deste plano.

**Riscos e restrições:** React batching não prova cadence por frame; verificar trace real e API de cancel separada do unmount.

<a id="a01"></a>

### A01 Admissão por desktop/time/provider sem deadlock

**Domínio:** Agentes e durabilidade · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-13.

**Dependências:** H05, H06, H07, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Leases de trabalho executável, fila cancelável/justa, limites de filhos/recursos e estado suspenso durável. Coordenação mantém caminho de progresso independente.

**Testes a introduzir:** SC13, SC14, SC15, SC22, SC36, SC37; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F03, F04, F07, F10, F11, F14, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Running ≤ caps em 1/4/16/40 e dois times; mínimo suportado completa pai→filho→ask_parent; cancel/grant tem fence e não duplica lease; fila cheia produz erro tipado ou espera cancelável; nenhum novo dispatch de filho após fence de cancelamento aceito; efeitos já em voo reconciliados.

**Métricas para avaliação:** M07, M08, M10, M12; usar definições e gates deste plano.

**Riscos e restrições:** Não manter slot do pai suspenso nem liberar tool em voo ficticiamente. Retry/restart reconciliam leases, não ressuscitam epoch antigo.

<a id="a02"></a>

### A02 Canal de eventos limitado e produtor aguardando capacidade

**Domínio:** Agentes e durabilidade · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-14.

**Dependências:** H05, H06, H07, A01, A04, A03, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Fila por bytes/estágio/global, await cancelável do produtor e coalescência compatível; observadores desacoplados via journal/replay conforme contrato.

**Testes a introduzir:** SC13, SC18, SC19, SC22; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F04, F07, F11, F12, F14. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Pausar consumidor não deixa drivers drenarem ilimitadamente; preservar semânticos e ordem; cancel desbloqueia produtores e joiners. Caso consumidor+writer lentos é obrigatório, não apenas testes separados.

**Métricas para avaliação:** M03, M05, M08, M12; usar definições e gates deste plano.

**Riscos e restrições:** Evento terminal/cancelamento precisa progresso sem depender da fila que deve liberar. Storage/buffer não podem ser sem teto em outra camada.

<a id="a03"></a>

### A03 Replay durável paginado e handoff live/restart

**Domínio:** Agentes e durabilidade · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-16.

**Dependências:** H05, H06, H07, A04, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Journal único como autoridade; cursor epoch/sequence/partIndex ou lote indivisível validado, com streamKey e source ranges/offsets de deltas provisórios preservados ao coalescer; janela RAM bounded por run/global; handoff replay→live sem lacunas.

**Testes a introduzir:** SC18, SC20, SC21, SC27, SC35; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F06, F07, F08, F10, F11, F12, F18, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Reconexão em batch/commit/final aplica cada evento semântico uma vez e reconcilia deltas agrupados por source range, sem duplicar A nem perder B no caso A→commit(A+B); nenhum rerun para reconstruir UI; confirmed prefix e único terminal; gap/epoch inválido explícitos; RAM não cresce com duração total do run.

**Métricas para avaliação:** M03, M05, M08, M09, M12; usar definições e gates deste plano.

**Riscos e restrições:** Não prometer replay de progresso nunca confirmado. Referências de iteradores/snapshots antigos também precisam liberação.

<a id="a04"></a>

### A04 Journal com budget total, flush e falhas de storage

**Domínio:** Agentes e durabilidade · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-17.

**Dependências:** H05, H06, H07, A01, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Budget inclui pending/inflight/lotes/closures; batching e spool limitado se necessário; estado provisional/durable e erro final propagado. Instrumentar fila SQLite compartilhada.

**Testes a introduzir:** SC10, SC18, SC19, SC21, SC22; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F04, F10, F11, F12, F14, F17, F18. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** 2.000 tool results com writer bloqueado respeitam teto total; texto não volta a rajadas por await por token indiscriminado; falha de commit nunca vira sucesso; disk-full/cancel encerram dentro deadline com estado de durabilidade correto.

**Métricas para avaliação:** M03, M04, M05, M08, M09, M12; usar definições e gates deste plano.

**Riscos e restrições:** Fila durável também tem quota e política de overflow; serialização SQLite não deve ser removida para simular ganho. Oversize requer referência ou erro explícito.

<a id="a05"></a>

### A05 Estado de time normalizado e validação compartilhada

**Domínio:** Agentes e durabilidade · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-15, PERF-29.

**Dependências:** H04, H05, H06, H07, A01, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Plano versionado separado de estado/resultados por worker, updates CAS/atômicos e migração; validação estrutural por versão/invalidação; receipts por eventos com recovery.

**Testes a introduzir:** SC13, SC16, SC17, SC21, SC35; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F02, F04, F06, F07, F08, F10, F11, F12, F18, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Queries/targets O(W), não O(W²); update de um worker não reserializa payload dos demais; revoke em corrida bloqueia próxima ação; dois updates não perdem dados; plano legado/restart recuperáveis.

**Métricas para avaliação:** M08, M09, M12, M13; usar definições e gates deste plano.

**Riscos e restrições:** Cache precisa invalidar owner/grants/target/model e revalidar execução; reduzir custo não pode relaxar autorização.

<a id="a06"></a>

### A06 Budget agregado de diálogo e contexto com proveniência

**Domínio:** Agentes e durabilidade · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-29.

**Dependências:** H05, H07, D05, A01, A05, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Pares/perguntas duráveis referenciados, contexto pertinente incremental e teto agregado por time; política explícita ao exceder; resumo determinístico/roteirizado em testes.

**Testes a introduzir:** SC14, SC17, SC21, SC22; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F02, F04, F08, F10, F11, F12, F14, F18, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Quantidade de perguntas por time e bytes reconstruídos ficam no limite configurado; resposta necessária presente no prompt; perguntas/receipts canceladas não reaparecem; não introduzir chamada LLM extra implícita.

**Métricas para avaliação:** M03, M07, M08, M09, M12, M13; usar definições e gates deste plano.

**Riscos e restrições:** Janela local não pode perder dependência sem informar; usage da fixture é sintético e não mede custo faturado.

<a id="p01"></a>

### P01 Warm-up econômico e pool global limitado

**Domínio:** ACP e processos · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-24.

**Dependências:** H03, H05, H06, A01, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Sessão criada no envio como padrão econômico; warm explícito com intenção/orçamento, standby especulativo desabilitado; TTL/reuse/fingerprint por identidade e credencial.

**Testes a introduzir:** SC23, SC31, SC37; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F03, F04, F10, F13, F14, F16, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Chat idle zero spawn no modo econômico; init concorrente reusa; pool dentro cap; switch/close expira idle sem interromper prompt ativo. Medir primeira resposta/reuse para explicitar tradeoff.

**Métricas para avaliação:** M03, M04, M07, M10, M12; usar definições e gates deste plano.

**Riscos e restrições:** Heartbeat de UI não deve manter processo inútil indefinidamente; não reusar sessão de credencial/escopo errado.

<a id="p02"></a>

### P02 stderr bounded e logging incremental

**Domínio:** ACP e processos · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-25.

**Dependências:** H03, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Ring buffer em bytes/linhas, discard counter, log rate limit/incremental e spool rotacionado bounded quando necessário.

**Testes a introduzir:** SC25; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F04, F05, F19. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Stderr contínuo atinge platô por conexão; últimas linhas corretas e UTF-8 íntegro; segundo turno não reloga lifetime; provider ainda consegue finalizar stdin/stdout.

**Métricas para avaliação:** M03, M08, M10, M12; usar definições e gates deste plano.

**Riscos e restrições:** Truncar sem indicar bytes descartados prejudica diagnóstico; guardar dados sintéticos e redação sempre ativa.

<a id="p03"></a>

### P03 Saída real, escalada exclusiva e teardown aguardado

**Domínio:** ACP e processos · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-26.

**Dependências:** H03, H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Ownership até exit confirmado, grace/TERM/KILL por sessão, descendants/Windows Job Object e shutdown com await; erro de cleanup propagado.

**Testes a introduzir:** SC22, SC26, SC31; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F02, F04, F05, F10, F11, F13, F14, F16. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Cooperativo/resistente/wrapper/neto/spawn fail terminam; sentinela alheia sobrevive; PID startTime evita reuso perigoso; nenhum retorno de cleanup baseado só em killed=true.

**Métricas para avaliação:** M10, M12, M14; usar definições e gates deste plano.

**Riscos e restrições:** Sinais e groups variam por OS; não usar kill por nome nem afetar outro chat. Falha de cleanup bloqueia lane.

<a id="p04"></a>

### P04 Retry/fallback com orçamento e cancelamento

**Domínio:** ACP e processos · **Estado:** Implementada e validada no perfil local; gates específicos pendentes

**Origem:** PERF-27.

**Dependências:** H03, H05, H06, P01, P03, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Deadline total/tentativas por operação, erro recuperável vs terminal, circuit/backoff por config revision e cancel de espera; registrar tentativa sem conteúdo sensível.

**Testes a introduzir:** SC24, SC37; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F03, F04, F14, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Falhas intermitentes recuperam dentro orçamento; indisponibilidade não gera storm/standby; credencial/config nova invalida circuito legítimo; cancel não deixa subprocesso nem efeito repetido.

**Métricas para avaliação:** M04, M07, M10, M12; usar definições e gates deste plano.

**Riscos e restrições:** Não remover retry necessário; deadline de setup distinto de prompt silencioso e de pausa aguardando usuário.

<a id="n01"></a>

### N01 Watcher com escopo, ignores e coalescência

**Domínio:** Desktop e recursos · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-11.

**Dependências:** H04, H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Aplicar root/pattern/ignores antes de recursão, dedup roots/eventos e budget por burst; opt-in para diretórios ignorados.

**Testes a introduzir:** SC29, SC31; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F10, F13, F14, F16. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Fixture dependency tree não adiciona watchers/trabalho downstream indevido; evento relevante e rename/delete corretos; fechar contexto libera handles; symlink fora do root respeita fronteira.

**Métricas para avaliação:** M03, M11, M12, M15; usar definições e gates deste plano.

**Riscos e restrições:** Mudanças de ignore não podem ocultar arquivo explicitamente solicitado; evitar timer de debounce que perde último evento.

<a id="n02"></a>

### N02 Captura de histórico com orçamento por superfície

**Domínio:** Desktop e recursos · **Estado:** Implementada e validada nas camadas locais declaradas

**Origem:** PERF-12.

**Dependências:** H04, H05, H06, H08. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Seleção de fonte/resolução/intervalo por mudança e consentimento; reduzir enumeração/thumbnails; adapter fixture e gate nativo separado.

**Testes a introduzir:** SC30; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F14, F15. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Sem gate zero capture; busy guard sem overlap; mesma evidência útil com menos trabalho; janela OS fixture prova pixels/AX na plataforma suportada. Sem permissão é unsupported bloqueante para esse gate.

**Métricas para avaliação:** M02, M03, M12, M15; usar definições e gates deste plano.

**Riscos e restrições:** Não declarar E2E nativo a partir do stub nem pedir permissões interativas no CI; qualidade da evidência precisa ser verificada.

<a id="r01"></a>

### R01 Aceitação integrada e matriz de plataformas

**Domínio:** Validação e nova análise · **Estado:** Implementada e validada no perfil local; gates específicos pendentes

**Origem:** Transversal; nenhum defeito novo presumido.

**Dependências:** H08, D01, D02, D03, D04, D05, U01, U02, U03, U04, U05, U06, U07, U08, U09, A01, A02, A03, A04, A05, A06, P01, P02, P03, P04, N01, N02. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Execuções por revisão/bundle com matriz determinística e performance separadas; prova SQLite/UI/efeitos, migrations/restart e cleanup de todos cenários; rollout por domínio com rollback de comportamento documentado.

**Testes a introduzir:** SC01, SC02, SC03, SC04, SC05, SC06, SC07, SC08, SC09, SC10, SC11, SC12, SC13, SC14, SC15, SC16, SC17, SC18, SC19, SC20, SC21, SC22, SC23, SC24, SC25, SC26, SC27, SC28, SC29, SC30, SC31, SC32, SC33, SC34, SC35, SC36, SC37, SC38; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F03, F04, F05, F06, F07, F08, F09, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Todos cenários obrigatórios do perfil/plataforma presentes e aprovados; zero erro/skip oculto, sem regredir qualidade/integridade/segurança; thresholds congelados antes do candidato; resultados não comparáveis ficam inconclusivos.

**Métricas para avaliação:** M01, M02, M03, M04, M05, M06, M07, M08, M09, M10, M11, M12, M13, M14, M15, M16; usar definições e gates deste plano.

**Riscos e restrições:** macOS atual não comprova Linux/Windows; gates nativos/GPU exigem hardware/permissões e plano de suporte declarado.

<a id="r02"></a>

### R02 Nova rodada de análise por workload e gargalo residual

**Domínio:** Validação e nova análise · **Estado:** Rodada local concluída; custos residuais e gates não aprovados registrados

**Origem:** Transversal; nenhum defeito novo presumido.

**Dependências:** R01. Tasks de produto também exigem baseline/gates H08 antes da mudança medida.

**Entrega:** Relatório antes/depois por task/PERF, perfis de CPU/alloc/I/O/SQLite/render nos cenários dominantes, exploração de router/agência/hooks e interação de limites. Revisão crítica independente e atualização de riscos.

**Testes a introduzir:** SC01, SC05, SC10, SC13, SC15, SC18, SC19, SC21, SC27, SC31, SC32, SC36, SC37, SC38; cada cenário é detalhado na matriz de testes e deve existir como spec/parametrização com esse ID.

**Fixtures necessárias:** F01, F02, F03, F04, F06, F07, F08, F10, F11, F12, F13, F14, F16, F17, F18, F19, F20. São pré-requisitos do aceite; não depender de provider verdadeiro para completar o caso.

**Critérios de aceitação:** Nenhum PERF fechado só por teste verde; cada fechamento liga causa corrigida, métrica e prova semântica. Explicar custo residual e deslocamentos entre camadas. Novos achados têm reprodução/fixture/teste antes de entrar como defeito confirmado.

**Métricas para avaliação:** M01, M02, M03, M04, M05, M06, M07, M08, M09, M10, M11, M12, M13, M14, M15, M16; usar definições e gates deste plano.

**Riscos e restrições:** Stubs não validam inteligência, internet, auth ou billing de provider; nenhuma chamada externa é exigida para concluir este harness.

## Matriz de testes a introduzir

Cada SC corresponde a uma spec nomeada e aos casos parametrizados indicados, com IDs nos relatórios. Não significa apenas uma asserção. O manifesto expande scenarioId + variant + taskId + assertionIds: durante a implementação de uma task, rodam os casos e invariantes de seu domínio e dependências já entregues; invariantes de correções ainda pendentes ficam explicitamente fail/pending, sem serem contados como pass global do SC. R01 exige o conjunto completo obrigatório, sem máscaras ou exclusões. Isso permite construir A03 antes de A02 sem alegar que todo pipeline já tem backpressure, e medir baseline antes de corrigir os defeitos. Todas as linhas têm fixtures associadas e oráculo de correção. Para L2, ação principal começa na UI; setup de volume pode usar factory antes do launch e APIs reais depois. Não alterar estado React por evaluate para simular sucesso.

| ID | Teste e percurso | Fixtures | Oráculo e validação |
| --- | --- | --- | --- |
| SC01 Startup fresh/representativo | packaged: spawn→migrations→seeds→skills→ready→Projects | F06, F17, F18 | todos pacotes válidos, readiness correta; tempo/CPU/SQL/I/O por fase; sem endpoint real |
| SC02 Reabertura incremental e recuperação de pacote | packaged: fechar→reabrir; alterar/remover pacote→reabrir | F06, F18 | segunda abertura evita varredura de conteúdo global; mudanças/corrupção reparadas sem publicação parcial |
| SC03 Catálogo e scope | UI→tRPC real→SQL→UI | F06, F07 | projeto recebe apenas recursos permitidos; metadados sem content desnecessário; query/rows/bytes limitados |
| SC04 Memórias e retorno de idle | backend real e packaged em casos de foco | F09, F14 | uma reconciliação por scope/ciclo; noop não escreve; mudanças externas convergem |
| SC05 Idle visível/oculto/restaurado | packaged headed com hardware gráfico | F16, F17 | modo estático sem RAF/contexto decorativo; coletar CPU/footprint/frames com janela fixa |
| SC06 Configuração de fundos sem previews | UI real de aparência | F16 | nenhum preview de fundo; escolher/aplicar/cancelar e acessibilidade corretos; outros previews fora do escopo intactos |
| SC07 Polling e subscriptions ociosas | UI vazia/oculta→retorno ao foco | F14, F17 | zero consulta vazia; estado estável não renderiza; reconciliação retoma sem listeners duplicados |
| SC08 Editor lazy e navegação/prefetch | UI conversas→editor→rotas→voltar | F10, F17 | Monaco ausente até uso; arquivo/undo/scroll preservados; parse/startup e primeira navegação medidos |
| SC09 Abas e descarte do browser | UI→guests reais loopback→restauração | F13 | limite de guests e atividade; formulário/download preservados conforme política; nenhum guest órfão |
| SC10 Agente HTTP com tools e dois turnos | UI→tRPC→SDK/mapper real→HTTP fixture→tools→SQLite→UI | F01, F10, F17 | texto/tools/efeitos finais idênticos ao roteiro; request/config corretos; terminal durável |
| SC11 Burst de tools e outputs grandes | mesmo percurso real com payload grande | F01, F19 | parsing por revisão/flush e memória limitada; erro/status/texto sem divergência; payload oversize explícito |
| SC12 Think/Markdown e fragmentação | unit por todas fronteiras + packaged ponta a ponta | F01, F19 | texto e reasoning finais iguais ao oráculo; escala e UI responsiva sem omitir semântica |
| SC13 Fanout 1/4/16/40 | UI líder→tools reais→filhos→provider fixture→UI | F02, F07 | executores running dentro dos caps; filhos previstos, receipts e final exatos; nenhum sucesso silencioso por rejeição |
| SC14 Capacidade mínima e dependências aninhadas | pai join→filho ask_parent→pai responde→retoma | F02, F14 | termina sem deadlock com menor configuração suportada; lease de coordenação não bloqueado; sem tool em voo contabilizada como livre |
| SC15 Dois times/projetos e justiça | UI cria dois runs simultâneos e nested fanout | F02, F07, F14 | ambos progridem dentro de slots/quotas; cancel de um não afeta outro; zero starvation no roteiro finito |
| SC16 Validação ACP e revogação concorrente | time real→receipt; revoke por API no safe point | F02, F04, F07 | queries reais/targets visitados O(W); revoke impede próxima ação; CAS sem update perdido |
| SC17 Diálogo e plano com resultados acumulados | líder↔workers por UI/journal reais | F02, F08, F19 | budget agregado e contexto pertinente; bytes de update não dependem dos resultados de outros workers; pergunta desbloqueia uma vez |
| SC18 Consumidor lento/desconectado | produção real de eventos→pausa leitura→reconectar | F02, F12 | backlog global e por estágio limitado; sem gaps/dobragem no confirmado; cancelar acorda produtores |
| SC19 Journal/SQLite lento ou quebrado | UI gera→writer bloqueia→flush/erro→UI | F01, F11, F14 | limite inclui pending/inflight/closures; não sucesso antes commit; falha e cancel visíveis sem hang |
| SC20 Replay/live e cursor intralote | UI recebe parcial→reconecta por cursor→final | F01, F12 | cada evento semântico aplicado uma vez; deltas reconciliados por intervalo/revisão/offset: UI viu A, commit A+B e reconnect rende AB exatamente; watermark só confirmado; batch parcial não é pulado; epoch inválido/gap explícito |
| SC21 Crash/restart e efeito incerto | mesmo DB temporário, queda em seis pontos de aceite/efeito/commit/ACK | F10, F11, F12, F18 | sem rerun oculto para reconstruir UI; efeito incerto exige reconciliação; idempotência e único terminal preservados |
| SC22 Cancelamento nas corridas de admissão e I/O | queued/granted/running/waiting_parent/writer bloqueado | F02, F04, F11, F14 | cancel solicitado/aceito/observado registrados; depois do fence aceito nenhum novo dispatch/grant/efeito; efeito já linearizado pode terminar e precisa receipt/reconciliação; lease único e liberado; prefixo durável íntegro; UI informa quando terminal não foi persistido |
| SC23 ACP idle/warm/reuse/TTL | abrir chat sem prompt→enviar→alternar→fechar | F04, F14 | econômico zero spawn antes envio; pool limitado/reuso válido; idle libera; ativo não morre por TTL |
| SC24 ACP retry/fallback e perguntas | handshake/prompt falho→retry/fallback/cancel/resposta humana fixture | F03, F04, F14 | tentativas/tempo dentro política; nada de standby storm; request/resposta correlacionados; zero efeito duplicado |
| SC25 stderr contínuo e dois turnos | ACP escreve volume conhecido enquanto recebe stdin | F04, F05, F19 | retained/log bytes no teto; descarte contado; últimas linhas/UTF-8 corretos; não relogar lifetime inteiro |
| SC26 Encerramento resistente e descendentes | fechar/cancel/shutdown→TERM→grace→escalada exclusiva | F05, F14 | exit real confirmado para árvore possuída; processo sentinela vivo; watchdog limpa mesmo falha do app |
| SC27 Histórico longo e viewport/contexto | UI abre/rola/busca→envia/resume→SQL→fixture | F01, F08, F19 | DOM e materialização limitados; âncoras/contexto/seleção/ordem/checkpoints corretos |
| SC28 Tasks e múltiplos observadores | UI task→executor/journal→dois observadores→unmount | F01, F12, F20 | subscription compartilhada, flush visual bounded e terminal durável; sem listeners ao sair |
| SC29 Watcher burst e árvore grande | criar watcher real→eventos/ignores→UI/tools | F10, F14 | escopo aplicado antes da recursão; evento relevante presente; dependências ignoradas não drenam CPU; opt-in funciona |
| SC30 Captura consentida e guardas nativas | contrato adapter + captura OS em tier consentido | F15, F14 | zero captura sem gate; custo por superfície e resolução; native fixture prova pixels/AX; unsupported não vira pass |
| SC31 Navegação e lifecycle repetidos | Projects/Work/Harness/Console via rotas atuais→repetir | F10, F13, F16 | posição/edição/session preservados; listeners/guests/workers/editor não crescem por ciclo |
| SC32 Soak com carga reproduzível | 10/30/60 min ciclos por run manifest exclusivo | F01, F02, F04, F11, F12, F14 | cobertura mínima de ações obrigatória; budget/retained trend/handles/requests e cleanup; sem app/provider existente |
| SC33 Isolamento e egress negativos | tentativa controlada de endereço externo, credencial, arquivo e filho | F05, F17 | deny de todas superfícies incluindo subprocesso; secret de sentinela não é lido/transmitido; falha do job e cleanup |
| SC34 Harness falha de forma verificável | setup/protocolo/metric absent/missing baseline/sampler fail | F03, F17, F18 | nenhum falso verde; setup fail distinto regressão; required skip/unsupported/inconclusivo bloqueiam gate correspondente |
| SC35 Migrações e reentrada | packaged boot de cada schema suportado→reboot | F06, F07, F08, F18 | índices/novo estado preservam dados, ownership/replay; migração idempotente; schema inválido falha claramente |
| SC36 Agência e workflows reais | UI workflow multi-step→tools→condições→persistência→UI | F01, F10, F20 | todos executores obedecem admission/cancel/budget; ordem/efeitos exatamente uma vez conforme contrato |
| SC37 Router e múltiplos engines candidatos | UI→Router/configuração real→candidatos/fallback/síntese | F01, F03, F04, F20 | engines corretos, sem bypass de limites; sequência/usage sintético/final corretos; sem fallback externo implícito |
| SC38 Retenção live de time e handover em HTTP/ACP | UI executa time longo com muitos filhos; conclui/reconecta/handover; abre detalhe antigo e fecha views | F01, F02, F04, F08, F12, F19 | orçamento UI 8 MiB por conversa/32 MiB global inclui cópias pending/confirmed/handover/details; histórico durável completo; heap settle e cleanup sem cardinalidade crescente |

## Sequência de entrega e dependências

### Onda 0 preparar prova antes de corrigir

H01 estabelece isolamento; H02/H03/H04 constroem fixtures/protocolos/datasets em paralelo; H05 fecha uma fatia de geração HTTP e ACP pelo produto real. H06 instrumenta e H07 congela semântica/cursor/budgets. H08 torna a execução reproduzível e registra a baseline com gates explícitos. Capturar baseline não exige que o produto anterior passe nos invariantes novos: defeitos conhecidos têm resultados fail/reproduced registrados como evidência, sem serem contados como aprovação. Isolamento, validade da fixture, smoke mínimo e coleta confiável precisam passar; a task de correção só fecha quando seu aceite novo passar. Primeiro verificar isolamento, cleanup e request fora do roteiro: não ligar carga/soak em app/provider pessoal.

Não exigir todos os modos de fault injection para o primeiro smoke; entregar a infraestrutura mínima e evoluir cada família junto da task que precisa dela. Antes do aceite final do domínio, todas as variações obrigatórias vinculadas devem existir e rodar. H08 não representa um “framework genérico pronto para sempre”: o schema/gates devem suportar a expansão sem mascarar cobertura ausente.

### Onda 1 reduzir idle e startup

U01, D01 e preparo D02/D03 podem avançar por domínio sem esperar otimização de streams. D04/U02/U03 entram com suas fixtures de idle/rotas. Executar SC01–08 conforme cada entrega, medindo também primeira navegação e correção de seleção/ownership. Migração sintética e reboot fazem parte da task, não ficam para release.

### Onda 2 conter amplificação de execução

A01 e A04 são desenvolvidos coordenadamente com H07: admissão e backpressure não podem introduzir deadlock. A02 depende do controle de execução; A03 depende da durabilidade do journal. A05 pode preparar schema/estado após contratos, mas só fecha com revogação/concorrência/restart. P01–P04 integram o mesmo orçamento/ownership e fixtures de lifecycle. Rodar cada caso e um combinado consumidor+writer lentos antes de ativar limites por padrão.

### Onda 3 reduzir custo por evento e retenção

U05/U06 e D05 podem avançar após seus contratos; U07 usa as revisões estáveis; U08 integra D05+A03 e não deve preceder cursor durável. U09 exercita tasks/workflows. A06 depende de contexto/estado/admission. U04/N01/N02 seguem seus gates de recurso/plataforma. Verificar que o custo não foi deslocado de RAM para disco sem quota, de startup para clique lento ou de GPU para CPU.

### Onda 4 aceite integrado e nova análise

R01 executa cenários compostos e perfis/plataformas previstos. R02 confronta o inventário anterior, mede gargalos residuais e decide novo backlog com reprodução. As suites pertinentes rodam durante cada onda; R01 é a integração final, não o primeiro momento em que se testa junto.

## Lanes de CI e execução

| Lane proposta | Frequência proposta | Cobertura mínima | Gate |
| --- | --- | --- | --- |
| Contract | Toda mudança pertinente | Schema/oracle/fixtures, parsers, scheduler, quotas, sinais e negativos | Determinístico; nenhuma rede externa |
| Integration-filedb | Toda mudança backend/runtime | Migrations, scope, transações, locks, leases, cursor e recovery | DB em arquivo e serviços reais; zero estado real |
| Packaged-smoke | PR que altera caminhos cobertos | Startup small, chat HTTP, ACP, tool, subagente, cancel/replay, fundos e cleanup | App/bundle da revisão; nenhum service-stub de UI |
| Packaged-matrix | Antes de fechar domínio e release | SC aplicáveis com dados representativos e falhas | Oráculo UI+SQLite+effects e budgets/invariantes |
| Perf-reference | Runner dedicado antes/depois e release | Startup/idle/streams/teams/history/guests por workload fixo | Comparação estatística compatível; incerteza explícita |
| Soak | Execução planejada no CI dedicado | 10/30/60 min com contador de ações obrigatórias | Sem crescimento ilimitado, backlog/leaks/orphans; evidência de cobertura |
| Native-platform | Plataforma/permissões necessárias | Captura, PTY, guests, descendant cleanup | Unsupported/skip não aprovam suporte nativo |

Essas frequências descrevem a configuração futura do CI; não criam automações ou agendamentos nesta etapa. Corrigir rotas/locators atuais e usar IDs fixture; não reutilizar `LLM Compression`, portas fixas ou servidor já aberto. Retry de infra deve preservar primeira tentativa e causa; um teste que passou só após retry continua identificado para triagem, não some do relatório.

Comandos de conveniência a introduzir em H08 (nomes propostos, ainda inexistentes):

```text
bun run test:desktop-contract
bun run test:desktop-integration -- --profile=small
bun run test:desktop-e2e -- --profile=representative --scenario=SC13
bun run test:desktop-perf -- --baseline=<manifest> --candidate=<manifest>
bun run test:desktop-soak -- --profile=representative --duration=30m
```

Todos passam pelo runner/supervisor com timeout/RSS/process/bytes e isolamento; `test:bounded` atual é um guardrail complementar, não garantia completa para detached/Windows. O relatório deve listar schema, cenário, seed, fixture hashes, app revision/bundle hash e status de cada cenário exigido. Não calcular “todos passaram” a partir de uma lista vazia.

## Artefatos exigidos por execução

- Manifesto versionado com perfil, capacidades do runner e limites efetivos; build/hash/diff, versões e condições de comparação.
- Métricas brutas com unidade, relógio, IDs e status de coleta; summary sem transformar ausência em zero.
- Oracle esperado versus aplicado: hashes/sequência semântica, effects ledger e consultas do estado final SQLite/readiness/receipts.
- Network deny log, resource ledger e confirmação de cleanup, incluindo filhos detached e portas/locks; secrets inexistentes/redigidos.
- Traces/samples em janelas diagnósticas, screenshots/DOM de falha e logs bounded. Não guardar dumps pessoais ou log infinito do próprio harness.
- Resultado da comparação de baseline, IC/tolerância e justificativa de pass/fail/inconclusive. Retenção de evidência e quotas são configuradas; testes bem-sucedidos limpam estado temporário, mantendo só relatório necessário.

## Direcionamento da nova rodada de análise

1. **Conferir a validade do experimento.** Bundle e dataset equivalentes, isolamento e coverage SC completos, sampler confiável, efeitos e cursores corretos. Se faltar isso, corrigir harness antes de atribuir regressão ao produto.
2. **Reexecutar cenários anteriores no novo harness.** Startup representativo, idle estático, 40 spawns com cap, pausa de consumidor, journal bloqueado, validação do time, think/tools grandes e processo resistente. Comparar também nominal/pequeno para detectar custo fixo novo.
3. **Inspecionar o gargalo residual por estágio.** Startup: SQL/arquivo/parse; stream: allocation/JSON/Markdown; time: espera de lease/autorização/SQLite; ACP: spawn/pool/stdio/descendants; idle: frames/polling/captura; memória: retainers por owner, backlog e handover.
4. **Combinar falhas e limites.** Dois times/projetos, nested join/ask_parent, retry com writer lento, revogação durante fila, restart entre efeito e resultado e observador reconectando. Testar o menor budget suportado e starvation, não só alto throughput.
5. **Explorar os caminhos ainda não dominantes.** Workflows/agências, System 1/2 quando ativos, Routers com múltiplos candidatos, hooks/agendamentos e tools de arquivo/PTY. Todas as execuções continuam em fixtures; medir se algum caminho contorna admission/replay/budgets. Não presumir que código de execução fechada inativo causa consumo atual.
6. **Comparar plataformas e renderização.** macOS arm64/GPU real primeiro como referência atual; Linux e Windows precisam perfis e testes OS próprios. Headless/software GPU não comprova Metal/oclusão/high-refresh. Perfis não comparáveis não recebem falsa regressão/aprovação.
7. **Fechar com evidência por PERF/task.** Registro: mecanismo antes, mudança, teste/fixture, métrica antes/depois, limite, resultado/IC, compatibilidade e risco residual. Novo defeito exige reprodução e oracle antes de virar item confirmado; não atualizar baseline para encobrir regressão.

O fechamento é redução mensurável de recursos com correção e qualidade preservadas. Não declarar “ventoinhas resolvidas” sem medir consumo prolongado e, se esse objetivo for exigido, temperatura/energia/rotação em ambiente instrumentado. Essa medição física não exige modelo real, mas não é inferível só de CPU/RSS.

## Rastreabilidade de achados para tasks

| Achado da auditoria | Tasks responsáveis | Cenários de teste vinculados |
| --- | --- | --- |
| [PERF-01](lilka-performance-audit-20261021.md#perf-01) | U01 | SC05, SC06, SC31 |
| [PERF-02](lilka-performance-audit-20261021.md#perf-02) | U01 | SC05, SC06, SC31 |
| [PERF-03](lilka-performance-audit-20261021.md#perf-03) | D01 | SC01, SC03, SC35 |
| [PERF-04](lilka-performance-audit-20261021.md#perf-04) | D02 | SC03 |
| [PERF-05](lilka-performance-audit-20261021.md#perf-05) | D03 | SC01, SC02, SC35 |
| [PERF-06](lilka-performance-audit-20261021.md#perf-06) | D04 | SC04 |
| [PERF-07](lilka-performance-audit-20261021.md#perf-07) | U02 | SC07, SC28, SC31 |
| [PERF-08](lilka-performance-audit-20261021.md#perf-08) | U03 | SC08, SC31 |
| [PERF-09](lilka-performance-audit-20261021.md#perf-09) | U04 | SC09, SC31 |
| [PERF-10](lilka-performance-audit-20261021.md#perf-10) | U03 | SC08, SC31 |
| [PERF-11](lilka-performance-audit-20261021.md#perf-11) | N01 | SC29, SC31 |
| [PERF-12](lilka-performance-audit-20261021.md#perf-12) | N02 | SC30 |
| [PERF-13](lilka-performance-audit-20261021.md#perf-13) | A01 | SC13, SC14, SC15, SC22, SC36, SC37 |
| [PERF-14](lilka-performance-audit-20261021.md#perf-14) | A02 | SC13, SC18, SC19, SC22 |
| [PERF-15](lilka-performance-audit-20261021.md#perf-15) | A05 | SC13, SC16, SC17, SC21, SC35 |
| [PERF-16](lilka-performance-audit-20261021.md#perf-16) | A03 | SC18, SC20, SC21, SC27, SC35 |
| [PERF-17](lilka-performance-audit-20261021.md#perf-17) | A04 | SC10, SC18, SC19, SC21, SC22 |
| [PERF-18](lilka-performance-audit-20261021.md#perf-18) | U05 | SC10, SC11, SC18 |
| [PERF-19](lilka-performance-audit-20261021.md#perf-19) | U06 | SC12 |
| [PERF-20](lilka-performance-audit-20261021.md#perf-20) | U07 | SC11, SC12 |
| [PERF-21](lilka-performance-audit-20261021.md#perf-21) | U08 | SC13, SC17, SC20, SC21, SC27, SC31, SC38 |
| [PERF-22](lilka-performance-audit-20261021.md#perf-22) | U08 | SC13, SC17, SC20, SC21, SC27, SC31, SC38 |
| [PERF-23](lilka-performance-audit-20261021.md#perf-23) | U09 | SC28, SC31, SC36 |
| [PERF-24](lilka-performance-audit-20261021.md#perf-24) | P01 | SC23, SC31, SC37 |
| [PERF-25](lilka-performance-audit-20261021.md#perf-25) | P02 | SC25 |
| [PERF-26](lilka-performance-audit-20261021.md#perf-26) | P03 | SC22, SC26, SC31 |
| [PERF-27](lilka-performance-audit-20261021.md#perf-27) | P04 | SC24, SC37 |
| [PERF-28](lilka-performance-audit-20261021.md#perf-28) | D05 | SC10, SC21, SC27, SC35 |
| [PERF-29](lilka-performance-audit-20261021.md#perf-29) | A05, A06 | SC13, SC14, SC16, SC17, SC21, SC22, SC35 |
| [PERF-30](lilka-performance-audit-20261021.md#perf-30) | H01, H05, H06, H08 | SC01, SC05, SC10, SC13, SC18, SC19, SC20, SC23, SC31, SC32, SC33, SC34, SC36, SC37 |

## Critérios de encerramento do plano

Todos os PERF-01–30 têm task e evidência de fechamento ou risco condicionado explicitamente aceito/pendente; todos os cenários exigidos pelo perfil de suporte executaram com fixtures; nenhum gate obrigatório unsupported/inconclusivo/skip é apresentado como pass. E2E packaged cobre os caminhos reais, migrations/compatibilidade e estados de falha/recovery. Performance melhora no alvo sem regredir além do orçamento nos demais cenários; integridade, autorização, isolamento e cleanup são invariantes obrigatórias. Revisão independente confirma resultados e gargalos residuais; relatório final mantém pendências visíveis.

A execução e as evidências atuais estão no [relatório de implementação](lilka-performance-implementation-results-20261021.md) e no [manifesto de status por task](evidence/lilka-performance-implementation-20261021/implementation/implementation-status.json). Os estados “Planejada” acima registram a definição original das tasks; o manifesto é a fonte do estado de execução. Aceite local de contrato, aceite funcional empacotado e aceite estatístico/plataforma continuam distintos.

### Regressões concretas identificadas durante implementação — continuação V14

O inventário estruturado registra PERF-31–PERF-40 sem substituir as evidências de falha. As correções mantêm o domínio e as dependências já definidos:

| Problema | Tasks responsáveis | Aceite adicional obrigatório |
|---|---|---|
| Prefixo canônico após quota e duplicação pós-save (PERF-31/32) | A03,A04,R01 | Somente batches confirmados após writer real encerrar; uma mensagem por identidade; sem redispatch. |
| Discovery ask_parent/submit_result (PERF-33) | A01,A05,A06,H02 | Cap1, grants explícitos, pergunta/outcome/ACK correlacionados; sete requests estritos no fluxo concluído. |
| Recuperação129calls/textDelta (PERF-34/35) | A03,A04,H04 | SQL predecessor e normalizador legado, journal inalterado, idempotência/corrupção e budgets. |
| Perguntas órfãs e orçamento global de diálogo (PERF-36/37) | A06,A02,H04 | Boot real SQLite, RAM8MiB dentro32MiB/1024scopes, SQL64MiB/100k, precharge e ownership até fim real de IO/stream, sem liberação precoce. |
| Interrupção do harness (PERF-38) | H01,H05,R01 | SIGINT/SIGTERM cooperativos, fixtures aguardadas, status cancelled e zero owned restantes, sentinel externo preservado. |
| Quota convertida em nova inferência (PERF-39) | A01,A02,A06,H02 | SDK/Router/fallback interrompem por erro local original; fixture comprova uma chamada e zero retry. |
| Receipts inline órfãos após SIGKILL (PERF-40) | A05,A06,H04,R01 | Ambas cópias terminais e correlacionadas, outcomes existentes preservados, IDs/grants/topologia imutáveis; nenhum modelo/ferramenta reexecutado. |

Esses aceites não encerram automaticamente SC completos nem gates nativos, estatísticos ou multiplataforma. O manifesto de implementação e o relatório de resultados registram a evidência por versão, incluindo tentativas reprovadas.

### Complemento obrigatório após a carga nativa V27 — PERF-54

A campanha real de 2.000 chamadas nativas falhou no teto de retenção de 8 MiB. O CI V27 (173 arquivos/951 testes) permaneceu verde, demonstrando que o cenário de aplicação é um aceite separado. A correção pertence a A03/A04/A05, D05 e H04; ela não autoriza aumentar o teto nem reduzir a fixture.

| Domínio | Implementação e dependência | Aceite e validação |
| --- | --- | --- |
| Journal e geração | Referência versionada após flush durável; liberar detalhes transitórios mantendo narrativa limitada; aplicar em conversa, task, filho inline e boot. | 2.000 resultados nativos preservados e ordenados, uma inferência externa, Unicode íntegro; cancelamento/restart sem duplicação nem reconstrução integral sem orçamento. |
| Leitura e isolamento | Mensagem, execução, dono, principal, projeto e watermark fixos; task inclui mensagem de entrada do step; retenção protege batches referenciados. | Fixtures SQLite reais rejeitam cursor/dono/step estrangeiros, digest/range inválidos e conteúdo purgado; cada página mantém crédito até o consumidor terminar. |
| Contexto e exportação | Resolver referências explicitamente por páginas, com inventário SQL e reserva antes de decode; manter o formato completo da exportação. | Contexto recebe todos os detalhes ou falha antes do provider; exportação contém todos os resultados, preserva redação e libera ownership após escrita ou abandono. |
| Frontend | Distinguir referência durável de transcript inline e abrir detalhes por páginas sem acumular o histórico completo. | DOM verifica compatibilidade, troca de dono/cursor, descarte de resposta obsoleta e fechamento; campanha packaged confirma narrativa e acesso aos detalhes. |
| Nova rodada | Novo pacote e typecheck após a mudança; CI congelado, carga nativa, demais campanhas, upgrade, idle, comparação pareada e soaks independentes. | Resultados por fingerprint; não transferir PASS de V27 para a nova fonte. Falhas preservam metadata, contagens e digests antes do cleanup, sem despejar payload bruto. |

## Registro histórico V28 — contrato PERF-54 journal-backed transcript

O contrato canônico mantém `streamParts` como array. Mensagens pequenas/legadas mantêm partes inline; mensagens externalizadas guardam exatamente uma referência `{type:'journal-transcript-reference',version:1,executionId,throughSequence,ownerKind}`. O tipo `task` também exige `taskInputMessageId`. A referência não é um array vazio nem uma cópia redigida apresentada como original. `content`/`output` continuam preservando a narrativa integral.

Cada batch distingue `canonicalBody`/`canonicalDigest`/`canonicalByteLength` privados do `body` redigido usado na apresentação do journal. Contexto e exportação internos leem a representação canônica original, com validação de owner, digest, range e watermark. A API pública de detalhes retorna explicitamente `representation:'journal-redacted'`; a UI informa essa redação de segurança, mantém uma página por vez e não a denomina documento original bruto.

O working set externaliza payloads já confirmados no journal sem elevar o teto de 8 MiB ou o agregado de 32 MiB. Reservas antecedem cópias, índices/controles permanecem limitados e a adoção canônica transfere ownership antes de liberar temporários. Contexto, fallback e compaction que precisam da fonte completa fazem preflight antes da hidratação e antes de hooks/provider; capacidade insuficiente falha explicitamente, sem omitir ferramentas ou enviar a referência como histórico ao modelo.

A exportação de referências usa spool privado paginado em duas passagens: primeiro grava registros `message-start`/`journal-part`/`message-end` e reúne os segredos; depois emite o documento com a redação de segurança já aplicada. Cada callback de escrita termina enquanto a página ainda possui sua lease. Não há array completo de partes entre páginas. Abort e erros preservam cleanup e não viram sucesso. A materialização completa permanece somente nos consumidores de contexto que exigem essa semântica e respeitam o orçamento.

Os detalhes da UI validam conversa/task/mensagem, versão, executionId, watermark e taskInputMessageId, recusam cursor repetido ou fora de ordem e abortam ao trocar/fechar o escopo. A campanha nativa foi ampliada para exigir narrativa final visível antes dos detalhes, três páginas comparadas à API pública e zero DOM de detalhe após fechar. Essa ampliação é código de harness, não prova L2 executada. Os 7 testes focados de UI/harness passaram com 40 asserts; demais suites locais possuem relatórios próprios e não foram somadas como CI integral.

**Estado:** fonte congelada para validação V28. Build e CI V28 ainda não estão aprovados neste registro. O CI V27 de 173 arquivos/951 testes e as campanhas anteriores continuam históricos da respectiva fonte. São necessários os resultados atuais de pacote/campanhas, upgrade, idle, comparação R02 repetida e soaks independentes de 10/30/60 minutos, além dos gates nativos de plataforma.

**Contagem verificável:** o plano contém 36 tarefas. O inventário por tarefa, mantido separadamente pelo coordenador, ainda marca 6 como `partial`: H01, H05, H06, H08, R01 e R02. Isso não significa que somente essas seis possuam aceite pendente. Nenhum dos 38 cenários globais está integralmente aprovado. Ownership Windows e launcher Linux possuem código/contratos locais, mas não compilação/execução nativa equivalente nem suporte H01 global completo. Nenhum aceite nativo ou de performance de produção é inferido.

### Continuação V30: achados das campanhas empacotadas

PERF-55 pertence a A03/A04/P02: créditos do mapper devem refletir entradas vivas, com substituição, handoff e liberação terminal, mantendo o limite de 4 MiB. A regressão usa a sequência real de 2.000 chamadas de 4 KiB, sem elevar os budgets. Os 93 testes focados e a revisão de código passaram; o novo aceite packaged segue separado.

PERF-56 pertence a D05/A03/H04: o percurso SQL do journal deve avançar por índice sem ordenar novamente o histórico a cada página. O reader interno valida o ledger uma vez por sessão, revalida owner/fonte/anchor por página e mantém crédito até o consumidor terminar. A API pública continua validando pedidos isolados. A otimização deve rejeitar predecessores futuros, ranges sobrepostos ou fora de ordem, digest inválido e referências estrangeiras.

Os testes de restart cobrem dois contratos distintos: reabrir uma transcrição já concluída após SIGKILL real e recuperar um prefixo confirmado ainda sem assistant canônico. O segundo usa um fixture privado preparado com o aplicativo parado; não representa SIGKILL ocorrido durante inferência. Ambos exigem hashes/IDs estáveis e zero novo dispatch. Nenhum resultado de CI ou soak de uma versão anterior aprova a fonte V30.


### Complemento V32 — PERF-57: admissão antes de cópias transitórias

**Domínios/tasks:** A02 (canal), A03 (janela live), A04 (journal e coalescência), A06 (retenção), H07/H08 (oráculos e regressão), R01/R02 (pacote e medições atuais). Depende dos budgets agregados e do journal existentes.

**Falha confirmada:** quatro caminhos construíam JSON apenas para medir seu tamanho, antes de reservar capacidade. A coalescência de reasoning concatenava antes do crédito da substituição. O preflight da factory já limita payloads normais; não foi demonstrado heap ilimitado ou vazamento.

**Implementação:** contador exato e limitado de bytes UTF8, sem construir o documento JSON; mesmos limites e fórmulas de crédito. A substituição de reasoning reserva capacidade enquanto o item anterior permanece sob ownership, antes da concatenação. Dados não suportados falham explicitamente.

**Aceite/testes:** igualdade com JSON real em DTOs suportados, Unicode e surrogates na fronteira, Buffer/Date/aliases/omissões; cap exato e excesso de um byte; getters/codecs/proxies não executados; pressão agregada e writer lento; ownership liberado somente após adoção/settlement/cancelamento real. Executar typecheck/build, CI completo e campanhas/upgrade/soaks/comparação com a fonte V32 congelada. Não herdar aceites globais da V31.


### Complemento V34 — PERF-58: revisão consistente na publicação de skills

**Domínios/tasks:** D03 (materialização incremental), D02 (pacotes por escopo), H04/H06 (fixtures e observação real), R01/R02 (requalificação e medição). Depende do marcador de revisão SQLite e da publicação transacional existentes.

**Falha observada:** o primeiro reboot sem alterações releu conteúdo porque os caches criados pela API não incluíam a revisão do banco. O run V33 `qGQLDa` registrou 10/10 marcadores sem `sourceRevision`, 240 leituras de conteúdo de arquivo, 252.360 bytes lidos e zero escritas de conteúdo. A contagem de 20 reconstruções inclui refresh do cache, não significa 20 publicações físicas.

**Implementação requerida:** carregar a revisão dentro da mesma transação que determina os bytes publicados; preservar swap → commit → cache. Cobrir criação/edição/rename, sincronização de scripts e importação de projeto. Snapshots arbitrários antigos não podem receber a revisão atual. Resolver e verificar identidade/conteúdo de snapshots explicitamente. Falha opcional de cache após commit não pode reverter uma publicação já confirmada. Todos os writers devem respeitar a mesma ordem de locks.

**Critérios de aceitação:** primeiro boot subsequente a cada mutação normal tem zero SELECT de conteúdo e zero leitura/escrita de conteúdo no domínio `skill-materialization`; a consulta de metadados permanece permitida. Corrupção em disco, arquivo ausente e alteração real de revisão continuam invalidando o cache. Rollback mantém a versão anterior e concorrência não deixa cache afirmando que bytes antigos representam revisão nova.

**Testes e avaliação:** fixtures de SQLite/arquivos reais para cada caminho e negativos; startup empacotado pequeno, representativo e grande; mudança efetiva de data root; interrupção real de materialização pública e de bootstrap com SIGKILL, recuperação e segundo boot idempotente. Executar typecheck global, build, CI final, campanhas, upgrade, soaks independentes e comparação repetida na mesma fonte. Preservar a falha V33 como evidência; não adicionar um boot de priming para esconder o custo.


### Complemento V35 — PERF-59: evitar regravação de projetos no bootstrap

**Domínios/tasks:** D03/H04/H06/R01/R02. O teste real de mudança de diretório revelou que a limpeza de emojis executa UPDATE incondicional a cada boot. O `@UpdateDateColumn` altera `updatedAt` de todos os projetos, mesmo quando `emoji` já é nulo.

**Correção e dependências:** manter a limpeza legada, restringindo o UPDATE a `emoji IS NOT NULL`. Não excluir timestamps nem outros campos dos oráculos canônicos. Preservar a correção da fixture que mapeia HOME→HOME, separadamente deste defeito do produto.

**Aceite/testes:** entidade TypeORM real e SQLite em arquivo; projetos sem emoji mantêm todos os campos e `changes()=0`; valores não nulos, inclusive vazios, são limpos uma vez; só linhas elegíveis alteram timestamps; segunda chamada e reabertura não alteram nada. Requalificar o pacote V35 com typecheck/build/CI, mudança real de data root e demais campanhas e medições. O achado estabelece regravação lógica e churn de metadados; não estabelece sua participação nas ventoinhas.


### Complemento V36 — PERF-60: reconciliar staging órfão com ownership verificável

**Domínios/tasks:** D03 (publicação e recuperação), H04/H06 (processos/arquivos reais e diagnóstico), R01/R02. O SIGKILL real deixou 253 arquivos e 132.836 bytes lógicos de `next` não publicado, preservados após dois boots. A autoridade SQLite e o pacote público permaneceram corretos; o problema é retenção de staging, sem inferência de vazamento físico ou heap.

**Entrega:** descriptor de ownership versionado e atômico antes do primeiro conteúdo. Reconciliação limitada, uma vez por raiz resolvida e sob a mesma fila de filesystem. Somente remover staging reconhecido, regular, da mesma raiz/host e com PID definitivamente encerrado, sem `previous` nem entradas desconhecidas. Preservar dono vivo, EPERM/estado desconhecido, symlinks, marker malformado/legado, outra raiz e backups. Tornar motivos de skip explícitos. Não apagar automaticamente o resíduo legado usado como evidência.

**Aceite/testes:** fixtures reais de filesystem e processo filho→SIGKILL, marcadores parciais/malformados, dono vivo, foreign root/host, symlink, backup e limites de inventário/bytes/tempo cooperativo. Primeiro acesso após retomada limpa novos stagings elegíveis, preserva todos os casos ambíguos e não relê conteúdo dos pacotes no caminho warm. Repetir as duas interrupções reais empacotadas: publicação pública e bootstrap; conferir pacote/canônico completos, ausência de staging elegível após recuperação e segundo boot. Typecheck/build/CI e campanhas/soaks/R02 precisam corresponder ao V36.


## Consolidação final local V36 — 22/10/2026

As 36 tasks têm implementação/revisão e evidências locais reconciliadas. O [resultado final](lilka-performance-implementation-results-20261021.md) prevalece sobre estados históricos dos adendos. Typecheck global e CI199/1.135 passaram com inputs idênticos. Foram concluídas 20 campanhas locais,17 da matriz,3 modos reais de startup, upgrade original, soaks independentes10/30/60min e20 amostras R02/dez pares. Sem modelos/ACPs externos, instalação ou publicação.

O aceite global não foi concedido: ganhos locais de CPU/footprint coexistem com startup+244,73ms e primeiro turno ACP completo+146,65ms; TTFT não foi medido por essas duas métricas. Foreground com owners ativos não é idle e a carga de catálogo crescente não isola leak. Os thresholds originais não foram relaxados para encobrir esses resultados.

R02 produz o [novo backlog reproduzível](evidence/lilka-performance-implementation-20261021/implementation/residual-analysis-v36.json): F01 spans/custo residual de startup; F02 ACP/TTFT/fullturn/durable por fase; F03 owner/RPC/lifetime e detach; F04 memória com catálogo fixo versus crescente; F05 count-only encoding limitado, somente se o perfil o priorizar. Cada entrada contém fixture, dependências de medição, critério de aceitação e limite do que foi observado. Novos custos não são classificados como defeitos confirmados sem reprodução causal.

Continuam gates de plataforma/configuração: Chromium interno de produção, Windows/Linux nativos, PTY/TCC/captura/GPU/energia/temperatura e isolamento universal de loopback. A conclusão local não mascara essas variantes como PASS global de todos os38 SC.


### Fechamento local adicional SC01/SC04/SC20 — 22/10/2026

A revisão de cobertura gerou quatro novas campanhas finais aprovadas no mesmo produto V36: cold representativo e grande antes do primeiro processo, memória/outbox com SIGKILL/evento perdido/noop e replay real com gap/cursores HTTP/envelope antigo/rota ABA. O CI final passou 202 arquivos/1.147 testes e inputs idênticos; o snapshot anterior 199/1.135 permanece histórico. O [relatório final](lilka-performance-implementation-results-20261021.md) e as [provas da extensão](evidence/lilka-performance-implementation-20261021/implementation/local-closure-v36-extensions/README.md) distinguem oráculos executados e limites.

Essas provas não aprovam o plano integral: H01 ainda não implementa a allowlist geral de loopback, os gates nativos e de latência permanecem abertos e nenhum dos 38 SC foi promovido a aceite global. CPU cold é instrumentada/inclusiva; replay da UI usa batches inteiros; contagens exatas de reconciliação/foco OS não foram inferidas. Os critérios de aceitação originais permanecem iguais.


## Fechamento da implementação V38

Implementação local concluída: os 34 domínios de implementação, incluindo H01 com alocação explícita de portas no macOS, estão disponíveis; R01/R02 permanecem trilhas de validação/análise com gates nativos e estatísticos explícitos. Typecheck global e CI de 209 arquivos/1197 testes passaram, com inputs inalterados. As 35 campanhas atuais do bundle passaram com fixtures e zero processos restantes.

O aceite da espera ACP informado pelo usuário foi incorporado à UI: feedback desde o envio, fases reais e cancelamento seguro antes da confirmação, sem afirmar redução de TTFT. As corridas PERF-61–64 foram corrigidas e cobertas por regressões. Não se promove o custo de startup ou medições térmicas a aceitos por essa decisão.

[Resultado V38](lilka-performance-implementation-results-20261021.md) · [Resumo verificável](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v38/summary.json). As classificações V36 na matriz permanecem históricas; o bloco currentV38 em scenario-coverage.json registra a regressão atual sem promover todas as variantes ao aceite universal.
