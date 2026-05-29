# Lilka Backend Module Standard

Este documento registra o padrão backend que estamos consolidando nos módulos de `src/server/lilka`, tomando como referências atuais `agencies`, `agency-versions`, `agents`, `commands`, `tool-call-permissions`, `git-status` e `mcps`.

O objetivo é deixar explícito o padrão alvo para novos módulos e refatorações: organização de pastas, design patterns, fluxo de execução, nomenclatura, logs, entidades, DTOs, contratos, adapters, repositories, validação e práticas de manutenção.

## Objetivo do Padrão

O padrão privilegia módulos pequenos, previsíveis e fáceis de validar. A forma padrão é:

```txt
router -> use-case -> repository -> TypeORM entity
```

Quando o módulo precisa falar com outro módulo ou recurso externo, o fluxo vira:

```txt
router -> use-case -> domain contract -> outbound adapter -> outro modulo/recurso externo
```

Esse padrão evita camadas intermediárias genéricas quando elas não carregam uma responsabilidade real. Em especial, não devemos manter `ServiceContract`, `Adapter`, `Formatter` ou `ResponseDto` apenas por simetria. A camada existe quando ela isola uma fronteira concreta.

## Stack e Bibliotecas

- Runtime e scripts: `bun`.
- Framework backend: NestJS.
- RPC: `nestjs-trpc`.
- Persistência: TypeORM.
- Validação e schemas: Zod.
- Integração TypeORM/Zod: `typeorm-zod`.
- Logging: `nestjs-pino` com `PinoLogger`.
- Tipos de UUID: `UUID` de `node:crypto`.
- Lint e format: Biome.
- Test runner: `bun:test`.

## Estrutura de Pastas

Um módulo backend padrão fica em:

```txt
src/server/lilka/<module>/
  <module>.module.ts
  domain/
    contracts/
    entities/
    repositories/
    use-cases/
  inbound/
    dtos/
    routers/
  outbound/
    adapters/
    mappers/
    seed/
    types/
```

Nem todas as pastas são obrigatórias. Use somente o que o módulo precisa.

### Pastas Obrigatórias na Maioria dos Módulos

- `<module>.module.ts`: registra `TypeOrmModule.forFeature`, router, repository, use-cases, adapters e bindings de contracts.
- `domain/entities`: entidades TypeORM persistidas.
- `domain/repositories`: acesso TypeORM encapsulado.
- `domain/use-cases`: uma classe por operação.
- `inbound/dtos`: schemas Zod de entrada e saída.
- `inbound/routers`: tRPC router fino.

### Pastas Opcionais

- `domain/contracts`: abstrações para dependências externas ao módulo.
- `outbound/adapters`: implementações de contracts.
- `outbound/mappers`: tradução de payload externo ou auxiliar para shape interno.
- `outbound/seed`: seeds de bootstrap.
- `outbound/types`: tipos crus de sistemas externos.

## Camadas e Responsabilidades

### Domain

O domínio contém a regra de negócio e a persistência própria do módulo.

Permitido:

- `@Injectable()` em use-cases, repositories e domain services.
- TypeORM decorators em entities.
- `@InjectRepository()` somente em repositories.
- Contratos como abstract classes.
- Tipos derivados de Zod ou entidades.

Evitar:

- Importar de `inbound`.
- Importar de `outbound`, exceto casos de transição que devem ser removidos.
- Criar `domain/types`.
- Criar interfaces para contracts de DI.
- Colocar mappers ou formatters no domínio.
- Acessar SDKs, HTTP clients, filesystem externo ou outros recursos diretamente a partir de use-cases.

### Inbound

Inbound é a entrada do módulo.

No Lilka atual, o inbound é principalmente tRPC:

- `inbound/routers/<module>.router.ts`
- `inbound/dtos/<module>.dto.ts`

O router deve:

- Receber input validado por schema Zod.
- Logar a intenção da operação.
- Delegar para um use-case.
- Retornar o resultado.
- Não conter regra de negócio.
- Não acessar TypeORM diretamente.

