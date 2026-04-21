import { Injectable } from '@nestjs/common';
import type { SkillEntity } from '../entities/skill.entity';

/**
 * Regex patterns that identify skill names consistently used for test/junk data.
 * Applied case-insensitively. Keep this list tight to avoid hiding legitimate
 * user skills.
 */
const INVALID_NAME_PATTERNS: RegExp[] = [
  /^re+s+$/i, // resss, resssss, ress…
  /^sk-.+-loop[^\w]*$/i, // sk-ralph-loop, sk-ralph-loop=>, sk-foo-loop#
];

const MIN_NAME_LENGTH = 3;
const MIN_DESCRIPTION_LENGTH = 5;

/**
 * Centralised rules for deciding whether a skill row is considered "invalid"
 * (legacy test/junk data created before name/description validation was
 * tightened). Used both by `QuerySkillsUseCase` for hide-by-default filtering
 * and can be reused by cleanup tooling.
 */
@Injectable()
export class SkillValidatorService {
  isInvalid(skill: Pick<SkillEntity, 'name' | 'description'>): boolean {
    const name = (skill.name ?? '').trim();
    const description = (skill.description ?? '').trim();

    if (name.length < MIN_NAME_LENGTH) return true;
    if (description.length < MIN_DESCRIPTION_LENGTH) return true;
    if (description === '>' || description === '=>') return true;

    for (const pattern of INVALID_NAME_PATTERNS) {
      if (pattern.test(name)) return true;
    }
    return false;
  }
}
