import type { UpdateAgencyInput } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import type { DirectoryEntry } from '@/server/lilka/filesystem/domain/dtos/filesystem.dto';
import type { CreateTriggerInput, TriggerDto } from '@/server/lilka/triggers/domain/dtos/trigger.dto';

export type AgencyOutputFormat = NonNullable<UpdateAgencyInput['outputFormat']>;

export interface AgencyFormState {
  name: string;
  description: string;
  outputPath: string;
  outputFormat: AgencyOutputFormat;
  parentAgencyId: string;
  triggerFolder: string;
  enableDirectChat: boolean;
}

export interface TriggerFormState {
  folderPath: string;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string;
}

export const EMPTY_TRIGGER_FORM: TriggerFormState = {
  folderPath: '',
  isActive: true,
  watchForAdditions: true,
  watchForModifications: false,
  filePattern: '',
};

export function createAgencyFormState(agency: AgencyResponse): AgencyFormState {
  return {
    name: agency.name,
    description: agency.description,
    outputPath: agency.outputPath ?? '',
    outputFormat: (agency.outputFormat as AgencyOutputFormat | undefined) ?? 'md',
    parentAgencyId: agency.parentAgency?.id ?? '',
    triggerFolder: agency.triggerFolder ?? '',
    enableDirectChat: agency.enableDirectChat ?? false,
  };
}

export function createTriggerFormState(trigger?: TriggerDto | null): TriggerFormState {
  if (!trigger) {
    return { ...EMPTY_TRIGGER_FORM };
  }

  return {
    folderPath: trigger.folderPath ?? '',
    isActive: trigger.isActive ?? true,
    watchForAdditions: trigger.watchForAdditions ?? true,
    watchForModifications: trigger.watchForModifications ?? false,
    filePattern: trigger.filePattern ?? '',
  };
}

export function buildAgencyUpdateInput(id: string, form: AgencyFormState): UpdateAgencyInput {
  return {
    id,
    name: form.name,
    description: form.description,
    outputPath: form.outputPath,
    outputFormat: form.outputFormat,
    parentAgencyId: form.parentAgencyId || undefined,
    triggerFolder: form.triggerFolder || undefined,
    enableDirectChat: form.enableDirectChat,
  };
}

export function buildTriggerMutationInput(agencyId: string, form: TriggerFormState): CreateTriggerInput {
  return {
    type: 'file-watch' as const,
    folderPath: form.folderPath,
    agencyId,
    isActive: form.isActive,
    watchForAdditions: form.watchForAdditions,
    watchForModifications: form.watchForModifications,
    filePattern: form.filePattern || undefined,
  };
}

export function findAgencyTrigger(triggers: TriggerDto[] | undefined, agencyId: string): TriggerDto | undefined {
  return triggers?.find((trigger) => trigger.agencyId === agencyId);
}

export function buildChildBrowsePath(currentPath: string, entryName: string): string {
  if (currentPath === '~') return `~/${entryName}`;
  if (currentPath === '/') return `/${entryName}`;
  return `${currentPath}/${entryName}`;
}

export function buildParentBrowsePath(currentPath: string): string {
  if (currentPath === '~') return '~';
  return currentPath.split('/').slice(0, -1).join('/') || '/';
}

export function listDirectoryFolders(entries: DirectoryEntry[] | undefined, currentPath: string): Array<{ name: string; path: string }> {
  return (entries ?? [])
    .filter((entry) => entry.isDirectory)
    .map((entry) => ({
      name: entry.name,
      path: buildChildBrowsePath(currentPath, entry.name),
    }));
}
