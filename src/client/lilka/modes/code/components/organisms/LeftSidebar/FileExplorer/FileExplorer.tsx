import { useEffect } from 'react';
import { useEditor } from '../../../../contexts/EditorContext';
import { useProject } from '../../../../contexts/ProjectContext';
import { useFileTree } from '../../../../hooks/useFileTree';
import { FileTreeNode } from '../../../molecules/FileTreeNode/FileTreeNode';
import './FileExplorer.css';

export function FileExplorer() {
  const { projectRoot } = useProject();
  const { openFile } = useEditor();
  const { tree, loadRoot, toggleDirectory } = useFileTree(projectRoot);

  useEffect(() => {
    loadRoot();
  }, [loadRoot]);

  return (
    <div className="file-explorer">
      <div className="file-explorer__header">Explorer</div>
      <div className="file-explorer__tree">
        {tree.map((node) => (
          <FileTreeNode
            key={node.path}
            node={node}
            depth={0}
            onFileClick={openFile}
            onDirectoryToggle={toggleDirectory}
          />
        ))}
        {tree.length === 0 && <div className="file-explorer__empty">No project open</div>}
      </div>
    </div>
  );
}
