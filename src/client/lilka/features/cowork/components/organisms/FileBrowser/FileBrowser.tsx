import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { trpc } from '@/client/lilka/service';
import { useWorkspace } from '../../pages/Workspace/WorkspaceContext';
import './FileBrowser.css';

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
    <div className="lilka-file-browser">
      <div className="file-browser-toolbar">
        <button
          className="file-browser-back-btn"
          onClick={goUp}
          disabled={isHome}
          type="button"
          aria-label="Voltar"
        >
          <Icon name="arrow-left" size={18} />
        </button>
        <div className="file-browser-breadcrumb">
          {breadcrumbSegments.map((seg, i) => (
            <span key={seg.path} style={{ display: 'contents' }}>
              {i > 0 && <span className="breadcrumb-separator">/</span>}
              <button
                className="breadcrumb-segment"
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
            className={`file-browser-toggle-hidden ${showHidden ? 'active' : ''}`}
            onClick={() => setShowHidden((p) => !p)}
            type="button"
            title={showHidden ? 'Ocultar arquivos ocultos' : 'Mostrar arquivos ocultos'}
          >
            <Icon name={showHidden ? 'eye-off' : 'eye'} size={14} />
          </button>
        )}
        <button
          className={`file-browser-toggle-hidden ${isSearchOpen ? 'active' : ''}`}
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
        <div className="file-browser-search-bar">
          <Icon name="search" size={14} />
          <input
            ref={searchInputRef}
            className="file-browser-search-input"
            type="text"
            placeholder="Pesquisar conteudo nos arquivos..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              className="file-browser-search-clear"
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

      <div className="file-browser-body" ref={bodyRef}>
        {isSearchOpen && debouncedQuery.length >= 1 ? (
          <div className="file-browser-grid">
            {isSearching ? (
              <div className="file-browser-empty">
                <Typography variant="body" color="surface-variant">
                  Pesquisando...
                </Typography>
              </div>
            ) : searchResults && searchResults.length > 0 ? (
              <>
                <div className="file-browser-search-count">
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
                      className="file-browser-search-result"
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
                      <div className="search-result-header">
                        <Icon name="file" size={14} />
                        <span className="search-result-file">{relativePath}</span>
                        <span className="search-result-line">:{result.line}</span>
                      </div>
                      <pre className="search-result-content">{result.content}</pre>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="file-browser-empty">
                <Typography variant="body" color="surface-variant">
                  Nenhum resultado encontrado
                </Typography>
              </div>
            )}
          </div>
        ) : (
          <div className={`file-browser-grid ${selectedFile ? 'with-preview' : ''}`}>
            {isLoading ? (
              <div className="file-browser-empty">
                <Typography variant="body" color="surface-variant">
                  Carregando...
                </Typography>
              </div>
            ) : error ? (
              <div className="file-browser-empty">
                <Typography variant="body" color="surface-variant">
                  Erro ao listar: {error.message}
                </Typography>
              </div>
            ) : filteredEntries && filteredEntries.length > 0 ? (
              <>
                {!showHidden && hiddenCount > 0 && (
                  <div className="file-browser-hidden-banner">
                    <Typography variant="body" color="surface-variant">
                      {hiddenCount} oculto(s)
                    </Typography>
                  </div>
                )}
                {filteredEntries.map((entry) => (
                  <div
                    key={entry.name}
                    className={`file-browser-entry ${selectedFile?.name === entry.name && !entry.isDirectory ? 'selected' : ''}`}
                    onClick={() => handleEntryClick(entry)}
                    draggable={!entry.isDirectory}
                    onDragStart={(e) => handleDragStart(e, entry)}
                  >
                    <Icon name={entry.isDirectory ? 'folder' : 'file'} size={18} />
                    <span className="file-browser-entry-name">
                      <Typography variant="body">{entry.name}</Typography>
                    </span>
                    <span className="file-browser-entry-meta">
                      {entry.isDirectory ? '' : formatSize(entry.size)}
                    </span>
                  </div>
                ))}
              </>
            ) : (
              <div className="file-browser-empty">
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
            <div className="file-preview-resize" onMouseDown={handlePreviewResize} />
            <div className="file-preview-pane" style={{ width: previewWidth }}>
              <div className="file-preview-header">
                <Typography variant="body" className="file-preview-name">
                  {selectedFile.name}
                </Typography>
                <button
                  className="file-preview-close"
                  onClick={() => setSelectedFile(null)}
                  type="button"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>

              {isImageFile(selectedFile.name) && binaryData && (
                <div className="file-preview-visual">
                  <img
                    src={`data:${binaryData.mimeType};base64,${binaryData.base64}`}
                    alt={selectedFile.name}
                    className="file-preview-image"
                  />
                </div>
              )}

              {isPdfFile(selectedFile.name) && binaryData && (
                <div className="file-preview-visual file-preview-visual--full">
                  <iframe
                    src={`data:application/pdf;base64,${binaryData.base64}`}
                    title={selectedFile.name}
                    className="file-preview-pdf"
                  />
                </div>
              )}

              {isTextFile(selectedFile.name) && fileContent !== undefined && (
                <div className="file-preview-content">
                  <pre className="file-preview-code">{fileContent.slice(0, 10000)}</pre>
                </div>
              )}

              {!isTextFile(selectedFile.name) &&
                !isImageFile(selectedFile.name) &&
                !isPdfFile(selectedFile.name) && (
                  <div className="file-preview-hint">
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
