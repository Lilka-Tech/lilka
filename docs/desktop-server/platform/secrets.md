# Cache local de secrets

`src/server/lilka/secrets` contém o cache local cifrado de secrets e a verificação de vínculo com o
Cloud. `LocalSecretCacheService` usa `SafeStoragePort`, implementado por `ElectronSafeStorageAdapter`,
para proteger valores em repouso (keychain do OS); recusa cachear em plaintext se o keychain estiver
indisponível. `LinkVerificationService` controla a validade do vínculo antes de baixar qualquer valor.

## Escopos de secret

Um secret pertence a um escopo, e o cache namespaceia cada escopo por uma `cacheKey` (armazenada na
coluna `projectId` por compatibilidade) + `secretId`:

- **project** — vinculado a um projeto, compartilhado com todos os membros; `ownerId` é o id do projeto.
- **user** — pessoal do usuário, global, utilizável por qualquer agente/script; `cacheKey` = `user:<userId>`.
- **user_project** — pessoal do usuário **dentro de um projeto** (AD-022); chaveado por `(userId, projectId)`, `cacheKey` = `userproject:<userId>:<projectId>`. Autorizado por membership do projeto (qualquer membro gerencia os seus, sem exigir Manager); escrita exige `project_secrets`, leitura preservada no downgrade.
- **shared** — compartilhado com o usuário por outro membro do tenant; `cacheKey` = `shared:<userId>`.

Na metadata cloud, a unicidade é `(scope, ownerId, projectId, name)`: um secret `project` e um
`user_project` de mesmo nome no mesmo projeto coexistem porque têm `ownerId` distintos.

`LinkVerificationService` expõe fluxos por escopo: `downloadAndCache` (projeto),
`downloadAndCacheUserSecret`, `downloadAndCacheUserProjectSecret` e `downloadAndCacheSharedSecret`.
Cada um verifica entitlement/grant/membership no Cloud antes de baixar, faz fallback para um cache
válido quando o vault está momentaneamente indisponível, e faz evict ao perder acesso (downgrade,
demoção, perda de membership ou revogação de compartilhamento). Nenhum caminho registra o valor em log.

## Injeção em runtime

`SecretRuntimeResolverService.resolveEnv(env, { userId, projectId? })` substitui referências
`${NOME}` no mapa de ambiente por valores resolvidos, na ordem de precedência **project →
user_project → user → shared** (AD-022), puxando-os do cache via `LinkVerificationService`.
Referências não resolvidas são mantidas intactas e reportadas em `unresolved`. O resolver nunca
renderiza nem loga o valor — apenas nomes, ids e flags de hit/miss são observáveis. A resolução de
nome→id é feita por `SecretDirectoryPort` (por padrão `UnconfiguredSecretDirectory`, que resolve nada
até haver transporte Cloud configurado). Um secret de projeto (equipe) **sobrescreve** o pessoal de
mesmo nome — a governança da equipe prevalece.

## Cloud (fonte da verdade) + compartilhamento

O cliente Cloud fica atrás de `CloudSecretClientPort`. A configuração padrão
`UnconfiguredCloudSecretClient` falha explicitamente (fail-closed) enquanto não há integração
concreta; ela não fornece valores fictícios. A gestão Cloud e suas permissões ficam em
`src/server/api/projects`, com o vault em `src/server/api/cloud`.

No Cloud, `ProjectSecretService` orquestra metadados de secret (escopo project **e** user) sobre o
`SecretVaultPort`. `SecretShareService` implementa o compartilhamento **dentro do tenant**: apenas o
dono de um secret de escopo `user` pode compartilhá-lo com outro membro; o donatário revela o valor
pelo caminho auditado `revealById` (marcado como `shared`). Compartilhar/descompartilhar exigem o
entitlement `cloud_sharing` (plano Pro).

## UI

A aba **Secrets** (`SecretsTab`) no Console lista secrets pessoais mascarados, permite criar, revelar
sob demanda e revogar, além de listar os secrets compartilhados comigo e abrir um diálogo de
compartilhamento. Criar/revogar são gated por `project_secrets`; compartilhar por `cloud_sharing`
(via `useSubscription`). Sem o plano, a aba fica somente leitura com dica de upgrade.

Testes unitários exercitam cifragem, expiração, negação, injeção em runtime e gating; não equivalem a
uma sincronização Cloud autenticada.
