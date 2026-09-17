import {
  PortableAgencyConfigSchema,
  PortableAgencyMetadataSchema,
  PortableAgentConfigSchema,
  PortableAgentMetadataSchema,
  PortableGuideMetadataSchema,
  type PortableAgencyConfig,
  type PortableAgencyMetadata,
  type PortableAgentConfig,
  type PortableAgentMetadata,
  type PortableGuideMetadata,
} from './portable-resource.schemas';
import { extractTypedJsonSection, parsePortableMarkdown, serializePortableMarkdown, typedJsonSection } from './portable-markdown';

export type PortableAgentDocument = { metadata: PortableAgentMetadata; systemPrompt: string; config: PortableAgentConfig };
export type PortableAgencyDocument = { metadata: PortableAgencyMetadata; config: PortableAgencyConfig };
export type PortableGuideDocument = { metadata: PortableGuideMetadata; content: string };

function section(markdown: string, heading: string, nextHeading?: string): string {
  const start = markdown.indexOf(`# ${heading}\n`);
  if (start < 0) throw new Error(`Missing ${heading} section`);
  const from = start + heading.length + 3;
  const end = nextHeading ? markdown.indexOf(`\n# ${nextHeading}\n`, from) : -1;
  return markdown.slice(from, end < 0 ? undefined : end).trim();
}

export const PortableAgentCodec = {
  parse(source: string): PortableAgentDocument {
    const document = parsePortableMarkdown(source, PortableAgentMetadataSchema);
    return {
      metadata: document.attributes,
      systemPrompt: section(document.body, 'System prompt', 'Lilka configuration'),
      config: PortableAgentConfigSchema.parse(extractTypedJsonSection(document.body, 'lilka-agent-config')),
    };
  },
  serialize(value: PortableAgentDocument): string {
    return serializePortableMarkdown(
      value.metadata,
      `# System prompt\n\n${value.systemPrompt.trim()}\n\n# Lilka configuration\n\n${typedJsonSection('lilka-agent-config', value.config)}`,
    );
  },
};

export const PortableAgencyCodec = {
  parse(source: string): PortableAgencyDocument {
    const document = parsePortableMarkdown(source, PortableAgencyMetadataSchema);
    return { metadata: document.attributes, config: PortableAgencyConfigSchema.parse(extractTypedJsonSection(document.body, 'lilka-agency-config')) };
  },
  serialize(value: PortableAgencyDocument): string {
    return serializePortableMarkdown(value.metadata, `# Lilka workflow\n\n${typedJsonSection('lilka-agency-config', value.config)}`);
  },
};

export const PortableGuideCodec = {
  parse(source: string): PortableGuideDocument {
    const document = parsePortableMarkdown(source, PortableGuideMetadataSchema);
    return { metadata: document.attributes, content: document.body };
  },
  serialize(value: PortableGuideDocument): string {
    return serializePortableMarkdown(value.metadata, value.content);
  },
};
