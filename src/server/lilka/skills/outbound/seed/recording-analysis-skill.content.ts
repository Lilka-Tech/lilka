import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const RECORDING_ANALYSIS_SKILL_CONTENT = readFileSync(join(__dirname, 'content', 'recording-analysis.skill.md'), 'utf8').trimEnd();
