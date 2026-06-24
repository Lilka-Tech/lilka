import { Injectable } from '@nestjs/common';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';

@Injectable()
export class ActivatePromptVersionUseCase {
  constructor(private readonly promptVersionRepository: PromptVersionRepository) {}

  async execute(versionId: string): Promise<void> {
    const version = await this.promptVersionRepository.findById(versionId);
    if (!version) throw new Error(`Version ${versionId} not found`);

    const allVersions = await this.promptVersionRepository.findByPromptId(version.promptId);
    for (const v of allVersions) {
      if (v.id === versionId && !v.isActive) {
        await this.promptVersionRepository.update(v.id, { isActive: true });
      } else if (v.id !== versionId && v.isActive) {
        await this.promptVersionRepository.update(v.id, { isActive: false });
      }
    }
  }
}
