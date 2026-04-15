import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';

const root = 'h-full flex flex-col';
const toolbar = cn(
  'flex items-center gap-[var(--spacing-3)]',
  'px-[var(--spacing-4)] py-[var(--spacing-3)]',
  'border-b border-[var(--outline-variant)] shrink-0',
);
const iconBtn = cn(
  'bg-transparent border-0 cursor-pointer text-[var(--on-surface-variant)]',
  'p-[var(--spacing-1)] rounded-sm flex items-center',
  'transition-colors duration-150',
  'hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
  'disabled:opacity-30 disabled:cursor-default',
);
const breadcrumb = cn('flex items-center gap-[var(--spacing-1)] flex-1 min-w-0 overflow-x-auto');
const breadcrumbSegment = cn(
  'bg-transparent border-0 cursor-pointer text-[var(--on-surface-variant)]',
  'text-sm px-[var(--spacing-2)] py-[var(--spacing-1)] rounded-sm whitespace-nowrap',
  'transition-colors duration-150',
  'hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
  'last:text-[var(--on-surface)] last:font-medium',
);
const breadcrumbSeparator = 'text-[var(--on-surface-variant)] text-xs shrink-0';
const toggleBtn = cn(
  'bg-transparent border border-[var(--outline-variant)] cursor-pointer',
  'text-[var(--on-surface-variant)] px-[var(--spacing-2)] py-[var(--spacing-1)] rounded-sm',
  'flex items-center shrink-0',
  'transition-[background,color,border-color] duration-150',
  'hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]',
);
const toggleBtnActive =
  'bg-[var(--surface-container-high)] text-[var(--on-surface)] border-[var(--outline)]';
const body = 'flex-1 flex min-h-0';
const grid = cn(
  'flex-1 overflow-y-auto p-[var(--spacing-4)]',
  'flex flex-col gap-[var(--spacing-1)]',
);
const gridWithPreview = 'border-r border-[var(--outline-variant)]';
const entry = cn(
  'flex items-center gap-[var(--spacing-3)]',
  'px-[var(--spacing-3)] py-[var(--spacing-2)] rounded-sm cursor-pointer',
  'transition-colors duration-150 select-none',
  'hover:bg-[var(--surface-container-high)]',
  '[&[draggable=true]]:cursor-grab [&[draggable=true]]:active:cursor-grabbing [&[draggable=true]]:active:opacity-70',
);
const entrySelected = 'bg-[var(--surface-container-high)] text-[var(--on-surface)]';
const entryName = 'flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap';
const entryMeta = 'text-[var(--on-surface-variant)] text-xs whitespace-nowrap';
const empty = 'flex-1 flex items-center justify-center text-[var(--on-surface-variant)]';
const hiddenBanner = cn(
  'inline-flex items-center px-[var(--spacing-2)] py-[var(--spacing-1)]',
  'bg-[var(--surface-container-low)] rounded-full mb-[var(--spacing-2)] text-xs',
);
const previewResize = cn(
  'w-1 cursor-col-resize bg-transparent shrink-0 transition-colors duration-150',
  'hover:bg-[var(--on-surface-variant)] active:bg-[var(--on-surface-variant)]',
);
const previewPane = 'shrink-0 flex flex-col overflow-hidden';
const previewHeader = cn(
  'flex items-center justify-between',
  'px-[var(--spacing-3)] py-[var(--spacing-2)]',
  'border-b border-[var(--outline-variant)] shrink-0',
);
const previewName = 'text-sm whitespace-nowrap overflow-hidden text-ellipsis opacity-70';
const previewClose = cn(
  'bg-transparent border-0 cursor-pointer text-[var(--on-surface-variant)]',
  'p-0.5 rounded-sm flex items-center shrink-0',
  'hover:text-[var(--on-surface)]',
);
const previewContent = 'flex-1 min-h-0 overflow-auto';
const previewCode = cn(
  'm-0 p-[var(--spacing-3)] font-mono text-[11px] leading-[1.5]',
  'text-[var(--on-surface)] whitespace-pre-wrap break-all',
);
const previewVisual = cn(
  'flex-1 min-h-0 flex items-center justify-center',
  'p-[var(--spacing-3)] overflow-auto',
);
const previewVisualFull = '!p-0';
const previewImage = 'max-w-full max-h-full object-contain';
const previewPdf = 'w-full h-full border-0';
const previewHint = cn(
  'flex-1 flex flex-col items-center justify-center',
  'gap-[var(--spacing-2)] text-center p-[var(--spacing-4)]',
);
const searchBar = cn(
  'flex items-center gap-[var(--spacing-2)]',
  'px-[var(--spacing-4)] py-[var(--spacing-2)]',
  'border-b border-[var(--outline-variant)] bg-[var(--surface-container-low)]',
  'shrink-0 text-[var(--on-surface-variant)]',
);
const searchInput = cn(
  'flex-1 bg-transparent border-0 outline-none',
  'text-[var(--on-surface)] text-sm font-sans',
  'placeholder:text-[var(--on-surface-variant)] placeholder:opacity-60',
);
const searchClear = cn(
  'bg-transparent border-0 cursor-pointer text-[var(--on-surface-variant)]',
  'p-0.5 rounded-sm flex items-center',
  'hover:text-[var(--on-surface)]',
);
const searchCount = 'py-[var(--spacing-1)] mb-[var(--spacing-1)]';
const searchResult = cn(
  'px-[var(--spacing-3)] py-[var(--spacing-2)] rounded-sm cursor-pointer',
  'transition-colors duration-150 hover:bg-[var(--surface-container-high)]',
);
const searchResultHeader = 'flex items-center gap-[var(--spacing-2)] mb-[var(--spacing-1)]';
const searchResultFile = cn(
  'text-sm text-[var(--on-surface)] font-medium',
  'overflow-hidden text-ellipsis whitespace-nowrap min-w-0',
);
const searchResultLine = 'text-xs text-[var(--on-surface-variant)] shrink-0';
const searchResultContent = cn(
  'm-0 px-[var(--spacing-2)] py-[var(--spacing-1)] font-mono text-[11px] leading-[1.4]',
  'text-[var(--on-surface-variant)] whitespace-nowrap overflow-hidden text-ellipsis',
  'bg-[var(--surface-container-low)] rounded-[var(--radius-xs)]',
);

function formatSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** i).toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.css',
  '.html',
  '.xml',
  '.yaml',
  '.yml',
  '.toml',
  '.env',
  '.sh',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.sql',
  '.csv',
  '.log',
  '.gitignore',
  '.editorconfig',
  '.svg',
  '.graphql',
  '.prisma',
  '.tf',
  '.cfg',
  '.ini',
  '.conf',
]);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico']);
const PDF_EXTENSIONS = new Set(['.pdf']);

function getExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function isTextFile(name: string): boolean {
  return TEXT_EXTENSIONS.has(getExtension(name));
}

function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(getExtension(name));
}

function isPdfFile(name: string): boolean {
  return PDF_EXTENSIONS.has(getExtension(name));
}

function getFileTypeLabel(name: string): string {
  const ext = getExtension(name);
  const map: Record<string, string> = {
    '.pdf': 'Documento PDF',
    '.doc': 'Documento Word',
    '.docx': 'Documento Word',
    '.xls': 'Planilha Excel',
    '.xlsx': 'Planilha Excel',
    '.ppt': 'Apresentação PowerPoint',
    '.pptx': 'Apresentação PowerPoint',
    '.png': 'Imagem PNG',
    '.jpg': 'Imagem JPEG',
    '.jpeg': 'Imagem JPEG',
    '.gif': 'Imagem GIF',
    '.svg': 'Imagem SVG',
    '.webp': 'Imagem WebP',
    '.mp3': 'Áudio MP3',
    '.wav': 'Áudio WAV',
    '.mp4': 'Vídeo MP4',
    '.mov': 'Vídeo MOV',
    '.zip': 'Arquivo ZIP',
    '.tar': 'Arquivo TAR',
    '.gz': 'Arquivo GZ',
    '.dmg': 'Disco DMG',
    '.ts': 'TypeScript',
    '.tsx': 'TypeScript React',
    '.js': 'JavaScript',
    '.jsx': 'JavaScript React',
    '.py': 'Python',
    '.rb': 'Ruby',
    '.go': 'Go',
    '.rs': 'Rust',
    '.java': 'Java',
    '.css': 'CSS',
    '.html': 'HTML',
    '.json': 'JSON',
    '.yaml': 'YAML',
    '.yml': 'YAML',
    '.md': 'Markdown',
    '.txt': 'Texto',
    '.csv': 'CSV',
    '.sql': 'SQL',
    '.sh': 'Shell Script',
  };
  return map[ext] || `Arquivo ${ext || 'desconhecido'}`;
}

