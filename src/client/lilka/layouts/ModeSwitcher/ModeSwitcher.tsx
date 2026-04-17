import { type AppMode, useAppMode } from '@client/lilka/contexts/AppModeContext';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';

const ITEM_BASE =
  "relative flex h-full min-h-9 cursor-pointer items-center gap-[5px] border-none bg-transparent px-3 font-sans text-[12px] font-normal whitespace-nowrap text-[var(--on-surface-variant)] transition-[opacity,transform,color] duration-120 ease-out after:absolute after:bottom-0 after:left-3 after:right-3 after:h-[1.5px] after:rounded-t-[1px] after:bg-transparent after:transition-[background,transform] after:duration-120 after:ease-out after:content-[''] focus-visible:outline-none motion-reduce:transition-none motion-reduce:after:transition-none";

const ITEM_ACTIVE = 'font-medium text-[var(--on-surface)] after:bg-[var(--on-surface)]';

const ITEM_INACTIVE =
  'pointer-events-none -translate-x-[6px] opacity-0 group-data-[expanded=true]:pointer-events-auto group-data-[expanded=true]:z-[1] group-data-[expanded=true]:translate-x-0 group-data-[expanded=true]:opacity-100 focus-visible:pointer-events-auto focus-visible:z-[1] focus-visible:translate-x-0 focus-visible:opacity-100 hover:text-[var(--on-surface)] hover:after:bg-[var(--outline)]';

const DOTS_BASE =
  'flex cursor-pointer items-center border-none bg-transparent px-1.5 font-sans text-[11px] tracking-[1px] text-[var(--on-surface-variant)] opacity-50 transition-[opacity,color] duration-120 ease-out hover:text-[var(--on-surface)] hover:opacity-80 focus-visible:rounded-[var(--radius-sm)] focus-visible:opacity-80 focus-visible:shadow-[var(--focus-ring)] focus-visible:outline-none group-data-[expanded=true]:w-0 group-data-[expanded=true]:overflow-hidden group-data-[expanded=true]:p-0 group-data-[expanded=true]:opacity-0 motion-reduce:transition-none';

export function ModeSwitcher() {
  const { activeMode, setActiveMode, availableModes } = useAppMode();
  const [expanded, setExpanded] = useState(false);
  const collapseTimerRef = useRef<number | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const currentPath = location.pathname.split('/')[1];
    if (currentPath && availableModes.find((m) => m.id === currentPath)) {
      setActiveMode(currentPath as AppMode);
    }
  }, [location.pathname, setActiveMode, availableModes]);

  const handleMouseEnterDots = useCallback(() => {
    clearTimeout(collapseTimerRef.current);
    setExpanded(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    collapseTimerRef.current = window.setTimeout(() => {
      setExpanded(false);
    }, 300);
  }, []);

  const handleMouseEnterContainer = useCallback(() => {
    clearTimeout(collapseTimerRef.current);
  }, []);

  const handleSelectMode = useCallback(
    (mode: AppMode) => {
      setActiveMode(mode);
      navigate(`/${mode}`);
      setExpanded(false);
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

  const activeConfig = availableModes.find((m) => m.id === activeMode);

  if (!activeConfig) return null;

  return (
    <div
      ref={containerRef}
      data-expanded={expanded ? 'true' : 'false'}
      className={cn(
        'group flex h-full items-center gap-0 transition-[max-width] duration-180 ease-in-out motion-reduce:transition-none',
        expanded ? 'max-w-[520px] overflow-visible' : 'max-w-[160px] overflow-hidden',
      )}
      onMouseLeave={handleMouseLeave}
      onMouseEnter={handleMouseEnterContainer}
      role="tablist"
      aria-label="Application mode"
      onKeyDown={handleKeyDown}
    >
      <button type="button" className={cn(ITEM_BASE, ITEM_ACTIVE)} role="tab" aria-selected={true} tabIndex={0}>
        <span className="flex items-center leading-none opacity-80">
          <Icon name={activeConfig.icon} size={14} />
        </span>
        {activeConfig.label}
      </button>

      <button type="button" className={DOTS_BASE} onMouseEnter={handleMouseEnterDots} aria-expanded={expanded} aria-label="Show all modes" tabIndex={-1}>
        ···
      </button>

      {availableModes
        .filter((m) => m.id !== activeMode)
        .map((mode) => (
          <button
            key={mode.id}
            type="button"
            className={cn(ITEM_BASE, ITEM_INACTIVE)}
            role="tab"
            aria-selected={false}
            tabIndex={0}
            onClick={() => handleSelectMode(mode.id)}
          >
            <span className="flex items-center leading-none opacity-60">
              <Icon name={mode.icon} size={14} />
            </span>
            {mode.label}
          </button>
        ))}
    </div>
  );
}
