import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

export interface ComposerAttachmentChipProps {
  icon?: IconName;
  title: string;
  subtitle?: string;
  monoTitle?: boolean;
  onOpen?: () => void;
  onRemove?: () => void;
  openAriaLabel?: string;
  removeAriaLabel?: string;
}

const chipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  maxWidth: 280,
  minWidth: 0,
  padding: '7px 8px 7px 7px',
  borderRadius: 'var(--lk-r-md)',
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-3)',
  boxShadow: 'var(--lk-sh-1)',
};

const iconWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  width: 30,
  height: 30,
  borderRadius: 'var(--lk-r-sm)',
  background: 'color-mix(in oklab, var(--lk-fg) 7%, transparent)',
  color: 'var(--lk-fg-3)',
};

const titleStyle: CSSProperties = {
  display: 'block',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const subtitleStyle: CSSProperties = {
  display: 'block',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.35,
  marginTop: 1,
};

const removeButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  width: 24,
  height: 24,
  marginLeft: -2,
  marginRight: -2,
  padding: 0,
  border: 'none',
  borderRadius: 'var(--lk-r-sm)',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  opacity: 0.65,
};

const openButtonStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
  flex: 1,
  padding: 0,
  border: 'none',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  textAlign: 'left',
};

function AttachmentBody({ icon, title, subtitle, monoTitle }: Pick<ComposerAttachmentChipProps, 'icon' | 'title' | 'subtitle' | 'monoTitle'>): ReactNode {
  return (
    <>
      <span style={iconWrapStyle} aria-hidden="true">
        <Icon name={icon ?? 'File'} size="sm" />
      </span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <Text as="span" size={12} weight={500} tone="default" leading={1.35} style={{ ...titleStyle, fontFamily: monoTitle ? 'var(--lk-ff-mono)' : undefined }}>{title}</Text>
        {subtitle ? <span style={subtitleStyle}>{subtitle}</span> : null}
      </span>
    </>
  );
}

export function ComposerAttachmentChip({
  icon = 'File',
  title,
  subtitle,
  monoTitle = false,
  onOpen,
  onRemove,
  openAriaLabel,
  removeAriaLabel,
}: ComposerAttachmentChipProps) {
  const tooltip = subtitle ? `${title} — ${subtitle}` : title;

  return (
    <span style={chipStyle} title={tooltip}>
      {onOpen ? (
        <button type="button" style={openButtonStyle} onClick={onOpen} aria-label={openAriaLabel ?? title} title={tooltip}>
          <AttachmentBody icon={icon} title={title} subtitle={subtitle} monoTitle={monoTitle} />
        </button>
      ) : (
        <AttachmentBody icon={icon} title={title} subtitle={subtitle} monoTitle={monoTitle} />
      )}
      {onRemove ? (
        <button
          type="button"
          style={removeButtonStyle}
          onClick={onRemove}
          aria-label={removeAriaLabel ?? uiText('components.remove.attachment.e97f15', { value0: title })}
          title={uiText('components.remove.attachment.d074cb')}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = '1';
            e.currentTarget.style.background = 'color-mix(in oklab, var(--lk-fg) 8%, transparent)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '0.65';
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <Icon name="X" size="sm" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
