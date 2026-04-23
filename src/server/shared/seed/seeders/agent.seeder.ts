import { Injectable, Logger } from '@nestjs/common';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { AGENT_FIXTURES } from '../fixtures/agents.fixture';
import type { Seeder } from '../seed.types';

/**
 * Semente agentes padrão do seed demo.
 *
 * Idempotência: checa por `name` em `QueryAgentsUseCase.execute()`. Se já
 * existir, skip.
 *
 * Resolução:
 * - `modelName` → `modelId` via `QueryModelsUseCase`. Se não achar, passa
 *   `modelId: undefined` (o campo é opcional no domínio).
 * - `toolNames` → `toolPermissions: [{ toolId }]` via `QueryToolsUseCase`.
 *   Se algum tool não existir, loga warn e ignora apenas ele (não bloqueia
 *   a criação do agente).
 */
@Injectable()
export class AgentSeeder implements Seeder {
  readonly name = 'AgentSeeder';
  readonly scope = 'agents' as const;
  private readonly logger = new Logger(AgentSeeder.name);

  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly queryModels: QueryModelsUseCase,
    private readonly queryTools: QueryToolsUseCase,
  ) {}

  async run(): Promise<void> {
    const existing = await this.queryAgents.execute();
    const existingNames = new Set(existing.map((a) => a.name));

    const models = await this.queryModels.execute();
    const modelIdByName = new Map(models.map((m) => [m.name, m.id]));

    const tools = await this.queryTools.execute();
    const toolIdByName = new Map(tools.map((t) => [t.name, t.id]));

    for (const fixture of AGENT_FIXTURES) {
      if (existingNames.has(fixture.name)) {
        this.logger.log(`skip: agent "${fixture.name}" already exists`);
        continue;
      }

      const modelId = modelIdByName.get(fixture.modelName);
      if (fixture.modelName && !modelId) {
        this.logger.warn(
          `agent "${fixture.name}" references unknown model "${fixture.modelName}" — creating without model`,
        );
      }

      const toolPermissions = fixture.toolNames
        .map((toolName) => {
          const toolId = toolIdByName.get(toolName);
          if (!toolId) {
            this.logger.warn(
              `agent "${fixture.name}" references unknown tool "${toolName}" — skipping this tool`,
            );
            return null;
          }
          return { toolId };
        })
        .filter((p): p is { toolId: string } => p !== null);

      await this.createAgent.execute({
        name: fixture.name,
        description: fixture.description,
        systemPrompt: fixture.systemPrompt,
        temperature: fixture.temperature,
        modelId,
        toolPermissions,
      });
      this.logger.log(`created agent "${fixture.name}"`);
    }
  }

  async clear(): Promise<void> {
    // Demo-ready seed: clear é best-effort. No-op — use ferramentas de DB.
    const names = AGENT_FIXTURES.map((f) => f.name).join(', ');
    this.logger.warn(`clear() no-op for AgentSeeder (would affect: ${names}). Use DB tools.`);
  }
}
