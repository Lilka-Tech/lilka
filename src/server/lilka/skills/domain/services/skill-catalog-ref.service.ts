import type { SkillCatalogSource } from '../types/skill-catalog.types';

export type ParsedSkillCatalogRef = {
  source: SkillCatalogSource;
  id: string;
};

export class SkillCatalogRefService {
  static build(source: SkillCatalogSource, id: string): string {
    return `${source}:${encodeURIComponent(id)}`;
  }

  static parse(ref: string): ParsedSkillCatalogRef {
    const separator = ref.indexOf(':');
    if (separator === -1) {
      throw new Error(`Invalid skill ref: ${ref}`);
    }
    let source = ref.slice(0, separator) as SkillCatalogSource;
    const id = decodeURIComponent(ref.slice(separator + 1));

    if ((source as string) === 'marketplace' || source === 'lilka-marketplace') {
      source = 'skillregistry';
    }

    if (!['installed', 'skills-sh', 'huggingface', 'skillregistry'].includes(source)) {
      throw new Error(`Unsupported skill source: ${source}`);
    }
    if (!id) {
      throw new Error(`Invalid skill ref: ${ref}`);
    }
    return { source, id };
  }
}
