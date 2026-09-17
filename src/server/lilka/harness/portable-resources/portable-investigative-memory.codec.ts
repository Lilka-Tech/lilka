import { z } from 'zod';
import { parsePortableMarkdown, serializePortableMarkdown } from './portable-markdown';

const InvestigativeMemoryMetadataSchema = z
  .object({
    id: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(500),
    'lilka-schema': z.literal(1),
    provenance: z.array(z.string().trim().min(1).max(500)).default([]),
    deleted: z.boolean().default(false),
    'updated-at': z.string().datetime(),
  })
  .passthrough();

export type PortableInvestigativeMemory = {
  metadata: z.infer<typeof InvestigativeMemoryMetadataSchema>;
  content: string;
};

export const PortableInvestigativeMemoryCodec = {
  parse(source: string): PortableInvestigativeMemory {
    const document = parsePortableMarkdown(source, InvestigativeMemoryMetadataSchema);
    return { metadata: document.attributes, content: document.body };
  },
  serialize(value: PortableInvestigativeMemory): string {
    return serializePortableMarkdown(value.metadata, value.content);
  },
};