### Outbound

Outbound isola coisas externas ao domínio do módulo:

- Integração com outro módulo.
- Integração com SDK externo.
- Processos, filesystem, rede, MCP, etc.
- Mapeamento de payload externo para shape interno.
- Seeds.

O adapter implementa uma abstract class de `domain/contracts`.

## Fluxo Padrão

### Query Simples

```txt
Router.queryX
  -> QueryXUseCase.execute()
    -> XRepository.findX()
      -> TypeORM
```

Exemplos:

- `AgencyRouter.queryAgencies -> QueryAgenciesUseCase -> AgencyRepository.findAll`
- `AgentRouter.queryAgents -> QueryAgentsUseCase -> AgentRepository.findAllAgents`
- `McpRouter.queryMcps -> QueryMcpsUseCase -> McpRepository.findAll`

### Mutation Simples

```txt
Router.createX
  -> CreateXUseCase.execute(input)
    -> XRepository.create(input)
```

Exemplos:

- `CreateAgentUseCase`
- `CreateCommandUseCase`
- `CreateMcpUseCase`

### Mutation com Efeito em Outro Módulo

```txt
Router.updateX
  -> UpdateXUseCase.execute(input)
    -> XRepository.update(input)
    -> ExternalContract.method(...)
      -> OutboundAdapter
        -> Outro modulo/recurso
```

Exemplo:

- `CreateAgencyUseCase` salva a agency e chama `AgencyVersionContract.createVersion`.
- `AgencyVersionAdapter` usa use-cases de `agency-versions`.

### Integração Externa ou Runtime

Use contrato e adapter.

Exemplo em `mcps`:

```txt
ConnectMcpUseCase
  -> McpConnectionContract.connect(mcp)
    -> McpConnectionAdapter
      -> @modelcontextprotocol/sdk Client
      -> StdioClientTransport ou StreamableHTTPClientTransport
```

## Nomenclatura

### Arquivos

Use kebab-case com sufixo explícito:

```txt
create-agent.use-case.ts
query-agent-by-id.use-case.ts
agent.repository.ts
agent.entity.ts
agent.dto.ts
agent.router.ts
mcp-connection.contract.ts
mcp-connection.adapter.ts
mcp-tool.mapper.ts
agents.seed.ts
```

### Classes

```txt
<Action><Subject>UseCase
<Module>Repository
<Module>Entity
<Module>Router
<Dependency>Contract
<Dependency>Adapter
<Subject>Mapper
```

Exemplos:

- `CreateAgencyUseCase`
- `QueryAgencyByIdUseCase`
- `AgencyRepository`
- `AgencyEntity`
- `AgencyRouter`
- `AgencyVersionContract`
- `AgencyVersionAdapter`
- `McpToolMapper`

### Métodos

Use-cases devem expor um método público principal:

```ts
execute(...)
```

Repositories devem usar nomes concretos de persistência:

```ts
findAll()
findById(id)
create(data)
update(id, data)
delete(id)
findVersionsByAgency(agencyId)
markVersionAsCurrent(agencyId, versionId)
```

Routers devem usar nomes estáveis de API:

```ts
queryAgents()
queryAgentById()
createAgent()
updateAgent()
deleteAgent()
```

## Entidades

Entidades são TypeORM-first, com schemas derivados por `typeorm-zod`.

Padrão:

```ts
import type { UUID } from 'node:crypto';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

@Entity()
export class ExampleEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;
}
```

Regras:

- Use `UUID` para ids.
- Use `@PrimaryGeneratedColumn('uuid')` para primary key.
- Use `@ZodProperty(UuidSchema)` no id.
- Use `@ZodColumn(...)` para colunas validadas.
- Use schemas compartilhados como `UuidSchema`, `NullableUuidSchema`, `NullableStringSchema`.
- Use enums compartilhados com `z.enum(EnumName)` quando aplicável.
- Relacionamentos ficam na entity quando representam persistência real.
- Uma entity deve representar uma tabela/aggregate real do módulo.

