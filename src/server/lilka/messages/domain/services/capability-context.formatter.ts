export type SkillInstructionSource = {
  id?: string;
  name: string;
  description: string;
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

export function buildDirectSkillInstructionBlocks(skills: SkillInstructionSource[]): DirectSkillInstructionBlock[] {
  return skills.map((skill, index) => {
    const skillMarkdown = selectSkillMarkdown(skill);
    const content = skillMarkdown?.content;
    const instructionBlock = content?.trim() ? `### SKILL.md\n${content}` : '';
    return {
      source: `skill:${skill.id ?? index}`,
      content: [`## ${skill.name}`, skill.description, instructionBlock].filter(Boolean).join('\n\n'),
    };
  });
}

export function formatDirectSkillInstructions(skills: SkillInstructionSource[]): string {
  if (!skills.length) return '';

  const names = skills.map((skill) => skill.name).join(', ');

  const blocks = buildDirectSkillInstructionBlocks(skills).map((block) => block.content);

  return ['Skills disponíveis neste agente:', `As seguintes skills foram dadas diretamente a este agente: ${names}.`, ...blocks].join('\n\n');
}
