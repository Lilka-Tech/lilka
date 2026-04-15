export type TriggerCreateData = {
  type: 'file-watch' | 'cron';
  folderPath?: string;
  agencyId: string;
  isActive: boolean;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  filePattern?: string;
  cronExpression?: string;
  timezone?: string;
};