### Uma Entity ou Duas?

Regra prática:

- Se o dado tem ciclo de vida, query, constraint, relação ou ownership independente, use outra entity e outro módulo quando possível.
- Se o dado é cache/detalhe interno do aggregate, prefira uma coluna JSON na entity principal.

Exemplo consolidado em `mcps`:

- `McpEntity` é a entity TypeORM.
- As tools descobertas são detalhes/cache do MCP e ficam em `tools` como `simple-json`.
- Não existe `McpToolEntity` separada, porque as tools não têm ciclo de vida próprio no padrão atual.

Contraexemplo:

- `ToolCallPermissionEntity` merece entity própria porque representa autorização persistida, consultável e com constraints por `agentId`, `kind`, `toolId` e `mcpId`.

## DTOs e Schemas

O padrão local atual coloca DTOs em:

```txt
inbound/dtos/<module>.dto.ts
```

Use `createEntitySchemas(Entity)` para derivar schemas de create, patch e full:

```ts
export const AgentSchemas = createEntitySchemas(AgentEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const CreateAgentSchema = AgentSchemas.create.extend({
  modelId: UuidSchema.optional(),
});

export const UpdateAgentSchema = z
  .object({ id: UuidSchema })
  .and(AgentSchemas.patch.omit({ id: true }));

export const AgentResponseSchema = AgentSchemas.full;
export const AgentListResponseSchema = z.array(AgentResponseSchema);
```

Regras:

- Um arquivo DTO por módulo.
- Inputs de router devem ter schemas explícitos.
- Outputs de router devem ter schemas explícitos.
- Tipos TS devem ser derivados com `z.infer`.
- `Update*Input` pode combinar `z.infer` com `DeepPartial<Entity>` quando o repository espera partial de entity.
- DTOs vivem no inbound porque são contrato de transporte.
- Evite `inbound/response-dtos` quando `inbound/dtos` resolve o contrato.
- Evite `domain/dtos` para CRUD simples e transporte tRPC.
- Evite `domain/types` para payloads que podem ser derivados de Zod; prefira `z.infer` no DTO canônico.
- Não crie schemas globais em `src/server/shared/schemas` para contratos que pertencem a um módulo.
- Se um contrato é um value object real do domínio, como o manifesto de `packages`, ele pode viver em `domain/dtos/<module>.dto.ts`; o `inbound/dtos/<module>.dto.ts` deve apenas expor aliases de input/output para o router.
- Se o schema só existe para validar payload tRPC, ele deve viver em `inbound/dtos/<module>.dto.ts`.
- `domain/types` só é aceitável para tipos estruturais que não são payload de transporte nem value object validável por Zod, por exemplo view models internos de adapter, shapes parciais de integração, ou tipos técnicos que não devem virar contrato público.

### Relações em Response Schema

Quando a entity retorna relações carregadas, extenda o schema `full`:

```ts
export const AgencyResponseSchema = AgencySchemas.full.extend({
  parentAgency: z.lazy(() => FullAgencySchema).nullable().optional(),
  childAgencies: z.array(z.lazy(() => FullAgencySchema)).optional(),
});
```

Use `z.lazy` para relações recursivas.

## Routers

Router é fino e declarativo.

Padrão:

```ts
@Router()
export class AgentRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
  ) {}

  @Query({ output: AgentListResponseSchema })
  async queryAgents(): Promise<AgentEntity[]> {
    this.logger.info('Querying agents');
    return await this.queryAgentsUseCase.execute();
  }
}
```

Regras:

