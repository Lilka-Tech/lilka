import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgentService } from '../../domain/services/agent.service';

export const DEFAULT_AGENT_NAME = 'Assistente Geral';

@Injectable()
export class AgentSeed implements OnApplicationBootstrap {
  constructor(private readonly agentService: AgentService) {}

  async onApplicationBootstrap() {
    await this.seedDefaultAgent();
  }

  private async seedDefaultAgent() {
    const agents = await this.agentService.queryAgents();
    const exists = agents.some((a) => a.name === DEFAULT_AGENT_NAME);
    if (exists) return;

    await this.agentService.createAgent({
      name: DEFAULT_AGENT_NAME,
      description:
        'Agente assistente de propósito geral. Responde perguntas, ajuda com tarefas e executa comandos.',
      systemPrompt: `Você é um assistente inteligente e prestativo. Responda de forma clara, concisa e útil em português brasileiro. Quando necessário, use ferramentas disponíveis para completar tarefas.`,
      temperature: 0.7,
    });
  }
}
