import { Button } from '@/client/lilka/components/atoms/Button';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './MarketplaceEditorial.module.css';

type Props = {
  categories: Array<{ id: string; label: string; count?: number }>;
  category: string;
  selected: boolean;
  onCategoryChange: (category: string) => void;
  onBack: () => void;
  notice?: string | null;
  error?: string | null;
  busy?: boolean;
};

export function MarketplaceCompactNavigation({ categories, category, selected, onCategoryChange, onBack, notice, error, busy }: Props) {
  return (
    <div className={styles.compactNavigation}>
      <nav aria-label={uiText('console.compact.marketplace.navigation.4196d0')} className={styles.compactControls}>
        <select
          className="lk-select lk-control-compact"
          aria-label={uiText('components.marketplace.category.8517f1')}
          value={category}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
              {item.count === undefined ? '' : ` (${item.count})`}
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
