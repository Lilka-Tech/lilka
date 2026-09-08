import { Button } from '@/client/lilka/components/atoms/Button';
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
      <nav aria-label="Navegação compacta do Marketplace" className={styles.compactControls}>
        <select aria-label="Categoria do Marketplace" value={category} onChange={(event) => onCategoryChange(event.target.value)}>
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
              {item.count === undefined ? '' : ` (${item.count})`}
            </option>
          ))}
        </select>
        {selected && (
          <Button variant="ghost" size="sm" onClick={onBack}>
            Voltar ao catálogo
          </Button>
        )}
      </nav>
      {!selected && notice && <p role="status">{notice}</p>}
      {!selected && busy && <p role="status">Instalando pacote…</p>}
      {!selected && error && <p role="alert">{error}</p>}
    </div>
  );
}
