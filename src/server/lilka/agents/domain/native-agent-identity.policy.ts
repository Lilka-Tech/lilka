import { ForbiddenException } from '@nestjs/common';
import { hasNativeAgentName, isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';

type Identity = { name?: string | null; type?: string | null; cognitiveKind?: string | null; scopeType?: string | null; scopeProjectId?: unknown };
export type NativeAgentMigrationOptions = { nativeIdentityMigration?: boolean };

export function assertCustomAgentIdentity(input: Identity): void {
  if (isNativeAgentIdentity(input))
    throw new ForbiddenException('Nome e tipo reservados aos agentes nativos do Lilka. Crie um agente personalizado com outra identidade.');
}

export function assertAgentIdentityUpdate(current: Identity, input: Identity): void {
  if (isNativeAgentIdentity(current)) {
    for (const key of ['name', 'type', 'cognitiveKind', 'scopeType', 'scopeProjectId'] as const) {
      if (input[key] !== undefined && input[key] !== current[key]) {
        throw new ForbiddenException(
          'A identidade deste agente nativo é protegida: nome, tipo e escopo não podem ser alterados. A configuração de execução permanece disponível.',
        );
      }
    }
  } else if ((input.name !== undefined && hasNativeAgentName(input.name)) || input.type === 'system') {
    throw new ForbiddenException('Nome e tipo reservados aos agentes nativos do Lilka.');
  }
}
