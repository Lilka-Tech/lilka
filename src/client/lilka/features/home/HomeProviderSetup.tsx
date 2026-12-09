import { useState } from 'react';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { ProvidersTab } from '@/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab';
import { t as uiText } from '@/client/lilka/i18n';
import { HomeProviderCard } from './HomeProviderCard';

/** Provider card plus the configuration dialog it opens. */
export function HomeProviderSetup() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <HomeProviderCard onConfigure={() => setOpen(true)} />
      <Dialog open={open} onClose={() => setOpen(false)} title={uiText('home.provider.action')} size="lg">
        <ProvidersTab />
      </Dialog>
    </>
  );
}
