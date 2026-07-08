import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import { projectWorkspacePath, writeLastActiveProjectId } from '../projectWorkspaceStorage';

interface ProjectSwitcherDropdownProps {
  currentProjectId: string;
  currentProjectName: string;
}

const wrapperStyle: CSSProperties = {
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  pointerEvents: 'auto',
  // biome-ignore lint/style/useNamingConvention: vendor-prefixed CSS property required by Electron drag regions
  WebkitAppRegion: 'no-drag',
} as CSSProperties;

const triggerStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '4px 8px',
  borderRadius: 6,
  border: '1px solid transparent',
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12.5,
  fontWeight: 650,
  cursor: 'pointer',
  maxWidth: 'min(300px, 40vw)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  transition: 'background 120ms ease, border-color 120ms ease',
};

const triggerHoverStyle: CSSProperties = {
  ...triggerStyle,
  background: 'var(--lk-accent-soft)',
  borderColor: 'color-mix(in oklab, var(--lk-accent) 30%, transparent)',
};

const menuStyle: CSSProperties = {
  position: 'absolute',
  top: '100%',
  left: '50%',
  transform: 'translateX(-50%)',
  marginTop: 4,
  minWidth: 220,
  maxWidth: 320,
  maxHeight: 320,
  overflowY: 'auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
  padding: '4px 0',
  zIndex: 1000,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '8px 12px',
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  transition: 'background 80ms ease',
};

const activeItemStyle: CSSProperties = {
  ...itemStyle,
  color: 'var(--lk-accent)',
  fontWeight: 650,
};

const separatorStyle: CSSProperties = {
  height: 1,
  margin: '4px 8px',
  background: 'var(--lk-border)',
};

const nameSpanStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  flex: 1,
  minWidth: 0,
};

export function ProjectSwitcherDropdown({ currentProjectId, currentProjectName }: ProjectSwitcherDropdownProps) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });

  // Click-outside detection
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [open]);

  const projects = (projectsQuery.data ?? []).slice().sort((a, b) => {
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });

  const handleSelect = (projectId: string) => {
    if (projectId !== currentProjectId) {
      writeLastActiveProjectId(projectId);
      navigate(projectWorkspacePath(projectId, 'chat'));
    }
    setOpen(false);
  };

  const handleGoToProjects = () => {
    navigate('/projects');
    setOpen(false);
  };

  return (
    <div ref={wrapperRef} style={wrapperStyle}>
      <button
        type="button"
        style={hovered ? triggerHoverStyle : triggerStyle}
        onClick={() => setOpen((prev) => !prev)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Projeto atual: ${currentProjectName}`}
      >
        <span style={nameSpanStyle}>{currentProjectName}</span>
        <Icon name="Chev" size="sm" style={{ width: 12, height: 12, flexShrink: 0, opacity: 0.7 }} />
      </button>

      {open && (
        <div role="listbox" style={menuStyle} aria-label="Selecionar projeto">
          {projects.map((project) => {
            const isCurrent = project.id === currentProjectId;
            return (
              <button
                key={project.id}
                type="button"
                role="option"
                aria-selected={isCurrent}
                style={isCurrent ? activeItemStyle : itemStyle}
                onClick={() => handleSelect(project.id)}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.background = 'var(--lk-accent-soft)';
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.background = 'transparent';
                }}
              >
                {isCurrent && <Icon name="Check" size="sm" style={{ width: 12, height: 12, flexShrink: 0 }} />}
                <span style={nameSpanStyle}>{project.name}</span>
              </button>
            );
          })}
          <div style={separatorStyle} />
          <button
            type="button"
            role="option"
            aria-selected={false}
            style={itemStyle}
            onClick={handleGoToProjects}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.background = 'var(--lk-accent-soft)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.background = 'transparent';
            }}
          >
            <Icon name="FolderOpen" size="sm" style={{ width: 12, height: 12, flexShrink: 0 }} />
            <span style={nameSpanStyle}>Ver todos os projetos</span>
          </button>
        </div>
      )}
    </div>
  );
}
