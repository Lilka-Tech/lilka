export type SkillSourceResult = {
  ref: string;
  name: string;
  description: string;
  files?: Array<{ path: string; content: string }> | null;
  scripts?: Array<{ name: string; description?: string; args?: Record<string, string> }> | null;
};

export abstract class SkillSourceContract {
  abstract readonly source: string;
  abstract search(query: string, limit: number): Promise<SkillSourceResult[]>;
  abstract fetchContent(ref: string): Promise<SkillSourceResult | null>;
}
