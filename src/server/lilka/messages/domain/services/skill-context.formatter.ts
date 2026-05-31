export type SkillMetadataSource = {
  name: string;
  description: string;
  files?: Array<{ path: string }>;
};

export function formatDirectSkillMetadata(skills: SkillMetadataSource[]): string {
  if (!skills.length) return '';

  const blocks = skills.map((skill) => {
    const filePaths = (skill.files ?? []).map((file) => file.path).filter(Boolean);
    const filesLine = filePaths.length > 0 ? `Arquivos: ${filePaths.join(', ')}` : '';

    return [`## ${skill.name}`, skill.description, filesLine].filter(Boolean).join('\n');
  });

  return ['Skills disponíveis neste agente:', ...blocks].join('\n\n');
}
