import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import type { WorktreeDescriptor } from '@/server/lilka/worktrees/domain/workspace-selection';

// ─── Repository / worktree shapes (subset consumed by the bar) ───────────────────

export interface WorkspaceRepository {
  repositoryPath: string;
  repositoryRelativePath: string;
  branches: string[];
  worktrees: WorktreeDescriptor[];
}

// ─── InlinePopover ───────────────────────────────────────────────────────────────

const menuStyle: CSSProperties = {
  position: 'fixed',
  minWidth: 220,
  maxWidth: 360,
  maxHeight: 'min(460px, calc(100vh - 60px))',
  overflowY: 'auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
  padding: '4px 0',
  zIndex: 'var(--lk-z-dropdown, 1000)' as CSSProperties['zIndex'],
};

const menuItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '7px 12px',
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  transition: 'background 80ms ease',
  outline: 'none',
};

const menuActiveItemStyle: CSSProperties = {
  ...menuItemStyle,
  color: 'var(--lk-accent)',
  fontWeight: 650,
};

const menuSeparatorStyle: CSSProperties = {
  height: 1,
  margin: '4px 8px',
  background: 'var(--lk-border)',
};

const menuSectionLabelStyle: CSSProperties = {
  padding: '6px 12px 3px',
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: 0.4,
  textTransform: 'uppercase',
  color: 'var(--lk-fg-4)',
};

const menuLabelSpanStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

/** DOM query for the focusable menu items inside an open popover. */
const MENU_ITEM_SELECTOR = '[data-popover-item]:not([disabled])';

interface InlinePopoverProps {
  /** Accessible label for the floating menu. */
  ariaLabel: string;
  /** Render-prop for the inline trigger; receives open state + toggle handler. */
  trigger: (state: { open: boolean; toggle: () => void; ref: React.Ref<HTMLButtonElement> }) => ReactNode;
  /** Menu contents rendered inside the floating portal. */
  children: ReactNode;
}

/**
 * Minimal floating popover following the ProjectSwitcherDropdown pattern:
 * portal + fixed positioning anchored to the trigger, closing on outside
 * pointerdown, focusout and Escape. Adds menu keyboard navigation (arrows /
 * Home / End) and focus management so the `role="menu"` contract holds, and
 * repositions on scroll/resize so the menu stays glued to the trigger.
 */
export function InlinePopover({ ariaLabel, trigger, children }: InlinePopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    // Anchor above the trigger (the bar lives at the bottom of the panel).
    setPos({ left: Math.max(8, rect.left), bottom: Math.max(8, window.innerHeight - rect.top + 6) });
  }, []);

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next) computePosition();
      return next;
    });
  }, [computePosition]);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  // Reposition while open so the menu tracks the trigger on scroll/resize.
  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
    const handle = () => computePosition();
    window.addEventListener('resize', handle);
    window.addEventListener('scroll', handle, true);
    return () => {
      window.removeEventListener('resize', handle);
      window.removeEventListener('scroll', handle, true);
    };
  }, [open, computePosition]);

  // Move focus into the menu when it opens (menu role contract).
  useEffect(() => {
    if (!open) return;
    const first =
      menuRef.current?.querySelector<HTMLElement>(`${MENU_ITEM_SELECTOR}[aria-checked="true"]`) ??
      menuRef.current?.querySelector<HTMLElement>(MENU_ITEM_SELECTOR);
    first?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleDown = (event: Event) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    };
    const handleFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (!next) return;
      if (triggerRef.current?.contains(next) || menuRef.current?.contains(next)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', handleDown, true);
    document.addEventListener('keydown', handleKey, true);
    menuRef.current?.addEventListener('focusout', handleFocusOut);
    const menuNode = menuRef.current;
    return () => {
      document.removeEventListener('pointerdown', handleDown, true);
      document.removeEventListener('keydown', handleKey, true);
      menuNode?.removeEventListener('focusout', handleFocusOut);
    };
  }, [open, close]);

  const onMenuKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR) ?? []);
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }, []);

  return (
    <>
      {trigger({ open, toggle, ref: triggerRef })}
      {open && pos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={ariaLabel}
              style={{ ...menuStyle, left: pos.left, bottom: pos.bottom }}
              onKeyDown={onMenuKeyDown}
              onClick={(event) => {
                // Close after an actionable menu item click bubbles up.
                if ((event.target as HTMLElement).closest('[data-popover-close]')) close();
              }}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

// ─── Menu building blocks (exported for reuse in the bar) ─────────────────────────

export function PopoverGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an ARIA radio/menu group is the correct semantic here, not a fieldset.
    <div role="group" aria-label={label}>
      <div style={menuSectionLabelStyle}>{label}</div>
      {children}
    </div>
  );
}

