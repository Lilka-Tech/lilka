export type SkillInstructionSource = {
  name: string;
  description: string;
  files?: Array<{ path: string; content?: string | null }>;
};

function isSkillMarkdown(path: string): boolean {
  return path.split(/[\\/]/).pop()?.toLowerCase() === 'skill.md';
}

export function formatDirectSkillInstructions(skills: SkillInstructionSource[]): string {
  if (!skills.length) return '';

  const blocks = skills.map((skill) => {
    const skillMarkdown = (skill.files ?? []).find((file) => isSkillMarkdown(file.path));
    const content = skillMarkdown?.content;
    const instructionBlock = content?.trim() ? `### SKILL.md\n${content}` : '';

    return [`## ${skill.name}`, skill.description, instructionBlock].filter(Boolean).join('\n\n');
  });

  return ['Skills disponíveis neste agente:', ...blocks].join('\n\n');
}
