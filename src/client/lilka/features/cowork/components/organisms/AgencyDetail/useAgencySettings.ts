import { useEffect, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/response-dtos/agency.response-dto';
import type { DirectoryEntry } from '@/server/lilka/filesystem/domain/dtos/filesystem.dto';
import type { TriggerDto } from '@/server/lilka/triggers/domain/dtos/trigger.dto';
import {
  type AgencyFormState,
  buildAgencyUpdateInput,
  buildParentBrowsePath,
  buildTriggerMutationInput,
  createAgencyFormState,
  createTriggerFormState,
  findAgencyTrigger,
  listDirectoryFolders,
  type TriggerFormState,
} from './agency-settings-form';

export function useAgencySettings(agencyId: string, agency: AgencyResponse) {
  const [showTrigger, setShowTrigger] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const utils = trpc.useUtils();
  const { data: allAgencies } = trpc.agencyRouter.queryAgencies.useQuery();
  const { data: triggers = [] } = trpc.triggerRouter.queryTriggers.useQuery();
  const existingTrigger = useMemo(() => findAgencyTrigger(triggers as TriggerDto[], agencyId), [triggers, agencyId]);

  const [agencyForm, setAgencyForm] = useState<AgencyFormState>(createAgencyFormState(agency));

  const [browsePath, setBrowsePath] = useState(agency.outputPath || '~');
  const [showBrowser, setShowBrowser] = useState(false);
  const { data: dirEntries = [] } = trpc.filesystemRouter.listDirectory.useQuery(
    { path: browsePath },
    {
      enabled: showBrowser,
    },
  );

  const [triggerForm, setTriggerForm] = useState<TriggerFormState>(createTriggerFormState());
  const directories = useMemo(() => listDirectoryFolders(dirEntries as DirectoryEntry[], browsePath), [dirEntries, browsePath]);

  useEffect(() => {
    setAgencyForm(createAgencyFormState(agency));
  }, [agency]);

  useEffect(() => {
    if (existingTrigger) {
      setTriggerForm(createTriggerFormState(existingTrigger));
      setShowTrigger(true);
      return;
    }
    setTriggerForm(createTriggerFormState(null));
    setShowTrigger(false);
  }, [existingTrigger]);

  const updateAgency = trpc.agencyRouter.updateAgency.useMutation({
    onSuccess: () => {
      utils.agencyRouter.queryAgencyById.invalidate({ id: agencyId });
      utils.agencyRouter.queryAgencies.invalidate();
      setIsDirty(false);
    },
  });

  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });

  const updateTriggerMutation = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: () => utils.triggerRouter.queryTriggers.invalidate(),
  });

  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      utils.triggerRouter.queryTriggers.invalidate();
      setTriggerForm(createTriggerFormState(null));
      setShowTrigger(false);
    },
  });

  const handleAgencyChange = (field: keyof AgencyFormState, value: string | boolean) => {
    setAgencyForm((f) => ({ ...f, [field]: value }));
    setIsDirty(true);
  };

  const handleTriggerChange = (field: keyof TriggerFormState, value: string | boolean) => {
    setTriggerForm((f) => ({ ...f, [field]: value }));
    setIsDirty(true);
  };

  const handleSave = async () => {
    await updateAgency.mutateAsync(buildAgencyUpdateInput(agencyId, agencyForm));

    if (showTrigger && triggerForm.folderPath) {
      const triggerData = buildTriggerMutationInput(agencyId, triggerForm);

      if (existingTrigger) {
        await updateTriggerMutation.mutateAsync({
          id: existingTrigger.id,
          ...triggerData,
        });
      } else {
        await createTrigger.mutateAsync(triggerData);
      }
    } else if (!showTrigger && existingTrigger) {
      await deleteTrigger.mutateAsync({ id: existingTrigger.id });
    }
  };

  const handleToggleTrigger = (checked: boolean) => {
    setShowTrigger(checked);
    setIsDirty(true);
  };

  const handleToggleBrowser = () => {
    setBrowsePath(agencyForm.outputPath || '~');
    setShowBrowser(!showBrowser);
  };

  const handleNavigateUp = () => {
    setBrowsePath(buildParentBrowsePath(browsePath));
  };

  const handleSelectDirectory = (path: string) => {
    handleAgencyChange('outputPath', path);
    setShowBrowser(false);
  };

  const parentOptions = allAgencies?.filter((a) => a.id !== agencyId) || [];

  const isSaving = updateAgency.isPending || createTrigger.isPending || updateTriggerMutation.isPending;

  return {
    agencyForm,
    triggerForm,
    showTrigger,
    isDirty,
    isSaving,
    showBrowser,
    browsePath,
    directories,
    parentOptions,
    handleAgencyChange,
    handleTriggerChange,
    handleSave,
    handleToggleTrigger,
    handleToggleBrowser,
    handleNavigateUp,
    handleSelectDirectory,
    onNavigate: setBrowsePath,
  };
}