export function PopoverSeparator() {
  return <div style={menuSeparatorStyle} aria-hidden="true" />;
}

function itemHoverBackground(active: boolean): string {
  return active ? 'color-mix(in oklab, var(--lk-accent) 14%, transparent)' : 'var(--lk-accent-soft)';
}

/**
 * A selectable radio item (worktree/repository). Uses `menuitemradio` +
 * `aria-checked` because it represents a selectable state.
 */
export function PopoverRadioItem({
  active = false,
  icon,
  label,
  hint,
  closeOnClick = true,
  onClick,
  disabled = false,
}: {
  active?: boolean;
  icon?: IconName;
  label: ReactNode;
  hint?: ReactNode;
  closeOnClick?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      tabIndex={-1}
      data-popover-item=""
      aria-checked={active}
      disabled={disabled}
      data-popover-close={closeOnClick ? '' : undefined}
      style={{ ...(active ? menuActiveItemStyle : menuItemStyle), opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer' }}
      onClick={onClick}
      onMouseEnter={(e) => {
        if (!disabled) (e.currentTarget as HTMLElement).style.background = itemHoverBackground(active);
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = 'transparent';
      }}
      onFocus={(e) => {
        if (!disabled) (e.currentTarget as HTMLElement).style.background = itemHoverBackground(active);
      }}
      onBlur={(e) => {
        (e.currentTarget as HTMLElement).style.background = 'transparent';
      }}
    >
      {active ? (
        <Icon name="Check" size="sm" style={{ width: 12, height: 12, flexShrink: 0 }} />
      ) : icon ? (
        <Icon name={icon} size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.75 }} />
      ) : (
        <span style={{ width: 12, flexShrink: 0 }} />
      )}
      <span style={menuLabelSpanStyle}>{label}</span>
      {hint ? <span style={{ flexShrink: 0, fontSize: 10, color: 'var(--lk-fg-4)' }}>{hint}</span> : null}
    </button>
  );
}

/** A command item (an action, not a selectable state). Uses `menuitem`. */
export function PopoverActionItem({ icon, label, onClick, disabled = false }: { icon?: IconName; label: ReactNode; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      data-popover-item=""
      disabled={disabled}
      data-popover-close=""
      style={{ ...menuItemStyle, opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer' }}
      onClick={onClick}
      onMouseEnter={(e) => {
        if (!disabled) (e.currentTarget as HTMLElement).style.background = 'var(--lk-accent-soft)';
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = 'transparent';
      }}
      onFocus={(e) => {
        if (!disabled) (e.currentTarget as HTMLElement).style.background = 'var(--lk-accent-soft)';
      }}
      onBlur={(e) => {
        (e.currentTarget as HTMLElement).style.background = 'transparent';
      }}
    >
      {icon ? <Icon name={icon} size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.75 }} /> : <span style={{ width: 12, flexShrink: 0 }} />}
      <span style={menuLabelSpanStyle}>{label}</span>
    </button>
  );
}

// ─── Bar helpers ─────────────────────────────────────────────────────────────────

const barStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 3,
  minHeight: 30,
  padding: '3px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
  fontSize: 11.5,
  color: 'var(--lk-fg-2)',
  minWidth: 0,
};

const barTrailingStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flex: '1 1 220px',
  minWidth: 0,
  justifyContent: 'flex-end',
  marginLeft: 8,
  gap: 6,
};

const segmentBaseStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  maxWidth: 200,
  height: 22,
  padding: '0 6px',
  border: '1px solid var(--lk-border)',
  borderRadius: 3,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 11.5,
  fontWeight: 550,
  cursor: 'pointer',
  overflow: 'hidden',
  transition: 'background 100ms ease',
  appearance: 'none',
  boxSizing: 'border-box',
  flexShrink: 0,
};

const segmentLabelStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

const dividerStyle: CSSProperties = {
  color: 'var(--lk-fg-4)',
  opacity: 0.6,
  padding: '0 1px',
  userSelect: 'none',
};

/** Inline segment button that opens a popover; mirrors Zed's status-line entries. */
function BarSegment({
  icon,
  label,
  triggerRef,
  onClick,
  open,
  ariaLabel,
  segment,
  title,
}: {
  icon: IconName;
  label: string;
  triggerRef: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  open: boolean;
  ariaLabel: string;
  segment: string;
  title?: string;
}) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  return (
    <button
      ref={triggerRef}
      type="button"
      data-segment={segment}
      style={{ ...segmentBaseStyle, background: open || hover || focus ? 'var(--lk-accent-soft)' : 'transparent' }}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`${ariaLabel}: ${label}`}
      title={title ?? label}
    >
      <Icon name={icon} size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.8 }} />
      <span style={segmentLabelStyle}>{label}</span>
      <Icon name="Chev" size="sm" style={{ width: 10, height: 10, flexShrink: 0, opacity: 0.6 }} />
    </button>
  );
}

