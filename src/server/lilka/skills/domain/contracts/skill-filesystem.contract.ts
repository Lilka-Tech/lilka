export type SkillDirectoryChange = {
  previousName?: string | null;
  reuseIdentical?: boolean;
  overwriteExisting?: boolean;
  sourceRevision?: string | (() => Promise<string | undefined>);
  nextName?: string | null;
  files: { path: string; content: string }[];
};

export abstract class SkillFilesystemContract {
  abstract hasCurrentRevision(skillName: string, sourceRevision: string): Promise<boolean>;
  abstract changeSkillDirectory<T>(change: SkillDirectoryChange, commit: () => Promise<T>): Promise<T>;
  abstract syncSkillToFilesystem(
    skillName: string,
    files: { path: string; content: string }[],
    options?: { reuseIdentical?: boolean; sourceRevision?: string },
  ): Promise<void>;
  abstract removeSkillDirectory(skillName: string): Promise<void>;
  abstract readSkillDirectory(dirPath: string): Promise<{ path: string; content: string }[]>;
}
