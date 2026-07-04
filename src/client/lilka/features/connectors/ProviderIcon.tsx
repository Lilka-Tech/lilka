import type { CSSProperties } from 'react';
import { Icon, type IconSize } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

const PROVIDER_MAP: Record<string, { icon: IconName; color: string; label: string }> = {
  notion: { icon: 'File', color: '#000000', label: 'Notion' },
  gmail: { icon: 'Mail', color: '#EA4335', label: 'Gmail' },
  slack: { icon: 'Hash', color: '#4A154B', label: 'Slack' },
  whatsapp: { icon: 'Chat', color: '#25D366', label: 'WhatsApp' },
  jira: { icon: 'Flag', color: '#0052CC', label: 'Jira' },
  asana: { icon: 'Check', color: '#F06A6A', label: 'Asana' },
  teams: { icon: 'Cowork', color: '#6264A7', label: 'Teams' },
  outlook: { icon: 'Mail', color: '#0078D4', label: 'Outlook' },
  github: { icon: 'Git', color: '#24292F', label: 'GitHub' },
  linear: { icon: 'Minus', color: '#5E6AD2', label: 'Linear' },
  discord: { icon: 'Chat', color: '#5865F2', label: 'Discord' },
};

type ProviderIconProps = {
  slug: string;
  /** Visual size of the container. Maps to Icon sizes: sm → 'sm', md → 'sm', lg → 'md'. */
  size?: 'sm' | 'md' | 'lg';
};

const CONTAINER_PX: Record<'sm' | 'md' | 'lg', number> = { sm: 24, md: 32, lg: 40 };
const ICON_SIZE: Record<'sm' | 'md' | 'lg', IconSize> = { sm: 'sm', md: 'sm', lg: 'md' };

export function ProviderIcon({ slug, size = 'md' }: ProviderIconProps) {
  const info = PROVIDER_MAP[slug] ?? { icon: 'Web' as IconName, color: 'var(--lk-fg-3)', label: slug };
  const px = CONTAINER_PX[size];

  const containerStyle: CSSProperties = {
    width: px,
    height: px,
    borderRadius: 'var(--lk-r-md)',
    background: `${info.color}18`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  };

  return (
    <div style={containerStyle}>
      <Icon name={info.icon} size={ICON_SIZE[size]} style={{ color: info.color }} />
    </div>
  );
}

export function getProviderLabel(slug: string): string {
  return PROVIDER_MAP[slug]?.label ?? slug;
}