// ─── Worktree grouping / labelling ───────────────────────────────────────────────

/** Short, stable disambiguator for worktrees that lack a human-friendly owner. */
function shortHandle(worktree: WorktreeDescriptor): string {
  const sha = worktree.baseSha ?? worktree.branch;
  if (sha && /^[0-9a-f]{7,}$/i.test(sha)) return sha.slice(0, 7);
  const base = worktree.worktreePath.split('/').filter(Boolean).pop();
  return base ? base.slice(0, 12) : 'workspace';
}

export function worktreeDisplayLabel(worktree: WorktreeDescriptor): string {
  if (worktree.isMain) return worktree.branch || uiText('components.main.35a34c');
  const owner = worktree.assignedTo[0];
  if (owner?.label) return owner.label;
  if (worktree.branch && !worktree.detached) return worktree.branch;
  // Isolated/orphan worktree without an owner: disambiguate instead of a
  // constant "detached" label so multiple entries stay distinguishable.
  return shortHandle(worktree);
}

interface WorktreeGroups {
  main: WorktreeDescriptor[];
  isolated: WorktreeDescriptor[];
  others: WorktreeDescriptor[];
}

export function groupWorktrees(worktrees: WorktreeDescriptor[]): WorktreeGroups {
  const main: WorktreeDescriptor[] = [];
  const isolated: WorktreeDescriptor[] = [];
  const others: WorktreeDescriptor[] = [];
  for (const worktree of worktrees) {
    if (worktree.isMain) main.push(worktree);
    else if (worktree.managed) isolated.push(worktree);
    else others.push(worktree);
  }
  return { main, isolated, others };
}

/** Git branches that are not already represented by a checked-out worktree branch. */
export function listSelectableGitBranches(branches: string[], worktrees: WorktreeDescriptor[]): string[] {
  const checkedOut = new Set(worktrees.map((worktree) => worktree.branch).filter(Boolean));
  return branches.filter((branch) => isUserFacingGitBranch(branch) && !checkedOut.has(branch));
}

// ─── WorkspaceChangesBar ─────────────────────────────────────────────────────────

export interface WorkspaceChangesBarProps {
  repositories: WorkspaceRepository[];
  activeRepository: WorkspaceRepository | null;
  activeMember: WorktreeDescriptor | null;
  /** Whether to expose the repository segment (only meaningful with >1 repo). */
  showRepositoryPicker?: boolean;
  /** Disables workspace activation + orphan cleanup while a mutation is pending. */
  actionsDisabled?: boolean;
  onSelectRepository: (repositoryPath: string) => void;
  /** Switch the active worktree for review (local, non-persistent). */
  onSelectWorktree: (repositoryPath: string, worktreePath: string) => void;
  /** Compare committed changes against this branch (merge-base three-dot diff). */
  activeCompareBranch?: string | null;
  onSelectCompareBranch?: (repositoryPath: string, branch: string) => void;
  /** Persist the active worktree as the project workspace (isolation switch). */
  onActivateWorkspace: (worktree: WorktreeDescriptor) => void;
  /** Contextual actions for a managed worktree. */
  onCopyPath?: (worktree: WorktreeDescriptor) => void;
  onCleanupOrphan?: (worktree: WorktreeDescriptor) => void;
  /** View toggles aligned to the right of the bar (diff / files / terminal). */
  trailingToolbar?: ReactNode;
}

