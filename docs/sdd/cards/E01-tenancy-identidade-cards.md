# E01 — Cards de tenancy e identidade

## CLOUD-001 — Criar modelo de Tenant e tenant pessoal

**Resultado:** cada usuário autenticado possui uma fronteira de cliente estável.

**Escopo:** criar `Tenant`, `TenantMember`; migration/backfill; tenant pessoal idempotente no primeiro login; slug e status; owner inicial.

**Aceite:** login novo cria exatamente um tenant pessoal; login repetido não duplica; usuário consegue listar somente tenants dos quais participa; exclusão de usuário não deixa tenant sem owner sem regra explícita.

**Dependências:** nenhuma.

## CLOUD-002 — Resolver tenant no contexto autenticado

**Resultado:** routers e casos de uso recebem identidade do usuário, tenant ativo e papel validados.

**Escopo:** ampliar `MarketplaceContextData`; header/subdomínio de tenant; membership guard; `CurrentTenantContract`; erros 401/403 consistentes.

**Aceite:** tenant inexistente, suspenso ou sem membership falha antes do domínio; payload não consegue sobrescrever tenant; testes cobrem usuário em dois tenants.

**Dependências:** CLOUD-001.

## CLOUD-003 — Implementar RBAC do tenant

**Resultado:** ações administrativas, operacionais e financeiras obedecem papéis.

**Escopo:** papéis `owner/admin/member/billing/viewer`; matriz de permissões; guards/policies; transferência de ownership; convite, aceite, remoção e alteração de papel.

**Aceite:** testes positivos/negativos por papel; último owner não pode ser removido; billing não recebe acesso implícito a secrets; mudanças geram auditoria.

**Dependências:** CLOUD-002.

## CLOUD-004 — Tenantizar recursos da API remota

**Resultado:** projetos, catálogo privado e futuros recursos cloud ficam segregados.

**Escopo:** adicionar `tenantId` e índices compostos; backfill seguro; repositories sempre filtram tenant; revisar uniqueness de slugs/refs; cascades explícitas.

**Aceite:** IDs conhecidos de outro tenant retornam not found/forbidden sem vazamento; list/count/search não misturam dados; migration preserva registros existentes.

**Dependências:** CLOUD-002.

## CLOUD-005 — Unificar identidade desktop ↔ cloud

**Resultado:** o app local opera recursos remotos no tenant escolhido sem confundir perfis locais e usuários cloud.

**Escopo:** vínculo entre sessão remota e perfil local; persistência do tenant ativo; troca de tenant; sync sempre carrega tenant; logout limpa contexto remoto.

**Aceite:** usuário alterna tenants sem reiniciar; sync não envia dados ao tenant anterior; tela deixa tenant ativo visível; sessão expirada falha fechada.

**Dependências:** CLOUD-002, CLOUD-004.

## CLOUD-006 — Suite de isolamento multi-tenant

**Resultado:** isolamento vira contrato regressivo da plataforma.

**Escopo:** fixtures com dois tenants, usuários compartilhados e papéis distintos; matriz CRUD/list/search/count; teste de IDs enumerados; teste de cache/eventos.

**Aceite:** suite cobre todos os módulos tenantizados; novo repository tenant-scoped precisa aderir ao harness; CI falha diante de query sem filtro obrigatório.

**Dependências:** CLOUD-003, CLOUD-004.
