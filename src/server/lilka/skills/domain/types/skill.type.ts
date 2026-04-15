import type { z } from 'zod';
import type { SkillDto } from '../dtos/skill.dto';

export type SkillCreateData = z.infer<typeof SkillDto.CreateInput> & {
  /** @deprecated Used only by SkillsRegistry migration. Will be removed with the column. */
  promptTemplate?: string;
};

export type SkillUpdateData = z.infer<typeof SkillDto.UpdateInput> & {
  /** @deprecated Used only by SkillsRegistry migration. Will be removed with the column. */
  promptTemplate?: string;
};

export type SkillFileCreateData = z.infer<typeof SkillDto.CreateSkillFileInput>;
export type SkillFileUpdateData = z.infer<typeof SkillDto.UpdateSkillFileInput>;

/** Minimal skill shape consumed by the file-sync service when creating default files. */
export interface SkillRecord {
  id: string;
  name: string;
  description?: string;
  promptTemplate?: string;
}

/** Script manifest entry consumed by SkillScriptService. */
export interface ManifestScript {
  name: string;
  description: string;
  entrypoint: string;
  arguments: { name: string; type: string; required: boolean; description: string }[];
}

/** Persistence payload used by SkillGroupRepository. */
export interface SkillGroupCreatePayload {
  name: string;
  description?: string;
  icon?: string;
}

export interface SkillGroupUpdatePayload {
  name?: string;
  description?: string;
  icon?: string;
}
