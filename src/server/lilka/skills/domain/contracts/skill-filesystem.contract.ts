export abstract class SkillFilesystemContract {
  abstract syncSkillToFilesystem(skillName: string, files: { path: string; content: string }[]): Promise<void>;
  abstract removeSkillDirectory(skillName: string): Promise<void>;
  abstract readSkillDirectory(dirPath: string): Promise<{ path: string; content: string }[]>;
}
