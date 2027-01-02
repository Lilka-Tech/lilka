import { type SkillPackageFile, skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
export const skillValidationDigest = (files: SkillPackageFile[]) => skillPackageVersion({ name: 'validation', description: 'v1' }, files);
