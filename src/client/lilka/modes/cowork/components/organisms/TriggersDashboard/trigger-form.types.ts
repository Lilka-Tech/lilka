export interface TriggerForm {
  folderPath: string;
  agencyId: string;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string;
}
