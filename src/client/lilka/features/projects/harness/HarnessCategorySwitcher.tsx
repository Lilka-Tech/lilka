import type { KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import { HARNESS_CATEGORIES, type HarnessCategory, harnessCategoryTarget, resolveHarnessCategoryFromPath } from './harness.types';

interface HarnessCategorySwitcherProps {
  projectId: string;
}

/**
 * Segmented control for the three harness categories (resources / workshop /
 * settings). Hosted in the titlebar center, it replaces the former vertical
 * category column. Derives the active segment from the URL and navigates to the
 * canonical entry route for each category.
 */
export function HarnessCategorySwitcher({ projectId }: HarnessCategorySwitcherProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activeCategory = resolveHarnessCategoryFromPath(pathname);

  const handleSelect = (category: HarnessCategory) => {
    if (category === activeCategory) return;
    navigate(harnessCategoryTarget(projectId, category), { replace: true });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0 || buttons.length === 0) return;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
    buttons[next].click();
  };

  return (
    <div
      className="lk-harness-segmented"
      role="tablist"
      aria-label={uiText('components.harness.categories.8a6222')}
      data-harness-category-nav
      onKeyDown={handleKeyDown}
    >
      {HARNESS_CATEGORIES.map((category) => {
        const isActive = activeCategory === category.id;
        return (
          <button
            key={category.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            className={`lk-harness-segmented__item${isActive ? ' lk-harness-segmented__item--active' : ''}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => handleSelect(category.id)}
            title={category.label}
          >
            <Icon name={category.icon as IconName} size="sm" style={{ width: 15, height: 15 }} />
            <span data-label>{category.label}</span>
          </button>
        );
      })}
    </div>
  );
}
