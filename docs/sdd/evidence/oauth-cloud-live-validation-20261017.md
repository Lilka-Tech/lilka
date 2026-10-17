# OAuth real e workers cloud — evidências de 17/10/2026

## Resultado

OAuth Google real e execução cloud foram validados na VPS Hostinger 1813904 por subagentes de UI, backend, runner e revisão independente. As operações externas passaram pelo Access Broker. As credenciais locais e as credenciais existentes da API e do runner foram preservadas.

A agência de teste usa identidade, tenant, projeto e segredo sintéticos. O provedor HTTPS determinístico comprova transporte, execução do harness e persistência. Não comprova qualidade de um LLM comercial nem isolamento por sandbox de cada job.

## Correções implementadas

- Login desktop pelo navegador do sistema, landing HTTPS e PKCE S256. Verifier em memória; URL contém somente identificador aleatório com validade de cinco minutos. Logout, desmontagem e troca de tenant invalidam resultados tardios.
- Handoff persistido, conclusão e entrega atômicas; claims Google verificados, sem guardar ID token, JWT ou refresh no registro de handoff. Verificação exige RS256, issuer, audience, subject, expiração, emissão e email verificado. Refresh tem consumo atômico antes da rotação.
- Contratos tRPC e UI atualizados. Migração incremental `DesktopSignIn1730000002500` registrada.
- Guard de tenant/digest antes de carregar contexto ou secrets. Claim e recovery respeitam o mesmo escopo. O harness atual executa somente código explicitamente confiável; multi-tenant permanece desabilitado.
- Dependências mínimas de billing no runner, grants de harness/projeções/usage e input de webhook. Reserva de cota é liberada na transação terminal. Falhas de heartbeat e consulta de cancelamento interrompem a execução.
- Nome compartilhado da fila corrigido de `lilka:cloud-runs` para `lilka-cloud-runs`, aceito pelo BullMQ instalado. PostgreSQL permanece como fonte de verdade; Redis acelera o despacho.
- Cancelamento queued é terminal, projeta a tarefa e libera cota na transação. Repetição recupera o estado legado `cancel_requested` sem tentativa. Claim revalida o estado sob concorrência.
- Recovery usa locks na ordem run → tentativa, `SKIP LOCKED`, revalida lease e limita cada passagem a 100 runs. Cancelamento com lease expirado termina; execução normal expirada volta à fila. Jobs fora do trustscope e leases válidos permanecem intactos.
- Metadata de cloud tasks reconhece `RUNNER_DATABASE_URL`. Dockerfiles externalizam bibliotecas com workers/arquivos auxiliares, preservam `NODE_ENV` em runtime e usam `bun --no-install`. Isso corrigiu caminhos macOS embutidos e configuração de produção eliminada pelo bundler.
- Compose compartilha artifacts e vault com UID 10001, monta vault do runner somente para leitura e mantém Redis em rede interna. O runner não publica porta no host.

## OAuth e UI

No Dia, com conta Google já autenticada e helper real do produto em uma fixture isolada, a origem `https://api.lilka.tech` foi aceita. Login Google, exchange PKCE, perfil autenticado, refresh, perfil após refresh e logout passaram às 21:10 UTC. Não foram extraídos cookies ou tokens, nem alterada a sessão do desktop pessoal. A sessão da fixture ficou apenas em memória e foi descartada no logout.

Firefox headless carregou script e iframe GIS oficiais sob a CSP da landing. Headers, carregamento e erro de rede foram verificados. O client ID sintético dessa checagem rejeitou sua origem, portanto essa parte não é a prova de login Google.

O código auth permaneceu igual nas revisões posteriores de runner/build/cancelamento. A repetição adicional do login após o último deploy não ocorreu porque o Mac estava bloqueado. A API final foi verificada por HTTPS com readiness 200. O servidor local da fixture foi encerrado e a porta 5238 ficou livre; abas de teste já sem sessão permaneceram abertas pelo bloqueio do Mac.

## Evidências remotas

