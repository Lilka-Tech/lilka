import { BadRequestException } from '@nestjs/common';

export function assertAgentProjectScope(agent: { scopeType?: string; scopeProjectId?: string | null }, projectId?: string | null): void {
  if (agent.scopeType === 'project' && !agent.scopeProjectId) {
    throw new BadRequestException('O agente de projeto está sem proprietário configurado.');
  }
  if (agent.scopeProjectId && agent.scopeProjectId !== projectId) {
    throw new BadRequestException('O agente pertence a outro projeto. Importe uma cópia para usá-lo aqui.');
  }
}
