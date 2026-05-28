import { Injectable } from '@nestjs/common';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import { RemoteSkillImportService } from '../../../domain/services/remote-skill-import.service';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';
import type { SkillCatalogResult } from '../../../domain/types/skill-catalog.types';

const HUGGING_FACE_SKILLS = [
  { name: 'hf-cli', description: 'Hub operations via the Hugging Face CLI: download, upload, manage repos, and run jobs.' },
  { name: 'huggingface-datasets', description: 'Explore Hugging Face datasets, paginate rows, search text, and apply filters.' },
  { name: 'huggingface-llm-trainer', description: 'Train or fine-tune LLMs with TRL on Hugging Face Jobs.' },
  { name: 'huggingface-vision-trainer', description: 'Train object detection and image classification models.' },
  { name: 'huggingface-community-evals', description: 'Run evaluations against models on the Hugging Face Hub.' },
  { name: 'huggingface-trackio', description: 'Track and visualize ML training experiments with Trackio.' },
  { name: 'huggingface-papers', description: 'Look up and read Hugging Face paper pages in markdown.' },
  { name: 'huggingface-paper-publisher', description: 'Publish and manage research papers on the Hub.' },
  { name: 'huggingface-tool-builder', description: 'Build reusable scripts for Hugging Face API operations.' },
  { name: 'gradio', description: 'Build Gradio web UIs and demos.' },
  { name: 'transformers-js', description: 'Run ML models in JavaScript and TypeScript with WebGPU or WASM.' },
];

@Injectable()
export class HuggingFaceSkillCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'huggingface' as const;

  constructor(private readonly remoteSkillImportService: RemoteSkillImportService) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    const query = options.query.trim().toLowerCase();
    if (query.length < 2) return [];
    return HUGGING_FACE_SKILLS.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(query))
      .slice(0, options.limit)
      .map((skill) => ({
        ref: SkillCatalogRefService.build(this.source, skill.name),
        name: skill.name,
        description: skill.description,
        source: this.source,
        installed: false,
        url: `https://github.com/huggingface/skills/tree/main/${skill.name}`,
      }));
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    const parsed = SkillCatalogRefService.parse(ref);
    const skill = HUGGING_FACE_SKILLS.find((item) => item.name === parsed.id);
    const result = await this.remoteSkillImportService.importFromGitHub({
      repo: 'huggingface/skills',
      skillName: parsed.id,
      displayName: parsed.id,
      description: skill?.description,
    });
    return { skillId: result.skillId };
  }
}
