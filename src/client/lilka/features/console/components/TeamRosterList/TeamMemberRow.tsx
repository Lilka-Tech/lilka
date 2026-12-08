import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { pickAgentAvatar, pickAgentColor } from '../../utils/agency-ui.helpers';
import styles from './TeamMemberRow.module.css';

export interface TeamMemberRowProps {
  id: string;
  name: string;
  description?: string | null;
  agentId?: string | null;
  subAgencyId?: string | null;
  kind: 'agent' | 'subagency' | 'parallel';
  allowedNextStepNames?: string[];
  active?: boolean;
  onClick: () => void;
}

export function TeamMemberRow({ id, name, description, agentId, subAgencyId, kind, allowedNextStepNames, active = false, onClick }: TeamMemberRowProps) {
  const avatarText = pickAgentAvatar(name);
  const color = pickAgentColor(agentId ?? subAgencyId ?? id);

  const getIcon = (): IconName | null => {
    if (kind === 'subagency') return 'Layers';
    if (kind === 'parallel') return 'Branch';
    return null;
  };

  const icon = getIcon();

  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: active ? 'var(--lk-accent-soft)' : 'transparent', // Lilac Wash
        borderColor: active ? 'var(--lk-accent)' : 'transparent', // Workbench Lilac
      }}
      className={`${styles.row} group`}
    >
      <div className={styles.avatar} style={{ background: color }}>
        {icon ? <Icon name={icon} size="sm" /> : avatarText}
      </div>
      <div className={styles.content}>
        <div className={styles.header}>
          <span className={styles.name} style={{ color: active ? 'var(--lk-accent)' : 'var(--lk-fg)' }}>
            {name}
          </span>
          <span className={styles.stepId}>{id}</span>
        </div>
        {description && <div className={styles.subtitle}>{description}</div>}
        {allowedNextStepNames && allowedNextStepNames.length > 0 ? (
          <div className={styles.routes}>
            <Icon name="Arrow" size="sm" className={styles.icon} />
            {allowedNextStepNames.join(', ')}
          </div>
        ) : (
          <div className={`${styles.routes} ${styles.routesMuted}`}>
            <Icon name="Arrow" size="sm" className={styles.icon} />

            {uiText('console.next.in.sequence.6e07fa')}
          </div>
        )}
      </div>
    </button>
  );
}
