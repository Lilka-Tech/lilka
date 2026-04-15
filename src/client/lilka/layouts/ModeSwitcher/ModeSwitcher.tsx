import { Icon } from '@client/lilka/components/atoms/Icon/Icon';
import { type AppMode, useAppMode } from '@client/lilka/contexts/AppModeContext';
import { useCallback, useRef, useState } from 'react';
import './ModeSwitcher.css';

export function ModeSwitcher() {
  const { activeMode, setActiveMode, availableModes } = useAppMode();
  const [expanded, setExpanded] = useState(false);
  const collapseTimerRef = useRef<number | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);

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
      setExpanded(false);
    },
    [setActiveMode],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const modes = availableModes.map((m) => m.id);
      const currentIndex = modes.indexOf(activeMode);

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = modes[(currentIndex + 1) % modes.length];
        setActiveMode(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = modes[(currentIndex - 1 + modes.length) % modes.length];
        setActiveMode(prev);
      }
    },
    [activeMode, availableModes, setActiveMode],
  );

  const activeConfig = availableModes.find((m) => m.id === activeMode);

  if (!activeConfig) return null;

  return (
    <div
      ref={containerRef}
      className={`mode-switcher ${expanded ? 'mode-switcher--expanded' : ''}`}
      onMouseLeave={handleMouseLeave}
      onMouseEnter={handleMouseEnterContainer}
      role="tablist"
      aria-label="Application mode"
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        className="mode-switcher__item mode-switcher__item--active"
        role="tab"
        aria-selected={true}
        tabIndex={0}
      >
        <span className="mode-switcher__icon">
          <Icon name={activeConfig.icon} size={14} />
        </span>
        {activeConfig.label}
      </button>

      <button
        type="button"
        className="mode-switcher__dots"
        onMouseEnter={handleMouseEnterDots}
        aria-expanded={expanded}
        aria-label="Show all modes"
        tabIndex={-1}
      >
        ···
      </button>

      {availableModes
        .filter((m) => m.id !== activeMode)
        .map((mode) => (
          <button
            key={mode.id}
            type="button"
            className="mode-switcher__item mode-switcher__item--inactive"
            role="tab"
            aria-selected={false}
            tabIndex={expanded ? 0 : -1}
            onClick={() => handleSelectMode(mode.id)}
          >
            <span className="mode-switcher__icon">
              <Icon name={mode.icon} size={14} />
            </span>
            {mode.label}
          </button>
        ))}
    </div>
  );
}
