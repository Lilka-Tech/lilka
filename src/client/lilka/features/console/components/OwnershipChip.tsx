import { Chip } from '@/client/lilka/components/atoms/Chip';
import { t as uiText } from '@/client/lilka/i18n';

export function OwnershipChip({ owner }: { owner: 'runtime' | 'device' | 'user' | 'project' }) {
  const label =
    owner === 'runtime'
      ? uiText('components.global.runtime.14138c')
      : owner === 'device'
        ? uiText('console.this.device.2ec91a')
        : owner === 'project'
          ? uiText('console.this.project.1bdb3a')
          : uiText('console.your.profile.53b709');
  return <Chip tone={owner === 'device' ? 'info' : owner === 'user' ? 'ok' : 'default'}>{label}</Chip>;
}
