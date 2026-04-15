export type TriggerUpdateData = {
  id: string;
  type?: 'file-watch' | 'cron';
  folderPath?: string;
  agencyId?: string;
  isActive?: boolean;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  filePattern?: string | null;
  cronExpression?: string | null;
  timezone?: string | null;
};
