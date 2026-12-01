import { z } from 'zod';
import { DOTAGENTS_SCHEMA_VERSION } from './dotagents-schemas';
import { omitDefaults, parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DotAgentsKnowledgeLabSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    tags: z.array(z.string().min(1)).default([]),
    status: z.enum(['active', 'archived']).default('active'),
    is_default: z.boolean().default(false),
    auto_ingest_conversations: z.boolean().default(false),
    created_at: z.string().min(1).optional(),
    updated_at: z.string().min(1).optional(),
  })
  .passthrough();

export type DotAgentsKnowledgeLabDocument = z.infer<typeof DotAgentsKnowledgeLabSchema>;

const KNOWLEDGE_LAB_DEFAULTS: Record<string, unknown> = {
  description: null,
  tags: [],
  status: 'active',
  is_default: false,
  auto_ingest_conversations: false,
};

const KNOWLEDGE_LAB_MANAGED_KEYS = [
  'schema',
  'name',
  'description',
  'tags',
  'status',
  'is_default',
  'auto_ingest_conversations',
  'created_at',
  'updated_at',
] as const;

export function parseKnowledgeLabYaml(source: string): DotAgentsKnowledgeLabDocument {
  return DotAgentsKnowledgeLabSchema.parse(parseYamlObject(source));
}

export function serializeKnowledgeLabYaml(doc: DotAgentsKnowledgeLabDocument, existingSource?: string | null): string {
  const compact = omitDefaults({ ...doc, schema: doc.schema ?? DOTAGENTS_SCHEMA_VERSION }, KNOWLEDGE_LAB_DEFAULTS);
  compact.schema = doc.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = doc.name;
  return serializeYamlObject(compact, {
    existingSource,
    managedKeys: KNOWLEDGE_LAB_MANAGED_KEYS,
  });
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