- O router injeta use-cases, não repositories.
- O router pode retornar entity diretamente quando `ResponseSchema` derivado de `typeorm-zod` cobre o shape.
- Use formatter somente quando houver transformação real ou proteção de contrato que `typeorm-zod` não cobre bem.
- Funções livres `toXResponse` em arquivos de DTO devem ser temporárias. Quando a formatação crescer além de uma função local pequena, mova para `inbound/formatters/<module>.formatter.ts`.
- Não use lógica de persistência no router.
- Não use `try/catch` no router para fluxo normal. Deixe exceptions de domínio/repository subirem quando apropriado.
- Sempre declare `input` e `output` nos decorators quando a procedure recebe ou retorna payload.
- Não use decorators próprios como `@HandleTRPCRoute()` para envelopar methods de router.
- Não use helpers genéricos como `RouterHelper.executeWithLogs` nos routers.
- Logs de router devem ser explícitos dentro do próprio método, no mesmo estilo de `agents`, `models` e `packages`.
- O corpo do método deve ser direto: log, chamada do use-case, formatação opcional e return.

## Use-Cases

Use-case é uma operação de negócio.

Padrão:

```ts
@Injectable()
export class UpdateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly agencyVersionContract: AgencyVersionContract,
  ) {}

  async execute(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity> {
    this.logger.info(`Updating agency with id ${id}`);

    const agency = await this.agencyRepository.update(id, data);
    await this.agencyVersionContract.updateVersion(agency);

    this.logger.info(`Agency with id ${id} updated`);

    return agency;
  }
}
```

Regras:

- Um use-case por ação.
- Um método público `execute`.
- Use-case orquestra, mas não conhece TypeORM diretamente.
- Use-case chama repository e contracts.
- Use-case deve logar começo e fim.
- Use-case deve ser pequeno. Se crescer, extraia uma regra coesa para service ou outro use-case.
- Não criar service facade genérico se o router pode chamar use-cases diretamente.

## Repositories

Repository encapsula TypeORM.

Padrão:

```ts
@Injectable()
export class AgencyRepository {
  constructor(
    @InjectRepository(AgencyEntity)
    private readonly repository: Repository<AgencyEntity>,
    private readonly logger: PinoLogger,
  ) {}

  async findById(id: UUID): Promise<AgencyEntity> {
    this.logger.info(`Querying agency with id ${id}`);

    const agency = await this.repository.findOne({ where: { id } });

    if (!agency) {
      this.logger.error(`Agency with id ${id} not found`);
      throw new NotFoundException(`Agency with id ${id} not found`);
    }

    this.logger.info(`Agency with id ${id} found`);

    return agency;
  }
}
```

Regras:

- `@InjectRepository` somente aqui.
- Repository conhece relations, transactions e query builders.
- Repository lança `NotFoundException` quando uma entidade obrigatória não existe.
- Repository retorna entidades.
- Repository loga antes e depois das operações relevantes.
- Use `QueryDeepPartialEntity<Entity>` quando `repository.update` exigir compatibilidade de tipo.
- Centralize arrays de relations quando repetidos, como `AGENT_RELATIONS`.

## Contracts e Adapters

Use contract quando o módulo depende de algo fora do seu domínio.

Padrão de contract:

```ts
export abstract class AgencyVersionContract {
  abstract createVersion(data: AgencyEntity): Promise<void>;
  abstract updateVersion(data: AgencyEntity): Promise<void>;
}
```

Padrão de adapter:

```ts
@Injectable()
export class AgencyVersionAdapter implements AgencyVersionContract {
  constructor(
    private readonly createVersionUseCase: CreateVersionUseCase,
    private readonly updateVersionUseCase: UpdateVersionUseCase,
  ) {}

  async createVersion(data: AgencyEntity): Promise<void> {
    await this.createVersionUseCase.execute({
      agencyId: data.id,
      snapshotJson: Object.fromEntries(Object.entries(data)),
      isCurrent: true,
      version: 0,
    });
  }
}
```

Binding no module:

```ts
{
  provide: AgencyVersionContract,
  useClass: AgencyVersionAdapter,
}
```

Regras:

