import { type AppMode, useAppMode } from '@client/lilka/contexts/AppModeContext';
import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';

const ITEM_BASE =
  "relative flex h-full min-h-9 cursor-pointer items-center gap-[5px] border-none bg-transparent px-3 font-sans text-[12px] font-normal whitespace-nowrap text-[var(--on-surface-variant)] transition-[opacity,transform,color] duration-120 ease-out after:absolute after:bottom-0 after:left-3 after:right-3 after:h-[1.5px] after:rounded-t-[1px] after:bg-transparent after:transition-[background,transform] after:duration-120 after:ease-out after:content-[''] focus-visible:outline-none motion-reduce:transition-none motion-reduce:after:transition-none";

const ITEM_ACTIVE = 'font-medium text-[var(--on-surface)] after:bg-[var(--on-surface)]';

const ITEM_INACTIVE = 'hover:text-[var(--on-surface)] hover:after:bg-[var(--outline)]';

export function ModeSwitcher() {
  const { activeMode, setActiveMode, availableModes } = useAppMode();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const currentPath = location.pathname.split('/')[1];
    if (currentPath && availableModes.find((m) => m.id === currentPath)) {
      setActiveMode(currentPath as AppMode);
    }
  }, [location.pathname, setActiveMode, availableModes]);

  const handleSelectMode = useCallback(
    (mode: AppMode) => {
      setActiveMode(mode);
      navigate(`/${mode}`);
    },
    [setActiveMode, navigate],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const modes = availableModes.map((m) => m.id);
      const currentIndex = modes.indexOf(activeMode);

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = modes[(currentIndex + 1) % modes.length];
        setActiveMode(next);
        navigate(`/${next}`);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = modes[(currentIndex - 1 + modes.length) % modes.length];
        setActiveMode(prev);
        navigate(`/${prev}`);
      }
    },
    [activeMode, availableModes, setActiveMode, navigate],
  );

  return (
    <div className="flex h-full items-center gap-0" role="tablist" aria-label="Application mode" onKeyDown={handleKeyDown}>
      {availableModes.map((mode) => {
        const isActive = mode.id === activeMode;
        return (
          <button
            key={mode.id}
            type="button"
            className={cn(ITEM_BASE, isActive ? ITEM_ACTIVE : ITEM_INACTIVE)}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            onClick={() => handleSelectMode(mode.id)}
          >
            <span className={cn('flex items-center leading-none', isActive ? 'opacity-80' : 'opacity-60')}>
              <Icon name={mode.icon} size={14} />
            </span>
            {mode.label}
          </button>
        );
      })}
    </div>
  );
}
