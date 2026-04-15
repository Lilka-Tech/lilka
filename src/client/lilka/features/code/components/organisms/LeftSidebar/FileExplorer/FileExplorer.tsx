import { useEffect } from 'react';
import { useEditor } from '../../../../contexts/EditorContext';
import { useProject } from '../../../../contexts/ProjectContext';
import { useFileTree } from '../../../../hooks/useFileTree';
import { FileTreeNode } from '../../../FileTreeNode/FileTreeNode';

export function FileExplorer() {
  const { projectRoot } = useProject();
  const { openFile } = useEditor();
  const { tree, loadRoot, toggleDirectory } = useFileTree(projectRoot);

  useEffect(() => {
    loadRoot();
  }, [loadRoot]);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[color:var(--outline-variant)] px-4 py-3 text-[11px] uppercase tracking-[1px] text-[color:var(--on-surface-variant)]">
        Explorer
      </div>
      <div className="flex-1 overflow-y-auto py-1.5">
        {tree.map((node) => (
          <FileTreeNode
            key={node.path}
            node={node}
            depth={0}
            onFileClick={openFile}
            onDirectoryToggle={toggleDirectory}
          />
        ))}
        {tree.length === 0 && (
          <div className="p-4 text-center text-xs text-[color:var(--on-surface-variant)]">
            No project open
          </div>
        )}
      </div>
    </div>
  );
}
