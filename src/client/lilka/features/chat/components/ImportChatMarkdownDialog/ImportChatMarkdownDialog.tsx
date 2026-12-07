import { type ChangeEvent, type CSSProperties, type DragEvent, type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

export interface ImportChatAgentOption {
  id: string;
  name: string;
}

export interface ImportChatMarkdownPayload {
  markdown: string;
  filename?: string;
  title?: string;
  targetId?: string;
  targetName?: string | null;
}

export interface ImportChatMarkdownDialogProps {
  isOpen: boolean;
  agents: ImportChatAgentOption[];
  defaultAgentId?: string | null;
  isPending?: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: (payload: ImportChatMarkdownPayload) => void;
}

const labelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: 12,
  color: 'var(--lk-fg-2)',
};

export function ImportChatMarkdownDialog({
  isOpen,
  agents,
  defaultAgentId = null,
  isPending = false,
  errorMessage = null,
  onCancel,
  onConfirm,
}: ImportChatMarkdownDialogProps) {
  const [markdown, setMarkdown] = useState('');
  const [filename, setFilename] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setMarkdown('');
    setFilename(undefined);
    setTitle('');
    setLocalError(null);
    setIsDragging(false);
    const preferred = defaultAgentId && agents.some((agent) => agent.id === defaultAgentId) ? defaultAgentId : (agents[0]?.id ?? '');
    setSelectedAgentId(preferred);
  }, [isOpen, defaultAgentId, agents]);

  const loadFile = async (file: File) => {
    try {
      const content = await file.text();
      setMarkdown(content);
      setFilename(file.name);
      setLocalError(null);
    } catch {
      setLocalError(uiText('chat.importMarkdown.errorEmpty'));
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void loadFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isPending) return;
    const trimmed = markdown.trim();
    if (!trimmed) {
      setLocalError(uiText('chat.importMarkdown.errorEmpty'));
      return;
    }
    setLocalError(null);
    const selectedAgent = agents.find((agent) => agent.id === selectedAgentId);
    onConfirm({
      markdown: trimmed,
      filename,
      title: title.trim() || undefined,
      targetId: selectedAgent?.id,
      targetName: selectedAgent?.name ?? null,
    });
  };

  const displayedError = errorMessage || localError;
  const canSubmit = !isPending && markdown.trim().length > 0;

  return (
    <Dialog
      open={isOpen}
      onClose={onCancel}
      pending={isPending}
      width={540}
      title={uiText('chat.importMarkdown.title')}
      description={uiText('chat.importMarkdown.description')}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isPending} type="button">
            {uiText('common.cancel')}
          </Button>
          <Button variant="primary" size="sm" disabled={!canSubmit} type="submit" form={formId}>
            {isPending ? uiText('chat.importMarkdown.importing') : uiText('chat.importMarkdown.confirm')}
          </Button>
        </>
      }
    >
      <Stack as="form" id={formId} onSubmit={handleSubmit} gap={12}>
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 8,
            border: `1px dashed ${isDragging ? 'var(--lk-accent)' : 'var(--lk-border-strong)'}`,
            background: isDragging ? 'var(--lk-bg-3)' : 'var(--lk-bg-2)',
          }}
        >
          <Text as="span" size={12} tone="secondary" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {filename ? uiText('chat.importMarkdown.fileLoaded', { value0: filename }) : '.md / .markdown'}
          </Text>
          <input ref={fileInputRef} type="file" accept=".md,.markdown,text/markdown,text/plain" onChange={handleFileChange} style={{ display: 'none' }} />
          <Button type="button" variant="default" size="sm" disabled={isPending} onClick={() => fileInputRef.current?.click()}>
            <Icon name="FolderImport" size="sm" aria-hidden="true" />
            {uiText('chat.importMarkdown.chooseFile')}
          </Button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: agents.length > 0 ? '1fr 1fr' : '1fr', gap: 10 }}>
          <label style={labelStyle}>
            <span>{uiText('chat.importMarkdown.titleLabel')}</span>
            <input
              className={INPUT_CLASS}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={isPending}
              placeholder={uiText('chat.importMarkdown.titlePlaceholder')}
              maxLength={200}
              style={{ width: '100%', fontSize: 12.5, height: 36 }}
            />
          </label>
          {agents.length > 0 && (
            <label style={labelStyle}>
              <span>{uiText('chat.importMarkdown.agentLabel')}</span>
              <select
                className={INPUT_CLASS}
                value={selectedAgentId}
                onChange={(event) => setSelectedAgentId(event.target.value)}
                disabled={isPending}
                style={{ width: '100%', fontSize: 12.5, height: 36 }}
              >
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <label style={labelStyle}>
          <span>{uiText('chat.importMarkdown.contentLabel')}</span>
          <textarea
            className={INPUT_CLASS}
            value={markdown}
            onChange={(event) => {
              setMarkdown(event.target.value);
              if (localError) setLocalError(null);
            }}
            disabled={isPending}
            placeholder={uiText('chat.importMarkdown.contentPlaceholder')}
            rows={8}
            style={{
              width: '100%',
              fontSize: 12,
              fontFamily: 'var(--lk-font-mono, monospace)',
              lineHeight: 1.45,
              resize: 'vertical',
              minHeight: 140,
            }}
          />
        </label>

        {displayedError && (
          <InlineStatus tone="error" compact>
            {displayedError}
          </InlineStatus>
        )}
      </Stack>
    </Dialog>
  );
}
