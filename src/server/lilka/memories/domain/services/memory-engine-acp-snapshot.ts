import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { isolatedAcpExecutableFingerprint } from '@/server/shared/helpers/acp-executable-identity.helper';
import { assertSafeLearningPayload } from '@/server/shared/helpers/learning-payload-safety.helper';
import type { CurationStageBindings } from '../history.types';

export async function captureMemoryAcpSnapshot(manager: EntityManager, agent: AgentEntity) {
  const first = agent.executionSequence?.[0];
  const id = first?.type === 'acp' ? first.id : !first ? agent.acpProvider?.id : null;
  if (!id) return undefined;
  const provider = await manager.findOneBy(AcpProviderEntity, { id });
  if (!provider?.command.trim()) throw new Error('Frozen ACP provider unavailable');
  const options = z.record(z.string(), z.union([z.string(), z.boolean()])).parse(agent.acpOptions ?? {});
  assertSafeLearningPayload({ command: provider.command, args: provider.args ?? [], options });
  // Environment values/credentials are never persisted. A one-way digest detects
  // behavioral or credential drift; execution resolves the current values.
  const executable = isolatedAcpExecutableFingerprint(provider.command);
  const config = {
    executable,
    providerId: provider.id,
    registryId: provider.registryId ?? null,
    command: provider.command,
    args: provider.args ?? [],
    environmentDigest: createHash('sha256')
      .update(JSON.stringify(Object.entries(provider.envData ?? {}).sort(([a], [b]) => a.localeCompare(b))))
      .digest('hex'),
    agentType: agent.type,
    options,
  };
  return { providerId: provider.id, configDigest: createHash('sha256').update(JSON.stringify(config)).digest('hex'), options };
}
export async function resolveMemoryAcpSnapshot(
  manager: EntityManager,
  agent: AgentEntity,
  snapshot: NonNullable<CurationStageBindings[number]['acpSnapshot']>,
) {
  const current = await captureMemoryAcpSnapshot(manager, agent);
  if (!current || current.providerId !== snapshot.providerId || current.configDigest !== snapshot.configDigest)
    throw new Error('Frozen ACP executor dependency changed');
  const provider = await manager.findOneBy(AcpProviderEntity, { id: snapshot.providerId as never });
  if (!provider) throw new Error('Frozen ACP provider unavailable');
  return provider;
}
