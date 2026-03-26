export interface OnlineSkill {
  name: string;
  description?: string;
  repo: string;
}

export interface CreateSkillForm {
  name: string;
  description: string;
  promptTemplate: string;
}

export interface SkillFile {
  id: string;
  path: string;
  content: string;
}

export interface OpenTab {
  fileId: string;
  path: string;
  isDirty: boolean;
}