- Contract é abstract class, não interface.
- Contract fica em `domain/contracts`.
- Adapter fica em `outbound/adapters`.
- Adapter implementa contract.
- Adapter traduz a chamada para o outro módulo/recurso.
- O use-case depende do contract, não do adapter.
- Evite `@Inject(Contract)` em constructor quando Nest consegue resolver por type metadata e provider está registrado.

## Mappers

Use mapper quando existe tradução entre descoberta/payload externo e shape persistido ou interno.

Exemplo:

```ts
@Injectable()
export class McpToolMapper {
  normalizeMcpName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }

  toToolName(mcp: McpEntity, sourceName: string): string {
    return `${this.normalizeMcpName(mcp.name)}_${sourceName}`;
  }
}
```

Regras:

- Mapper fica em `outbound/mappers`.
- Mapper deve ser determinístico.
- Mapper não deve chamar repository.
- Mapper não deve conter regra de negócio com efeito colateral.

## Modules

Module registra tudo que o Nest precisa para resolver DI.

Padrão:

```ts
@Module({
  imports: [TypeOrmModule.forFeature([AgentEntity])],
  providers: [
    AgentRouter,
    AgentRepository,
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
  ],
})
export class AgentsModule {}
```

Quando há adapter/contract:

```ts
@Module({
  imports: [TypeOrmModule.forFeature([AgencyEntity]), AgencyVersionsModule],
  providers: [
    AgencyRouter,
    AgencyRepository,
    CreateAgencyUseCase,
    {
      provide: AgencyVersionContract,
      useClass: AgencyVersionAdapter,
    },
  ],
})
export class AgencyModule {}
```

Regras:

- Registre a entity própria em `TypeOrmModule.forFeature`.
- Importe outro módulo somente quando um adapter depende dos use-cases dele.
- Registre router como provider.
- Registre use-cases diretamente.
- Registre repositories diretamente.
- Registre seeds quando o módulo tem bootstrap data.
- Não use `forwardRef`. Se precisar disso, o boundary do domínio está errado.

## Logging

Use `PinoLogger` em routers, use-cases, repositories e adapters que executam operação relevante.

Padrão mínimo:

- Log no começo da operação com ids ou parâmetros úteis.
- Log no fim com ids, count ou status.
- Log de erro quando o erro é detectado localmente.

Exemplos:

```ts
this.logger.info(`Querying agent with id ${id}`);
this.logger.info(`Agent with id ${id} found`);
this.logger.error(`Agency with id ${id} not found`);
this.logger.info({ mcpId, count: tools.length }, 'MCP connected');
```

Práticas:

- Prefira logs estruturados quando há múltiplos campos: `{ mcpId, count }`.
- Evite logar segredo, token, API key ou env completo.
- Evite logar payloads grandes demais. Quando necessário, logue id, count e campos de diagnóstico.
- Use mensagens consistentes: `Querying`, `Creating`, `Updating`, `Deleting`, `Found`, `Created`, `Updated`, `Deleted`, `Connected`, `Disconnected`.

## Erros

Padrão atual:

- Repository lança `NotFoundException` quando lookup obrigatório falha.
- Adapter pode lançar `InternalServerErrorException` ou erro específico quando configuração externa é inválida.
- Use-case pode retornar payload de erro somente quando a operação é uma ferramenta/execução que precisa falhar de forma recuperável, como `ExecuteMcpToolUseCase`.

Regras:

- Não esconda erro de persistência no repository.
- Não transforme erro em string se a API espera exception.
- Para execução de tool, retornar `{ error: string }` é aceitável porque isso volta para o agente/modelo como resultado de tool.
- Para CRUD tRPC, preferir exceptions NestJS.

## UUID e Tipagem

Regras:

- Use `UUID` de `node:crypto` para ids internos.
- Use `UuidSchema` em inputs de router.
- Quando uma fronteira externa ainda fornece `string`, converta na borda mais externa possível.
- Evite espalhar casts. Se necessário, centralize no adapter/router/repository boundary.

