import { readSkillLearningConditions } from '@/server/lilka/skills/domain/services/skill-learning-package';
import type { ParsedUserPrompt } from '@/server/shared/types/message-generation.type';

export type SkillInstructionSource = {
  id?: string;
  name: string;
  description: string;
  discoveryOnly?: boolean;
  files?: Array<{ path: string; content?: string | null }>;
};

function isSkillMarkdown(path: string): boolean {
  return path.split(/[\\/]/).pop()?.toLowerCase() === 'skill.md';
}

function selectSkillMarkdown(skill: SkillInstructionSource): { path: string; content?: string | null } | undefined {
  const candidates = (skill.files ?? []).filter((file) => isSkillMarkdown(file.path));
  const root = candidates.find((file) => file.path.replaceAll('\\', '/').toLowerCase() === 'skill.md');
  if (root) return root;
  if (candidates.length > 1) throw new Error(`SKILL_ENTRYPOINT_AMBIGUOUS: ${skill.name}`);
  return candidates[0];
}

export type DirectSkillInstructionBlock = {
  source: `skill:${string}`;
  content: string;
};

export type DirectSkillInstructionOptions = {
  /**
   * When false (default), the `SKILL.md` body is omitted and only the skill name/description are
   * emitted. When true, the full `SKILL.md` instructions are injected. Gated per agent by
   * `AgentEntity.injectSkillMarkdown`.
   */
  includeSkillMarkdown?: boolean;
  taskText?: string;
  /** Skill bodies already delivered by the explicit user invocation. */
  suppliedSkillIds?: readonly string[];
};

export function buildDirectSkillInstructionBlocks(
  skills: SkillInstructionSource[],
  options: DirectSkillInstructionOptions = {},
): DirectSkillInstructionBlock[] {
  const includeSkillMarkdown = options.includeSkillMarkdown ?? false;
  const task = (options.taskText ?? '').normalize('NFKC').toLocaleLowerCase();
  const seenSkillIds = new Set<string>(options.suppliedSkillIds ?? []);
  const uniqueSkills = skills.filter((skill) => {
    if (!skill.id) return true;
    if (seenSkillIds.has(skill.id)) return false;
    seenSkillIds.add(skill.id);
    return true;
  });
  const candidates = uniqueSkills.map((skill) => ({
    skill,
    conditions: skill.discoveryOnly ? null : readSkillLearningConditions(skill.files ?? []),
  }));
  const applicable = candidates.filter(
    ({ conditions }) =>
      !conditions ||
      (conditions.enabled &&
        conditions.triggers.some((trigger) => task.includes(trigger.normalize('NFKC').toLocaleLowerCase())) &&
        !conditions.excludes.some((exclude) => task.includes(exclude.normalize('NFKC').toLocaleLowerCase()))),
  );
  const sameDomain = (left: string, right: string) => left.normalize('NFKC').toLocaleLowerCase() === right.normalize('NFKC').toLocaleLowerCase();
  const selected = applicable.filter(
    ({ conditions }) =>
      !conditions ||
      !applicable.some(
        (other) => other.conditions && sameDomain(other.conditions.domain, conditions.domain) && other.conditions.priority > conditions.priority,
      ),
  );
  for (const value of selected) {
    const conditions = value.conditions;
    if (conditions && selected.some((other) => other !== value && other.conditions && sameDomain(other.conditions.domain, conditions.domain)))
      throw new Error(`SKILL_PRECEDENCE_UNRESOLVED: ${conditions.domain}`);
  }
  return selected.map(({ skill, conditions }, index) => {
    if (skill.discoveryOnly) {
      return {
        source: `skill:${skill.id ?? index}`,
        content: `## ${skill.name}\n\n${skill.description}\n\nOn demand: execute_tools({ name: "read_skill", args: { ref: ${JSON.stringify(skill.id ?? skill.name)} } })`,
      };
    }
    const skillMarkdown = includeSkillMarkdown || conditions ? selectSkillMarkdown(skill) : undefined;
    const content = skillMarkdown?.content;
    if (conditions && !content?.trim()) throw new Error(`SKILL_REQUIRED_UNAVAILABLE: ${skill.name}`);
    const instructionBlock = content?.trim() ? `### SKILL.md\n${content}` : '';
    return {
      source: `skill:${skill.id ?? index}`,
      content: [
        `## ${skill.name}`,
        skill.description,
        conditions
          ? `Selected and read before execution: domain=${conditions.domain}; priority=${conditions.priority}. Follow this procedure and its validation for this task.`
          : content?.trim()
            ? 'The SKILL.md below is already supplied. Follow it when applicable; read supporting files only when needed.'
            : `Before domain work, select the applicable skill and read its SKILL.md using read_skill: execute_tools({ name: "read_skill", args: { ref: ${JSON.stringify(skill.name)} } }) (or tools.read_skill({ ref: ${JSON.stringify(skill.name)} }) inside execute_tools({ code_mode: true })). Do not claim to have followed an unread procedure.`,
        instructionBlock,
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  });
}

export function formatDirectSkillInstructions(skills: SkillInstructionSource[], options: DirectSkillInstructionOptions = {}): string {
  if (!skills.length) return '';

  const names = skills
    .filter((skill) => !skill.discoveryOnly)
    .map((skill) => skill.name)
    .join(', ');

  const blocks = buildDirectSkillInstructionBlocks(skills, options).map((block) => block.content);

  return ['Available skills on this agent:', ...(names ? [`The following skills are attached directly to this agent: ${names}.`] : []), ...blocks].join('\n\n');
}

/** Only actual skill bodies delivered in the user prompt replace system skill blocks. */
export function explicitSkillDelivery(parts: readonly ParsedUserPrompt[]): { skillIds: string[]; content: string[] } {
  const bodies = new Map<string, string>();
  for (const part of parts) {
    if (part.type !== 'file' || !part.textPreview?.trim()) continue;
    const match = /^skill:\/\/([^/]+)\/SKILL\.md$/.exec(part.url);
    if (match && !bodies.has(match[1])) bodies.set(match[1], part.textPreview);
  }
  return { skillIds: [...bodies.keys()], content: [...bodies.values()] };
}
