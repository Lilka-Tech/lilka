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
