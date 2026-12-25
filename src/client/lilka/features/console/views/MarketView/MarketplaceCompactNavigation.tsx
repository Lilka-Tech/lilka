import { Button } from '@/client/lilka/components/atoms/Button';
import type { ContextNavGroup } from '@/client/lilka/components/shells/ContextNav';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './MarketplaceEditorial.module.css';

type CategoryOption = { id: string; label: string; count?: number };

type Props = {
  categories?: CategoryOption[];
  groups?: ContextNavGroup[];
  category: string;
  selected: boolean;
  onCategoryChange: (category: string) => void;
  onBack: () => void;
  notice?: string | null;
  error?: string | null;
  busy?: boolean;
};

function formatOptionLabel(item: CategoryOption): string {
  return typeof item.count === 'number' && item.count > 0 ? `${item.label} (${item.count})` : item.label;
}

export function MarketplaceCompactNavigation({ categories, groups, category, selected, onCategoryChange, onBack, notice, error, busy }: Props) {
  return (
    <div className={styles.compactNavigation}>
      <nav aria-label={uiText('console.compact.marketplace.navigation.4196d0')} className={styles.compactControls}>
        <select
          className="lk-select lk-control-compact"
          aria-label={uiText('components.marketplace.category.8517f1')}
          value={category}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          {groups
            ? groups.map((group) =>
                group.label ? (
                  <optgroup key={group.id} label={group.label}>
                    {group.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {formatOptionLabel(item)}
                      </option>
                    ))}
                  </optgroup>
                ) : (
                  group.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {formatOptionLabel(item)}
                    </option>
                  ))
                ),
              )
            : (categories ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {formatOptionLabel(item)}
                </option>
              ))}
        </select>
        {selected && (
          <Button variant="ghost" size="sm" onClick={onBack}>
            {uiText('console.back.to.catalog.df3a03')}
          </Button>
        )}
      </nav>
      {!selected && notice && <p role="status">{notice}</p>}
      {!selected && busy && <p role="status">{uiText('components.installing.package.75e6ae')}</p>}
      {!selected && error && <p role="alert">{error}</p>}
    </div>
  );
}
