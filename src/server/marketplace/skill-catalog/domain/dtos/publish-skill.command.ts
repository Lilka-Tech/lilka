export interface PublishSkillFileCommand {
  path: string;
  content: string;
}

export interface PublishSkillScriptCommand {
  name: string;
  description?: string;
  args?: Record<string, string>;
}

export interface PublishSkillCommand {
  name: string;
  description: string;
  files: PublishSkillFileCommand[];
  scripts: PublishSkillScriptCommand[];
  version?: string;
  price: number;
  currency: string;
  tags: string[];
}
