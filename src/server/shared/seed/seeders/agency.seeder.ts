import { Injectable, Logger } from '@nestjs/common';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { AGENCY_FIXTURES } from '../fixtures/agencies.fixture';
import type { Seeder } from '../seed.types';

/**
 * Semente agências padrão do seed demo.
 *
 * Idempotência: checa por `name` em `QueryAgenciesUseCase.execute()`. Se
 * já existir, skip.
 *
 * Pré-condição: `AgentSeeder` deve ter rodado antes. O fixture declara
 * `agentNames` — se qualquer agente referenciado não existir, o seeder
 * joga um erro explícito com a mensagem "Run AgentSeeder first".
 *
 * Nota de domínio: `CreateAgencyUseCase` cria apenas o shell da agência
 * + 2 steps placeholders (Entrypoint/Output). Este seeder NÃO faz wiring
 * de `agentId` nos steps — fica para uma task posterior. A existência
 * dos agentes é validada apenas como garantia de consistência do seed.
 */
@Injectable()
export class AgencySeeder implements Seeder {
  readonly name = 'AgencySeeder';
  readonly scope = 'agencies' as const;
  private readonly logger = new Logger(AgencySeeder.name);

  constructor(
    private readonly queryAgencies: QueryAgenciesUseCase,
    private readonly createAgency: CreateAgencyUseCase,
    private readonly queryAgents: QueryAgentsUseCase,
  ) {}

  async run(): Promise<void> {
    const existingAgencies = await this.queryAgencies.execute();
    const existingNames = new Set(existingAgencies.map((a) => a.name));

    const agents = await this.queryAgents.execute();
    const agentByName = new Map(agents.map((a) => [a.name, a.id]));

    for (const fixture of AGENCY_FIXTURES) {
      if (existingNames.has(fixture.name)) {
        this.logger.log(`skip: agency "${fixture.name}" already exists`);
        continue;
      }

      // Valida que todos os agentes referenciados existem. Não faz wiring.
      for (const agentName of fixture.agentNames) {
        if (!agentByName.has(agentName)) {
          throw new Error(
            `Agency "${fixture.name}" references missing agent "${agentName}". Run AgentSeeder first.`,
          );
        }
      }

      await this.createAgency.execute({
        name: fixture.name,
        description: fixture.description,
        outputFormat: 'md',
        enableDirectChat: false,
      });
      this.logger.log(
        `created agency "${fixture.name}" (agent-to-step wiring deferred; references: ${fixture.agentNames.join(
          ', ',
        )})`,
      );
    }
  }

  async clear(): Promise<void> {
    // Demo-ready seed: clear é best-effort. No-op — use ferramentas de DB.
    const names = AGENCY_FIXTURES.map((f) => f.name).join(', ');
    this.logger.warn(`clear() no-op for AgencySeeder (would affect: ${names}). Use DB tools.`);
  }
}
