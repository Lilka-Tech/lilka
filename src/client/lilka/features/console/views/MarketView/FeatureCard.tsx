import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './FeatureCard.module.css';
import type { ListingSummary } from './types';

type FeatureCardItem = ListingSummary & {
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  appearanceThemeId?: string;
  appearanceIconThemeId?: string;
};

export interface FeatureCardProps {
  item: FeatureCardItem;
  onOpen?: (item: FeatureCardItem) => void;
  onInstall?: (item: FeatureCardItem) => void;
}

function kindIcon(kind: ListingSummary['type']): IconName {
  if (kind === 'agency') return 'Agency';
  if (kind === 'agent') return 'Agents';
  if (kind === 'theme') return 'Settings';
  if (kind === 'iconTheme') return 'File';
  return 'Sparkles';
}

function kindLabel(kind: ListingSummary['type']): string {
  if (kind === 'agency') return uiText('console.agency.bb858c');
  if (kind === 'agent') return uiText('components.agent.168fed');
  if (kind === 'theme') return uiText('components.theme.ed63f7');
  if (kind === 'iconTheme') return uiText('console.icons.dbc999');
  return 'skill';
}

function sellerLabel(sellerName: string | null): string {
  const normalized = sellerName?.trim();
  return normalized ? normalized : 'Marketplace';
}

/**
 * FeatureCard — large hero-style marketplace card for the weekly highlight row.
 * Mirrors mock `FeatureCard` (marketplace.jsx:131-179). Server schema lacks
 * rating / reviews / verified — only `downloadCount` is shown.
 */
export function FeatureCard({ item, onOpen, onInstall }: FeatureCardProps) {
  const isSelection = Boolean(item.appearanceThemeId || item.appearanceIconThemeId);
  const appearanceItem = item.type === 'theme' || item.type === 'iconTheme';
  const installDisabled = item.active === true || (!isSelection && item.installed === true && !appearanceItem) || item.installable === false;
  const installLabel = item.active
    ? uiText('components.active.8263fd')
    : isSelection || (appearanceItem && item.installed)
      ? uiText('components.apply.4ac3b3')
      : item.installed
        ? uiText('components.installed.256806')
        : uiText('components.install.ccb19c');
  const seller = sellerLabel(item.sellerName);
  const previewLabel = uiText('console.open.preview.of.239394', { value0: item.title });
  const installActionLabel = `${installLabel} ${item.title}`;

  return (
    <article className={styles.card} aria-label={uiText('console.marketplace.highlight.095b29', { value0: item.title })}>
      <div className={styles.badgeRow}>
        <Chip tone={item.type === 'agency' ? 'accent' : 'default'} leftIcon={<Icon name={kindIcon(item.type)} size="sm" />} className={styles.badgeChip}>
          {kindLabel(item.type)}
        </Chip>
        <Chip className={styles.badgeChip}>{uiText('components.highlight.c8ddc1')}</Chip>
      </div>
      <div className={styles.titleBlock}>
        <Text as="h3" size={15} leading={1.3} className={styles.title}>
          {item.title}
        </Text>
        <Text as="div" size={12} tone="muted" className={styles.sellerLine}>
          {uiText('components.by.0e4434')} <b className={styles.sellerName}>{seller}</b>
        </Text>
      </div>
      <div className={styles.description} title={item.description}>
        {item.description}
      </div>
      {item.type === 'agency' && (
        <Panel as="div" tone="muted" radius={8} className={styles.previewPanel}>
          <Text as="div" weight={500} tone="muted" className={styles.previewLabel}>
            {uiText('components.workflow.preview.8947dc')}
          </Text>
          <Text as="span" size={11} tone="muted">
            {uiText('console.open.the.preview.to.inspect.the.steps.declared.by.66b110')}
          </Text>
        </Panel>
      )}
      <Text as="div" tone="secondary" className={styles.metaRow}>
        <span className={styles.downloadInfo}>
          <Icon name="Download" size="sm" /> {item.downloadCount} {uiText('console.installs.0853da')}
        </span>
        <div className={styles.spacer} />
        <div className={styles.tagList}>
          {item.tags.slice(0, 3).map((t) => (
            <Chip key={`${item.id}-${t}`} className={styles.tagChip}>
              {t}
            </Chip>
          ))}
        </div>
      </Text>
      <div className={styles.actionRow}>
        {item.active ? (
          <Chip tone="ok">{uiText('components.active.8263fd')}</Chip>
        ) : item.installed ? (
          <Chip tone="ok">{uiText('components.installed.256806')}</Chip>
        ) : null}
        <div className={styles.spacer} />
        <Button size="sm" leftIcon={<Icon name="Eye" size="sm" />} onClick={() => onOpen?.(item)} aria-label={previewLabel}>
          Preview
        </Button>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon name="Download" size="sm" />}
          onClick={() => onInstall?.(item)}
          disabled={installDisabled}
          aria-label={installActionLabel}
        >
          {installLabel}
        </Button>
      </div>
    </article>
  );
}