interface SelectedFile {
  name: string;
  path: string;
}

export const FileBrowser: React.FC = () => {
  const {
    selectedFilePath,
    setSelectedFilePath,
    setActivePanel,
    isRightSidebarOpen,
    toggleRightSidebar,
  } = useWorkspace();
  const [selectedFile, setSelectedFile] = useState<SelectedFile | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(320);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isDragging = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Focus search input when opened
  useEffect(() => {
    if (isSearchOpen) searchInputRef.current?.focus();
  }, [isSearchOpen]);

  const handlePreviewResize = useCallback(() => {
    isDragging.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current || !bodyRef.current) return;
      const rect = bodyRef.current.getBoundingClientRect();
      const newWidth = rect.right - e.clientX;
      setPreviewWidth(Math.max(200, Math.min(600, newWidth)));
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
  const currentPath = selectedFilePath || '~';

  const {
    data: entries,
    isLoading,
    error,
  } = trpc.filesystemRouter.listDirectory.useQuery(currentPath);

  const { data: fileStat } = trpc.filesystemRouter.getFileStat.useQuery(selectedFile?.path || '', {
    enabled: !!selectedFile,
  });

  const { data: fileContent } = trpc.filesystemRouter.readFile.useQuery(selectedFile?.path || '', {
    enabled: !!selectedFile && isTextFile(selectedFile.name),
  });

  const canPreviewBinary =
    selectedFile && (isImageFile(selectedFile.name) || isPdfFile(selectedFile.name));

  const { data: binaryData } = trpc.filesystemRouter.readFileBinary.useQuery(
    selectedFile?.path || '',
    { enabled: !!canPreviewBinary },
  );

  const { data: searchResults, isLoading: isSearching } =
    trpc.filesystemRouter.searchFiles.useQuery(
      { path: currentPath, query: debouncedQuery },
      { enabled: isSearchOpen && debouncedQuery.length >= 1 },
    );

  const navigateTo = (path: string) => {
    setSelectedFilePath(path);
    setSelectedFile(null);
    setActivePanel('FILE_BROWSER');
  };

  const buildChildPath = (name: string) => {
    if (currentPath === '~') return `~/${name}`;
    return `${currentPath}/${name}`;
  };

  const handleEntryClick = (entry: { name: string; isDirectory: boolean }) => {
    const newPath = buildChildPath(entry.name);
    if (entry.isDirectory) {
      navigateTo(newPath);
    } else {
      setSelectedFile({ name: entry.name, path: newPath });
    }
  };

  const handleDragStart = (e: React.DragEvent, entry: { name: string; isDirectory: boolean }) => {
    if (entry.isDirectory) return;
    const filePath = buildChildPath(entry.name);
    e.dataTransfer.setData('text/plain', filePath);
    e.dataTransfer.setData('application/x-lilka-file', filePath);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const isHome = currentPath === '~';

  const goUp = () => {
    if (isHome) return;
    const parent = currentPath.replace(/\/[^/]+$/, '') || '~';
    navigateTo(parent);
  };

  // Build breadcrumb segments from ~ relative path
  const breadcrumbSegments: { label: string; path: string }[] = [{ label: '~', path: '~' }];
  if (currentPath !== '~' && currentPath.startsWith('~/')) {
    const relative = currentPath.slice(2);
    const parts = relative.split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      breadcrumbSegments.push({
        label: parts[i],
        path: `~/${parts.slice(0, i + 1).join('/')}`,
      });
    }
  }

  const filteredEntries = entries
    ?.filter((e) => showHidden || !e.name.startsWith('.'))
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  const totalCount = entries?.length || 0;
  const hiddenCount = entries?.filter((e) => e.name.startsWith('.')).length || 0;

  return (
    <div className={root}>
      <div className={toolbar}>
        <button
          className={iconBtn}
          onClick={goUp}
          disabled={isHome}
          type="button"
          aria-label="Voltar"
        >
          <Icon name="arrow-left" size={18} />
        </button>
        <div className={breadcrumb}>
          {breadcrumbSegments.map((seg, i) => (
            <span key={seg.path} style={{ display: 'contents' }}>
              {i > 0 && <span className={breadcrumbSeparator}>/</span>}
              <button
                className={breadcrumbSegment}
                onClick={() => navigateTo(seg.path)}
                type="button"
              >
                {seg.label}
              </button>
            </span>
          ))}
        </div>
        {hiddenCount > 0 && (
          <button
            className={cn(toggleBtn, showHidden && toggleBtnActive)}
            onClick={() => setShowHidden((p) => !p)}
            type="button"
            title={showHidden ? 'Ocultar arquivos ocultos' : 'Mostrar arquivos ocultos'}
          >
            <Icon name={showHidden ? 'eye-off' : 'eye'} size={14} />
          </button>
        )}
        <button
          className={cn(toggleBtn, isSearchOpen && toggleBtnActive)}
          onClick={() => {
            setIsSearchOpen((p) => !p);
            if (isSearchOpen) {
              setSearchQuery('');
              setDebouncedQuery('');
            }
          }}
          type="button"
          title="Pesquisar nos arquivos"
        >
          <Icon name="search" size={14} />
        </button>
        <button
          className="panel-sidebar-toggle"
          onClick={toggleRightSidebar}
          type="button"
          aria-label={isRightSidebarOpen ? 'Recolher chat' : 'Expandir chat'}
        >
          <Icon name={isRightSidebarOpen ? 'panel-right' : 'menu'} size={18} />
        </button>
      </div>

      {isSearchOpen && (
        <div className={searchBar}>
          <Icon name="search" size={14} />
          <input
            ref={searchInputRef}
            className={searchInput}
            type="text"
            placeholder="Pesquisar conteudo nos arquivos..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              className={searchClear}
              onClick={() => {
                setSearchQuery('');
                setDebouncedQuery('');
              }}
              type="button"
            >
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
      )}

      <div className={body} ref={bodyRef}>
        {isSearchOpen && debouncedQuery.length >= 1 ? (
          <div className={grid}>
            {isSearching ? (
              <div className={empty}>
                <Typography variant="body" color="surface-variant">
                  Pesquisando...
                </Typography>
              </div>
            ) : searchResults && searchResults.length > 0 ? (
              <>
                <div className={searchCount}>
                  <Typography variant="label" color="surface-variant">
                    {searchResults.length}
                    {searchResults.length >= 100 ? '+' : ''} resultado(s)
                  </Typography>
                </div>
                {searchResults.map((result, idx) => {
                  const fileName = result.filePath.split('/').pop() || result.filePath;
                  const relativePath = result.filePath.startsWith(currentPath.replace('~', ''))
                    ? result.filePath.slice(currentPath.replace('~', '').length + 1)
                    : result.filePath;
                  return (
                    <div
                      key={`${result.filePath}:${result.line}:${idx}`}
                      className={searchResult}
                      onClick={() => {
                        const dirPath = result.filePath.replace(/\/[^/]+$/, '');
                        const tildeDir = dirPath.startsWith('/Users/')
                          ? dirPath.replace(/^\/Users\/[^/]+/, '~')
                          : dirPath;
                        setSelectedFilePath(tildeDir);
                        const tildePath = result.filePath.startsWith('/Users/')
                          ? result.filePath.replace(/^\/Users\/[^/]+/, '~')
                          : result.filePath;
                        setSelectedFile({ name: fileName, path: tildePath });
                      }}
                    >
                      <div className={searchResultHeader}>
                        <Icon name="file" size={14} />
                        <span className={searchResultFile}>{relativePath}</span>
                        <span className={searchResultLine}>:{result.line}</span>
                      </div>
                      <pre className={searchResultContent}>{result.content}</pre>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className={empty}>
                <Typography variant="body" color="surface-variant">
                  Nenhum resultado encontrado
                </Typography>
              </div>
            )}
          </div>
        ) : (
          <div className={cn(grid, selectedFile && gridWithPreview)}>
            {isLoading ? (
              <div className={empty}>
                <Typography variant="body" color="surface-variant">
                  Carregando...
                </Typography>
              </div>
            ) : error ? (
              <div className={empty}>
                <Typography variant="body" color="surface-variant">
                  Erro ao listar: {error.message}
                </Typography>
              </div>
            ) : filteredEntries && filteredEntries.length > 0 ? (
              <>
                {!showHidden && hiddenCount > 0 && (
                  <div className={hiddenBanner}>
                    <Typography variant="body" color="surface-variant">
                      {hiddenCount} oculto(s)
                    </Typography>
                  </div>
                )}
                {filteredEntries.map((fsEntry) => (
                  <div
                    key={fsEntry.name}
                    className={cn(
                      entry,
                      selectedFile?.name === fsEntry.name && !fsEntry.isDirectory && entrySelected,
                    )}
                    onClick={() => handleEntryClick(fsEntry)}
                    draggable={!fsEntry.isDirectory}
                    onDragStart={(e) => handleDragStart(e, fsEntry)}
                  >
                    <Icon name={fsEntry.isDirectory ? 'folder' : 'file'} size={18} />
                    <span className={entryName}>
                      <Typography variant="body">{fsEntry.name}</Typography>
                    </span>
                    <span className={entryMeta}>
                      {fsEntry.isDirectory ? '' : formatSize(fsEntry.size)}
                    </span>
                  </div>
                ))}
              </>
            ) : (
              <div className={empty}>
                <Typography variant="body" color="surface-variant">
                  {totalCount > 0 && hiddenCount > 0
                    ? `${hiddenCount} arquivo(s) oculto(s). Clique no ícone de olho para exibir.`
                    : 'Pasta vazia'}
                </Typography>
              </div>
            )}
          </div>
        )}

        {selectedFile && (
          <>
            <div className={previewResize} onMouseDown={handlePreviewResize} />
            <div className={previewPane} style={{ width: previewWidth }}>
              <div className={previewHeader}>
                <Typography variant="body" className={previewName}>
                  {selectedFile.name}
                </Typography>
                <button
                  className={previewClose}
                  onClick={() => setSelectedFile(null)}
                  type="button"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>

              {isImageFile(selectedFile.name) && binaryData && (
                <div className={previewVisual}>
                  <img
                    src={`data:${binaryData.mimeType};base64,${binaryData.base64}`}
                    alt={selectedFile.name}
                    className={previewImage}
                  />
                </div>
              )}

              {isPdfFile(selectedFile.name) && binaryData && (
                <div className={cn(previewVisual, previewVisualFull)}>
                  <iframe
                    src={`data:application/pdf;base64,${binaryData.base64}`}
                    title={selectedFile.name}
                    className={previewPdf}
                  />
                </div>
              )}

              {isTextFile(selectedFile.name) && fileContent !== undefined && (
                <div className={previewContent}>
                  <pre className={previewCode}>{fileContent.slice(0, 10000)}</pre>
                </div>
              )}

              {!isTextFile(selectedFile.name) &&
                !isImageFile(selectedFile.name) &&
                !isPdfFile(selectedFile.name) && (
                  <div className={previewHint}>
                    <Typography variant="body" color="surface-variant">
                      Pré-visualização não disponível.
                    </Typography>
                    <Typography variant="label" color="surface-variant">
                      {getFileTypeLabel(selectedFile.name)}
                      {fileStat ? ` • ${formatSize(fileStat.size)}` : ''}
                    </Typography>
                  </div>
                )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
