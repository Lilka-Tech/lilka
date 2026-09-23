import { createHash } from 'node:crypto';
import type { Repository } from 'typeorm';
import { z } from 'zod';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import { DecisionEngineEntity } from '../entities/decision-engine.entity';

const MetadataSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(2_000),
  revision: z.number().int().min(1),
});

/** Rebuild a reusable project Engine from a portable Agent without carrying local IDs. */
export async function ensurePortableDecisionEngine(
  repository: Repository<DecisionEngineEntity>,
  projectId: string,
  metadata: { name: string; description: string; revision: number },
  graph: DecisionGraphV1,
): Promise<string> {
  metadata = MetadataSchema.parse(metadata);
  const sameName = await repository.findOneBy({ projectId, name: metadata.name });
  if (sameName && JSON.stringify(sameName.graph) === JSON.stringify(graph)) return sameName.id;
  const digest = createHash('sha256').update(JSON.stringify(graph)).digest('hex').slice(0, 8);
  const name = sameName ? `${metadata.name} (importada ${digest})` : metadata.name;
  const matching = await repository.findOneBy({ projectId, name });
  if (matching && JSON.stringify(matching.graph) === JSON.stringify(graph)) return matching.id;
  const saved = await repository.save({
    name,
    description: metadata.description,
    projectId,
    isDefault: false,
    revision: Math.max(1, metadata.revision),
    graph: structuredClone(graph),
  });
  return saved.id;
}
