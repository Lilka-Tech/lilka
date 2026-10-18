# Uso local sem login — contrato de principal e isolamento

O principal local é o `UserSettingsEntity.id` existente e estável da instalação. Não foi criado usuário cloud, mock login ou novo mecanismo de identidade. O contexto desktop usa `activeAccountId ?? id`; no primeiro uso sem settings, consulta o use case de criação. O caminho normal continua apenas leitura do repositório; não executa migrações nem log de criação por RPC. A criação inicial compartilha uma promise no singleton do use case para evitar IDs distintos em chamadas simultâneas.

Projetos novos sem conta recebem ownerId local explícito e podem configurar Hooks. Projetos legados owner NULL continuam sem prova de titularidade: configuração de Hooks é negada também offline, e clone explícito cria projeto privado local sem reivindicar o original. Login usa o ID interno da conta verificada no fluxo existente. Logout volta ao ID da instalação. Não se migram owners, secrets nem memória entre esses principais.

O vault local já particiona por principal+projeto; History/Memory já resolvem conta ativa ou instalação. Nenhuma mudança foi necessária nesses contratos. Guards remotos continuam exigindo sessão JWT/tenant/entitlement; a identidade da instalação não ganha autorização cloud.

## Testes executados

- `bun test test/integration/server/lilka/user-settings/offline-local-principal.integration.test.ts`: **1 pass, 25 assert**, com Nest/HTTP/SQLite reais e diretório privado descartável. O teste remove a linha inicial sintética, chama oito contextos simultaneamente e confirma um único UUID/uma linha. Cria projeto, Hook e segredo locais sem login; confirma principal de History; nega owner NULL e permite clone local preservando original; muda para conta sintética A, comprova partições distintas e negação de Hook local; logout restaura segredo e Hook locais sem reatribuir owner.
- `bun test test/integration/server/lilka/hooks/hook-configuration-api.integration.test.ts`: **28 pass, 73 assert**, incluindo principal local, conta, owner NULL e spoofing de request.
- `bun test test/unit/server/lilka/modules/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case.test.ts`: **2 pass, 3 assert**.
- `bunx tsc --noEmit` e `git diff --check`: clean.

Fixtures não consultam a base pessoal nem transportam credenciais pessoais. O teste de troca de conta chama o contrato local de sincronização com IDs sintéticos; não equivale a OAuth remoto real. Navegação, botão sem conta e startup de UI pertencem ao QA integrado do root.