## Relações e Ownership

Regra principal: um módulo deve possuir sua persistência principal.

Exemplos:

- `agents` possui `AgentEntity`.
- `agency-versions` possui `AgencyVersionEntity`.
- `tool-call-permissions` possui `ToolCallPermissionEntity`.
- `mcps` possui `McpEntity`.

Quando outro módulo precisa acionar comportamento desse owner, use contract + adapter.

Exemplo:

- `agencies` não deve saber detalhes do repository de versões. Ele chama `AgencyVersionContract`.

## Seeds

Seeds ficam em:

```txt
outbound/seed/
```

Exemplo:

- `agents/outbound/seed/agents.seed.ts`
- `agents/outbound/seed/agent-system.prompts.ts`

Regras:

- Seed é infraestrutura/bootstrap, portanto outbound.
- Seed pode usar repositories/use-cases se precisar criar dados no padrão do módulo.
- Seed deve ser idempotente.
- Dados default conhecidos devem ser identificáveis por nome/código estável.

## Persistência SQLite Local

O Lilka usa TypeORM com `synchronize: false` no runtime local.

Consequência:

- Alterar entity não basta para atualizar a base local.
- Mudanças de schema precisam de evolução explícita do bootstrap/migração local.
- Sempre verifique se existe um mecanismo ativo para criar/alterar as tabelas necessárias.

Prática:

- Ao criar/remover coluna, tabela, índice ou constraint, atualize o caminho de bootstrap SQLite correspondente.
- Ao refatorar uma tabela para JSON na entity principal, planeje migração dos dados existentes se eles importarem.

## Validação

Validação de formato:

- Fica em Zod schemas no DTO.
- Exemplo: `name: z.string().min(1)`, `id: UuidSchema`.

Validação de regra de negócio:

- Fica em use-case ou domain service.
- Exemplo: verificar permissão, estado, versão atual, recurso conectado.

Não misture:

- Zod não deve decidir regra de negócio que depende de banco.
- Repository não deve decidir fluxo de produto além de existência/consulta/transação.

## Transactions

Use transaction no repository quando a operação é atomicamente persistente.

Exemplo em `agency-versions`:

```txt
markVersionAsCurrent:
  - desmarca versões atuais
  - marca nova versão como atual
  - atualiza AgencyEntity com snapshot
```

Regras:

- Transaction fica perto do TypeORM, normalmente no repository.
- Use-case chama um método coeso do repository.
- Evite transaction espalhada em router/use-case.

## Formato de Resposta

Padrão local:

- Router retorna entity quando o output schema derivado por `typeorm-zod` cobre o contrato.
- DTO response schema define o shape público.
- Formatters são opcionais e só entram quando há transformação real.

Use formatter quando:

- A resposta pública difere muito da entity.
- Precisa esconder campos que `omit`/`extend` não resolve de forma limpa.
- Precisa combinar dados de várias fontes em uma view.
- Precisa preservar compatibilidade de contrato enquanto a entity muda.
- O mesmo `toXResponse` passa a ser usado por mais de um router/use-case ou exige helpers privados.

Evite formatter quando:

- Ele só copia campo a campo sem transformação.
- `createEntitySchemas(...).full` já expressa a saída.
- A função `toXResponse` é pequena, local ao DTO, e existe apenas para adaptar um campo de relação opcional.

## Práticas de Escopo

Para refatorar um módulo:

1. Inventariar arquivos do módulo.
2. Inventariar consumidores reais com `rg`.
3. Comparar com `agencies`, `agency-versions`, `agents` e `commands`.
4. Remover camadas que não têm responsabilidade real.
5. Preservar router/API pública quando há consumidores.
6. Atualizar DTOs para `inbound/dtos`.
7. Migrar `toXResponse` repetido para `inbound/formatters`.
8. Atualizar module providers.
9. Rodar Biome focado.
10. Rodar typecheck/teste focado ou filtrar erros do slice quando o worktree global estiver ruidoso.