| Prova | Resultado observado |
| --- | --- |
| Backup anterior às migrações | Dump PostgreSQL de 205696 bytes, modo 0600, preservado somente na VPS; compose e ambientes privados também preservados |
| Migrações | Ledger anterior em 1600; aplicação ordenada de 1700 até 2500 confirmada por releitura |
| PKCE e refresh no PostgreSQL | Token Google inválido rejeitado; verifier errado rejeitado; um vencedor em cada disputa de exchange e refresh; replay rejeitado |
| Redis e SDK reais | Nome canônico aceito; job UUID processado; job ID com `:` rejeitado; prefixo isolado removido |
| Sucesso no runner final | Run `ce95f5e8-9eeb-4378-8a90-45da3c7dbbb4`: succeeded, tarefa completed, uma tentativa, 10 eventos, seis checkpoints, sessão completed, um artefato, 18 tokens e 5142 ms registrados; cota released |
| Falha de provedor | Run `bb8f2852-4792-4277-956b-470a154733c2`: failed, tarefa/session failed, uma tentativa, compute 79 ms, cota released; HTTP 401 do provedor sintético confirmado |
| Cancelamento queued | Estado legado recuperado e novo run `3b9ffdf1-72f8-44ca-af5c-5ca09dc8ebb3` cancelled, tarefa cancelled, um evento, zero tentativas/sessões e cota released |
| Cancelamento em execução | Run `5c74c932-141c-401e-9a86-9ecf5b178ee1`: observou running antes do cancelamento; run/tarefa/tentativa/sessão cancelled, compute 1072 ms e cota released |
| Disputa cancel/claim no PostgreSQL | Cancel vence sem tentativa; claim vence com cancelamento cooperativo; repetição produz um único evento; estado legado recuperado |
| Recovery no PostgreSQL | Cancelamento expirado terminalizado; cota/tarefa/evento consistentes; repetição idempotente; execução normal reencaminhada; trustscope, lease válido e linha bloqueada respeitados |
| Bytes do artefato | 406 bytes, SHA256 `05d48b9ee5b4fe94f8dee865451f34c641d6ea294181a4d1c3fe35ef21a205ec`, dois itens de trace, marcador esperado e ausência dos segredos configurados |

## Estado final da VPS

- API `lilka-api:oauth-cloud-20261017`: imagem `sha256:a22e3fb69b72ac0bb70b06d77db464e4641de2a66f5350cc2150b9677e635215`.
- Runner `lilka-runner:oauth-cloud-20261017`: imagem `sha256:affdd9fe6732898b0b6dc81aca1f7bc17e0a848286aa291ff41182ab16d6c2b1`.
- API pública e runner com readiness 200. Ambos saudáveis após a limpeza. Runtime Linux Bun 1.4.0 das imagens existentes, com dependências de fila Linux fixadas nas versões validadas; os Dockerfiles de build completo continuam usando Bun 1.4.2.
- API voltou ao entrypoint normal. Endpoint temporário retorna 404 e seu arquivo foi removido da imagem final. Variáveis da fixture foram removidas.
- Tenant de QA suspenso, deployment inativo, assinatura sintética cancelada, secret revogado e valor sintético removido do vault. Evidências de execução e financeiras de QA foram preservadas. Nenhum run da fixture permanece ativo.
- Runner fica saudável e ocioso com allowlists vazias e multi-tenant desabilitado. Habilitar projetos reais exige trustscope explícito; a validação não liberou execução irrestrita.
- Valores existentes de banco, Google, JWT e Stripe da API, e banco do runner, foram comparados com o ambiente preservado. Não houve rotação. Credencial de API não foi repassada ao runner.
- Projetos temporários de transferência foram removidos. O conector temporário do Broker foi fechado, sem ferramentas expostas ou fases autorizadas.

O limite de 8 KB da API Docker e o rate limit da Hostinger impediram a transferência inicial. O transporte terminou por um conector restrito do Broker usando a chave SSH existente, validação do host e hashes dos arquivos. Nenhuma chave, configuração SSH ou credencial local foi modificada. Antes de corrigir o build de logger, os serviços anteriores foram restaurados durante o diagnóstico; o deploy final contém a correção validada.

## Testes locais e limites

`bun test ./test/unit/server/marketplace/auth ./test/unit/server/runner ./test/unit/client/lilka/desktop-google-sign-in.test.ts ./test/unit/client/lilka/desktop-google-button.dom.test.tsx ./test/unit/client/lilka/features/billing/remote-session-auth.dom.test.tsx`: **45 passaram, 180 assertions, 19 arquivos**. Os wrappers de PKCE e botão executam fixtures adicionais em subprocessos para evitar contaminação de mocks Bun.

Geração tRPC com 72 procedimentos, `bunx tsc --noEmit`, builds API/runner e `git diff --check` passaram. Metadata PostgreSQL foi verificada com 17 entidades e somente `RUNNER_DATABASE_URL`.

Os probes PostgreSQL e Redis descritos acima foram executados de fato. Os arquivos de integration test também foram preparados, mas não se declara execução da suíte inteira de integração. A prova OAuth real não chamou o bridge do desktop instalado; esse contrato permanece coberto por testes locais anteriores e DOM. Recovery não implica exactly-once para efeitos externos de jobs normais reexecutados.

Logs sanitizados e manifestos locais: `output/oauth-cloud-live-20261017/`. Esses arquivos operacionais e relatórios de trabalho ignorados pelo Git não entram no commit. Este documento consolida a evidência durável, sem credenciais.
