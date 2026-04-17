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
    <div className="flex flex-1 flex-col overflow-hidden">
      {isMarkdown && (
        <div className="flex shrink-0 gap-[var(--spacing-2)] border-b border-[color:var(--outline-variant)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
          <button className={`lilka-btn btn-var-${!isPreview ? 'primary' : 'ghost'} btn-size-sm`} onClick={() => setIsPreview(false)} type="button">
            Editar
          </button>
          <button className={`lilka-btn btn-var-${isPreview ? 'primary' : 'ghost'} btn-size-sm`} onClick={() => setIsPreview(true)} type="button">
            Visualizar
          </button>
        </div>
      )}

      {isMarkdown && isPreview ? (
        <div className={`${MSG_MARKDOWN} flex-1 overflow-auto bg-surface-container-low p-[var(--spacing-4)]`}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{content || '*Nenhum conteúdo*'}</ReactMarkdown>
        </div>
      ) : (
        <textarea
          className={`${skillTemplateEditor} w-full flex-1 resize-none font-[family-name:'Courier_New',monospace]`}
          value={content}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
};
