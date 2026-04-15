import type React from 'react';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MSG_MARKDOWN } from '@/client/lilka/components/molecules/ChatMessage/ChatMessage';
import { skillTemplateEditor } from '../skills-styles';

interface SkillEditorProps {
  content: string;
  onChange: (content: string) => void;
  filePath: string;
}

function getExtension(filePath: string): string {
  const parts = filePath.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
}

export const SkillEditor: React.FC<SkillEditorProps> = ({ content, onChange, filePath }) => {
  const [isPreview, setIsPreview] = useState(false);
  const isMarkdown = getExtension(filePath) === 'md';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
      {isMarkdown && (
        <div
          style={{
            display: 'flex',
            gap: 'var(--spacing-2)',
            padding: 'var(--spacing-2) var(--spacing-3)',
            borderBottom: '1px solid var(--outline-variant)',
            flexShrink: 0,
          }}
        >
          <button
            className={`lilka-btn btn-var-${!isPreview ? 'primary' : 'ghost'} btn-size-sm`}
            onClick={() => setIsPreview(false)}
            type="button"
          >
            Editar
          </button>
          <button
            className={`lilka-btn btn-var-${isPreview ? 'primary' : 'ghost'} btn-size-sm`}
            onClick={() => setIsPreview(true)}
            type="button"
          >
            Visualizar
          </button>
        </div>
      )}

      {isMarkdown && isPreview ? (
        <div
          className={MSG_MARKDOWN}
          style={{
            flex: 1,
            padding: 'var(--spacing-4)',
            background: 'var(--surface-container-low)',
            overflow: 'auto',
          }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {content || '*Nenhum conteúdo*'}
          </ReactMarkdown>
        </div>
      ) : (
        <textarea
          className={skillTemplateEditor}
          value={content}
          onChange={(e) => onChange(e.target.value)}
          style={{
            flex: 1,
            width: '100%',
            fontFamily: '"Courier New", monospace',
            resize: 'none',
          }}
        />
      )}
    </div>
  );
};