export function WorkspaceChangesBar({
  repositories,
  activeRepository,
  activeMember,
  showRepositoryPicker,
  actionsDisabled = false,
  onSelectRepository,
  onSelectWorktree,
  activeCompareBranch = null,
  onSelectCompareBranch,
  onActivateWorkspace,
  onCopyPath,
  onCleanupOrphan,
  trailingToolbar,
}: WorkspaceChangesBarProps) {
  if (!activeRepository) return null;

  const showRepoSegment = showRepositoryPicker ?? repositories.length > 1;
  const groups = groupWorktrees(activeRepository.worktrees);
  const selectableBranches = listSelectableGitBranches(activeRepository.branches ?? [], activeRepository.worktrees);
  const activeIsMain = Boolean(activeMember?.isMain);
  const activeIsManaged = Boolean(activeMember?.managed && !activeMember?.isMain);
  const activeIsOrphan = Boolean(activeMember?.managed && activeMember.assignedTo.length === 0);
  const branchLabel =
    activeMember && activeCompareBranch
      ? `${worktreeDisplayLabel(activeMember)} → ${activeCompareBranch}`
      : activeMember
        ? worktreeDisplayLabel(activeMember)
        : 'detached';

  const renderWorktreeItem = (worktree: WorktreeDescriptor) => {
    const isActive = worktree.worktreePath === activeMember?.worktreePath;
    const orphan = worktree.managed && worktree.assignedTo.length === 0;
    return (
      <PopoverRadioItem
        key={worktree.worktreePath}
        active={isActive}
        icon={worktree.isMain ? 'Git' : 'Split'}
        label={worktreeDisplayLabel(worktree)}
        hint={orphan ? uiText('projects.orphaned.16e78f') : worktree.isMain ? uiText('components.main.35a34c') : undefined}
        disabled={actionsDisabled}
        onClick={() => {
          // Main and managed worktrees persist the project workspace; any other
          // (non-managed, non-main) worktree only swaps the local review target.
          if (worktree.isMain || worktree.managed) onActivateWorkspace(worktree);
          else onSelectWorktree(activeRepository.repositoryPath, worktree.worktreePath);
        }}
      />
    );
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: role="group" labels this cluster of controls; no native element fits.
    <div style={barStyle} role="group" aria-label={uiText('projects.worktree.repository.and.workspace.2f9e32')}>
      {showRepoSegment ? (
        <>
          <InlinePopover
            ariaLabel={uiText('projects.select.repository.ab595a')}
            trigger={({ open, toggle, ref }) => (
              <BarSegment
                icon="Folder"
                label={activeRepository.repositoryRelativePath || uiText('projects.repository.ef866d')}
                triggerRef={ref}
                onClick={toggle}
                open={open}
                ariaLabel={uiText('chat.repository.074421')}
                segment="repository"
              />
            )}
          >
            <PopoverGroup label={uiText('projects.repositories.d552e4')}>
              {repositories.map((repository) => (
                <PopoverRadioItem
                  key={repository.repositoryPath}
                  active={repository.repositoryPath === activeRepository.repositoryPath}
                  icon="Folder"
                  label={repository.repositoryRelativePath || '.'}
                  onClick={() => onSelectRepository(repository.repositoryPath)}
                />
              ))}
            </PopoverGroup>
          </InlinePopover>
          <span style={dividerStyle} aria-hidden="true">
            /
          </span>
        </>
      ) : null}

      <InlinePopover
        ariaLabel={uiText('projects.select.branch.or.workspace.5e8dc1')}
        trigger={({ open, toggle, ref }) => (
          <BarSegment
            icon="GitCommit"
            label={branchLabel}
            triggerRef={ref}
            onClick={toggle}
            open={open}
            ariaLabel={uiText('components.branch.or.workspace.b59acf')}
            segment="branch"
          />
        )}
      >
        {groups.main.length > 0 ? <PopoverGroup label={uiText('components.main.f3b86b')}>{groups.main.map(renderWorktreeItem)}</PopoverGroup> : null}
        {groups.isolated.length > 0 ? (
          <PopoverGroup label={uiText('components.isolated.a5aba5')}>{groups.isolated.map(renderWorktreeItem)}</PopoverGroup>
        ) : null}
        {groups.others.length > 0 ? <PopoverGroup label={uiText('components.other.abd538')}>{groups.others.map(renderWorktreeItem)}</PopoverGroup> : null}
        {selectableBranches.length > 0 ? (
          <PopoverGroup label={uiText('components.base.branch.1a0c3c')}>
            {selectableBranches.map((branch) => (
              <PopoverRadioItem
                key={branch}
                active={activeCompareBranch === branch}
                icon="Git"
                label={branch}
                disabled={actionsDisabled || !onSelectCompareBranch}
                onClick={() => onSelectCompareBranch?.(activeRepository.repositoryPath, branch)}
              />
            ))}
          </PopoverGroup>
        ) : null}

        {(activeIsManaged || activeIsMain) && activeMember ? (
          <>
            <PopoverSeparator />
            {onCopyPath ? <PopoverActionItem icon="Copy" label={uiText('code.copy.path.7e1428')} onClick={() => onCopyPath(activeMember)} /> : null}
            {activeIsOrphan && onCleanupOrphan ? (
              <PopoverActionItem
                icon="Trash"
                label={uiText('projects.remove.orphan.2093c2')}
                disabled={actionsDisabled}
                onClick={() => onCleanupOrphan(activeMember)}
              />
            ) : null}
          </>
        ) : null}
      </InlinePopover>

      {trailingToolbar ? <div style={barTrailingStyle}>{trailingToolbar}</div> : null}
    </div>
  );
}
