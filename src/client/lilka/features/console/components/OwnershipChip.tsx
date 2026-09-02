import { Chip } from '@/client/lilka/components/atoms/Chip';

export function OwnershipChip({ owner }: { owner: 'runtime' | 'device' | 'user' | 'project' }) {
  const label = owner === 'runtime' ? 'Runtime global' : owner === 'device' ? 'Este dispositivo' : owner === 'project' ? 'Este projeto' : 'Seu perfil';
  return <Chip tone={owner === 'device' ? 'info' : owner === 'user' ? 'ok' : 'default'}>{label}</Chip>;
}
