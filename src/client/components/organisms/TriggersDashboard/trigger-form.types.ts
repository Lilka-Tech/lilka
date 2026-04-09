export interface FileWatchTriggerForm {
  type: 'file-watch';
  folderPath: string;
  agencyId: string;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string;
}

export interface CronTriggerForm {
  type: 'cron';
  cronExpression: string;
  timezone: string;
  agencyId: string;
  isActive: boolean;
}

export type TriggerForm = FileWatchTriggerForm | CronTriggerForm;

export const DEFAULT_FILE_WATCH_FORM: FileWatchTriggerForm = {
  type: 'file-watch',
  folderPath: '',
  agencyId: '',
  isActive: true,
  watchForAdditions: true,
  watchForModifications: false,
  filePattern: '',
};

export const DEFAULT_CRON_FORM: CronTriggerForm = {
  type: 'cron',
  cronExpression: '',
  timezone: '',
  agencyId: '',
  isActive: true,
};
