# CLD02 — revisão independente e testes do servidor

Escopo: revisão somente leitura do serviço/controller entregues pelo root e adição de testes. PostgreSQL local descartável, migrado, porta 55439. Todos os usuários, tenants, vault e valores usados foram sintéticos. Nenhuma credencial pessoal foi consultada ou alterada; os valores sintéticos não são registrados nos artefatos.

## Defeito encontrado e correção validada

A limpeza do candidato de rotação reutilizava a referência lógica `secretId/version`. Uma falha SQL na auditoria aborta a transação PostgreSQL e libera o lock antes de o callback de cleanup terminar. Assim, outra conexão podia publicar a mesma versão e a limpeza atrasada apagar seu valor ativo. O teste reproduziu a perda (`Unavailable synthetic value`). Mover o cleanup para dentro do callback não bastou: foi observado que a segunda rotação já completava enquanto a primeira limpeza estava pausada.

O root alterou a referência de storage para uma identidade UUID nova em cada tentativa, mantendo ID e versão lógicos na metadata. O teste final pausa a limpeza de A, espera B completar sua rotação em outra conexão, libera A e comprova que o valor ativo de B continua resolvível. O lock continua serializando as versões das rotações bem-sucedidas.

## Execuções finais

- `DATABASE_URL=<fixture-local> bun test test/integration/server/cloud/cloud-secret-management.integration.test.ts`: **6 pass, 0 fail, 23 assert**. PostgreSQL real: rotações concorrentes produzem v2/v3; falha de auditoria reverte metadata e preserva valor anterior; interleaving de cleanup não apaga sucessor; tenant estrangeiro recebe not found e lista vazia; segredo revogado não resolve; falha de auditoria ao revogar mantém ativo; create com auditoria falha não deixa metadata.
- `bun test test/unit/server/api/cloud/cloud-secrets.controller.test.ts`: **1 pass, 0 fail, 27 assert**. HTTP real Nest/Fastify com dependências de autorização/entitlement controladas: exige secrets:read/write; leitura sem Pro funciona; escritas free e readonly retornam 403; ausência de autenticação retorna 401; override de ator/tenant e campos desconhecidos retornam 400; ID inválido é rejeitado; resposta não contém valor.
- `bunx tsc --noEmit`: clean.

O teste HTTP verifica o contrato do controller e sua invocação das guards usando doubles das dependências. Não substitui uma sessão remota real de tenant Pro. O teste PostgreSQL usa o serviço real, repositórios TypeORM reais, falha de auditoria injetada por trigger SQL e vault sintético em memória. Não prova disponibilidade de um KMS externo ou execução de worker remoto.

Reexecução após ajuste de create para COMMIT ambíguo: PostgreSQL 6/6, 23 assert. Cleanup ocorre somente em falha do corpo antes do COMMIT; uma falha de conexão durante COMMIT pode deixar um candidato cifrado órfão ou uma gravação efetivamente confirmada. O serviço preserva o valor para não apagar uma gravação já confirmada. Não há evidência de reconciliador persistido para esses órfãos; não se declara retry/cleanup automático desse cenário.

## Diagnóstico complementar Authsync após reload

A reprodução packaged instrumentada pelo root preservou o tenant no storage e no valor do seletor. As respostas observadas de syncSession foram false/true em duas rodadas, HTTP 200. Portanto não se atribui a falha a perda do tenant. O estado posterior de erro sem uma nova resposta registrada ainda não identifica o passo que rejeitou; é necessário distinguir request iniciado/failed do primeiro clear remoto, profile e syncActiveAccount, além do install remoto.

Revisão do código: retry muda nonce e a sincronização começa por `await syncDesktopRemoteSession(null,null)`; somente depois busca profile, sincroniza principal e reinstala tenant. Gerações descartam callbacks obsoletos. Nenhuma correção funcional foi aplicada sem reprodução causal. A nova regressão `retries an already ready session without losing tenant or leaving controls disconnected` verifica ready→retry→ready com tenant preservado e revisões crescentes. `bun test test/unit/client/lilka/features/billing/remote-session-auth.dom.test.tsx`: **8 pass, 50 assert**. Esse teste usa transporte controlado e não prova o retry packaged observado.

## Diagnóstico da falha cloud após três execuções bem-sucedidas

Readback PostgreSQL seguro identificou run `896713e6-99c7-4040-ad87-5ce49aad0d7f` failed, código `RUNNER_EXECUTION_FAILED`, mensagem `Model provider request failed (400)`. O worker observado, PID 58204, usa preload de transporte sintético cujo contador cumulativo retorna 400 quando `++calls > 3`. As três execuções anteriores (`cb3aec41…`, `391d8f7a…`, `51af5d63…`) estavam succeeded; a quarta falhou. Esse limite do stub explica causalmente a falha e não exige patch de produto. Foi recomendado ao root reiniciar o worker isolado ou ajustar explicitamente o budget da fixture para a jornada adicional. Não foram impressos vaultrefs, valores do cofre nem logs brutos.

Evidência sanitizada: `output/desktop-real-ux-audit-20261017/cloud-worker-fixture-limit-diagnosis.json`.

Fixture corrigida por autorização do root: apenas budget privado de chamadas 3→100. Verificação de authorization, modelo e array messages permanece igual; bloqueio de transporte externo preservado. Encerrado somente wrapper 58203/worker 58204, iniciado wrapper 60146/worker 60148. API já existente 87303 permaneceu intacta. Health API 59401 e worker 59402 retornaram 200. Sessão sintética privada tinha aproximadamente três minutos restantes e foi renovada pelo helper privado para quinze minutos, sem exibir token. API/vault/DB e produto não foram alterados.
