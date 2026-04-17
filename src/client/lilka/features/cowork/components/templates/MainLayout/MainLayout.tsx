import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';

export interface MainLayoutProps {
  leftSidebar: React.ReactNode;
  centerWorkspace: React.ReactNode;
  rightSidebar: React.ReactNode;
  overlays?: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ leftSidebar, centerWorkspace, rightSidebar, overlays }) => {
  const { isRightSidebarOpen } = usePanel();
  const [rightWidth, setRightWidth] = useState(320);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches);
  const isDragging = useRef(false);
  const leftDrawerRef = useRef<HTMLElement | null>(null);
  const rightDrawerRef = useRef<HTMLElement | null>(null);
  const leftTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rightTriggerRef = useRef<HTMLButtonElement | null>(null);

  const handleMouseDown = useCallback(() => {
    isDragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      const newWidth = window.innerWidth - e.clientX;
      setRightWidth(Math.max(240, Math.min(600, newWidth)));
    };

    const handleMouseUp = () => {
      isDragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, []);

  useEffect(() => {
    if (!mobileLeftOpen && !mobileRightOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileLeftOpen(false);
        setMobileRightOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileLeftOpen, mobileRightOpen]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 768px)');
    const handleChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches);
      if (e.matches) {
        setMobileLeftOpen(false);
        setMobileRightOpen(false);
      }
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (isDesktop) return;
    if (mobileLeftOpen) {
      leftDrawerRef.current?.focus();
    } else {
      leftTriggerRef.current?.focus();
    }
  }, [mobileLeftOpen, isDesktop]);

  useEffect(() => {
    if (isDesktop) return;
    if (mobileRightOpen) {
      rightDrawerRef.current?.focus();
    } else {
      rightTriggerRef.current?.focus();
    }
  }, [mobileRightOpen, isDesktop]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-basis">
      <div className="relative z-[1] flex h-full w-full">
        {isDesktop && (
          <aside className="block w-[180px] shrink-0 overflow-hidden border-r border-[var(--outline-variant)] transition-[width,opacity] duration-base">
            {leftSidebar}
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          {!isDesktop && (
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--outline-variant)] bg-surface-basis px-[var(--spacing-3)] py-[var(--spacing-2)]">
              <button
                ref={leftTriggerRef}
                type="button"
                onClick={() => setMobileLeftOpen(true)}
                aria-label="Abrir árvore de arquivos"
                aria-expanded={mobileLeftOpen}
                className="flex min-h-9 min-w-9 items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent p-[var(--spacing-2)] text-[var(--on-surface-variant)] transition-colors duration-fast hover:bg-surface-container-high hover:text-[var(--on-surface)]"
              >
                <Icon name="panel-left" size={18} />
              </button>
              <button
                ref={rightTriggerRef}
                type="button"
                onClick={() => setMobileRightOpen(true)}
                aria-label="Abrir chat"
                aria-expanded={mobileRightOpen}
                className="flex min-h-9 min-w-9 items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent p-[var(--spacing-2)] text-[var(--on-surface-variant)] transition-colors duration-fast hover:bg-surface-container-high hover:text-[var(--on-surface)]"
              >
                <Icon name="panel-right" size={18} />
              </button>
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{centerWorkspace}</div>
        </main>

        {isDesktop && isRightSidebarOpen && (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: resize handle needs div for drag; role="separator" is ARIA-correct */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar barra lateral direita"
              aria-valuenow={rightWidth}
              aria-valuemin={200}
              aria-valuemax={800}
              tabIndex={0}
              className="relative z-[2] block w-1 shrink-0 cursor-col-resize bg-transparent transition-colors duration-fast hover:bg-[var(--on-surface-variant)] active:bg-[var(--on-surface-variant)]"
              onMouseDown={handleMouseDown}
            />
            <aside
              className="block shrink-0 overflow-hidden border-l border-[var(--outline-variant)] transition-[width,opacity] duration-base"
              style={{ width: rightWidth }}
            >
              {rightSidebar}
            </aside>
          </>
        )}
      </div>

      {!isDesktop && (
        <>
          {(mobileLeftOpen || mobileRightOpen) && (
            <button
              type="button"
              aria-label="Fechar painel"
              onClick={() => {
                setMobileLeftOpen(false);
                setMobileRightOpen(false);
              }}
              className="fixed inset-0 z-[var(--z-overlay)] bg-[var(--overlay-backdrop)] transition-opacity duration-base"
            />
          )}

          <aside
            ref={leftDrawerRef}
            role="dialog"
            aria-modal={mobileLeftOpen}
            aria-label="Árvore de arquivos"
            aria-hidden={!mobileLeftOpen}
            tabIndex={-1}
            className={cn(
              'fixed inset-y-0 left-0 z-[var(--z-overlay)] w-[min(85vw,320px)] overflow-hidden border-r border-[var(--outline-variant)] bg-surface-basis transition-transform duration-base',
              mobileLeftOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none',
            )}
          >
            {leftSidebar}
          </aside>

          <aside
            ref={rightDrawerRef}
            role="dialog"
            aria-modal={mobileRightOpen}
            aria-label="Chat"
            aria-hidden={!mobileRightOpen}
            tabIndex={-1}
            className={cn(
              'fixed inset-y-0 right-0 z-[var(--z-overlay)] w-[min(85vw,320px)] overflow-hidden border-l border-[var(--outline-variant)] bg-surface-basis transition-transform duration-base',
              mobileRightOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none',
            )}
          >
            {rightSidebar}
          </aside>
        </>
      )}

      {overlays && <div className="pointer-events-none absolute inset-0 z-[9000] [&>*]:pointer-events-auto">{overlays}</div>}
    </div>
  );
};