Comandos úteis:

```sh
rg -n "ModuleName|moduleRouter|UseCaseName" src test
bunx biome check src/server/lilka/<module>
bun --config=test/config/bunfig.toml test test/unit/server/lilka/modules/<module>
bunx tsc --noEmit --pretty false 2>&1 | rg "src/server/lilka/<module>|test/.*/<module>"
```

## O Que Evitar

Evite:

- `domain/types`.
- `domain/dtos` para CRUD tRPC simples.
- `inbound/response-dtos` quando `inbound/dtos` resolve tudo.
- Service facade genérico como camada obrigatória entre router e use-case.
- Adapter interno sem contract real.
- Mapper no domínio.
- Repository sendo usado diretamente pelo router.
- `@InjectRepository` fora de repository.
- `forwardRef`.
- Interfaces como DI token para contracts.
- `@Inject(AbstractContract)` sem necessidade.
- Logs com segredo.
- TypeORM access dentro de router/use-case.
- Criar entity separada para dado que é apenas detalhe JSON do aggregate.
- Refatoração que altera consumidores fora do slice sem necessidade.

## Checklist Para Novo Módulo

Use este checklist ao criar ou padronizar um módulo.

1. Criar `<module>.module.ts`.
2. Criar `domain/entities/<module>.entity.ts`.
3. Criar `domain/repositories/<module>.repository.ts`.
4. Criar use-cases necessários em `domain/use-cases`.
5. Criar `inbound/dtos/<module>.dto.ts` com `createEntitySchemas`.
6. Criar `inbound/routers/<module>.router.ts`.
7. Registrar entity em `TypeOrmModule.forFeature`.
8. Registrar router, repository e use-cases em providers.
9. Criar contract + adapter apenas se houver dependência externa.
10. Criar mapper apenas se houver tradução real.
11. Adicionar logs em router/use-case/repository/adapter.
12. Atualizar schema SQLite/migração local quando entity mudar.
13. Rodar Biome focado.
14. Rodar teste/typecheck focado.

## Exemplos de Referência

### CRUD Enxuto

Use como referência:

- `src/server/lilka/agencies`
- `src/server/lilka/agents`
- `src/server/lilka/commands`

Características:

- Entity TypeORM no domínio.
- Repository com TypeORM.
- Use-cases diretos.
- Router tRPC fino.
- DTO em `inbound/dtos`.

### Versionamento e Transação

Use como referência:

- `src/server/lilka/agency-versions`

Características:

- Snapshot persistido.
- Queries por aggregate owner.
- Transaction para trocar versão atual.
- Integração acionada por `agencies` via contract/adapter.

### Permissão Canônica

Use como referência:

- `src/server/lilka/tool-call-permissions`

Características:

- Módulo separado porque permissão tem ownership e constraints próprias.
- Entity com `@Check` e `@Unique`.
- DTO com discriminated union.

### Integração Runtime

Use como referência:

- `src/server/lilka/mcps`

Características:

- Contract para conexão runtime.
- Adapter com SDK externo.
- Timeout e cleanup no adapter.
- Mapper para nomes de tools.
- Tools como JSON dentro da entity principal quando são cache do MCP.

## Decisões Locais Registradas

- `inbound/dtos` é o local canônico dos schemas tRPC do módulo.
- `typeorm-zod` é a ponte preferida entre entity e schemas.
- Router pode retornar entity diretamente se o response schema cobrir o shape.
- Formatters não são obrigatórios no padrão atual.
- Repositories são a única camada com `@InjectRepository`.
- Use-cases expõem `execute`.
- Contracts são abstract classes.
- Adapters ficam em outbound.
- Mappers ficam em outbound.
- Seeds ficam em outbound.
- Uma segunda entity só é criada quando há ciclo de vida/ownership persistente próprio.
- Validação focada no slice é aceitável quando o repo tem ruído global não relacionado.
