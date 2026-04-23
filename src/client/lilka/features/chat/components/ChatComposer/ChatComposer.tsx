import { type KeyboardEvent, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { trpc } from '@/client/lilka/service';

export interface ChatComposerAttachment {
  id: string;
  name: string;
  extension: string;
  size: number;
  file: File;
}

export interface ChatComposerProps {
  onSend: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  disabled?: boolean;
  placeholder?: string;
}

function extractExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

function estimateCost(text: string): string {
  const chars = text.length;
  if (chars === 0) return '~$0.00';
  const tokens = chars / 4;
  const usd = tokens * 0.000002;
  return `~$${usd.toFixed(2)} estimado`;
}

type PlusSubmenu = null | 'skills' | 'templates';

/**
 * ChatComposer — bottom composer card with textarea, attachment preview,
 * `+` menu, cost hint and primary Send button. Submits on click or Enter
 * (Shift+Enter inserts newline). The plus-menu exposes three actions:
 * - Inserir contexto (disabled: needs a workspace picker UX)
 * - Adicionar skill: inserts `@skill:<name>` into the textarea
 * - Usar template: replaces the textarea with the command's inputTemplate
 */
export function ChatComposer({ onSend, disabled = false, placeholder = 'Pergunte algo… · Enter para enviar' }: ChatComposerProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatComposerAttachment[]>([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [submenu, setSubmenu] = useState<PlusSubmenu>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({}, { enabled: plusMenuOpen && submenu === 'skills' });
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery(undefined, { enabled: plusMenuOpen && submenu === 'templates' });

  const closeMenu = () => {
    setPlusMenuOpen(false);
    setSubmenu(null);
  };

  const insertAtCursor = (insertion: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((t) => (t ? `${t} ${insertion}` : insertion));
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = `${text.slice(0, start)}${insertion}${text.slice(end)}`;
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + insertion.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSkillInsert = (name: string) => {
    insertAtCursor(`@skill:${name} `);
    closeMenu();
  };

  const handleTemplateUse = (template: string) => {
    const withCursor = template.includes('{{input}}') ? template.replace('{{input}}', '') : template;
    setText(withCursor);
    closeMenu();
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || isSubmitting) return;
    setIsSubmitting(true);
    setText('');
    setAttachments([]);
    try {
      await onSend(trimmed, attachments);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const next: ChatComposerAttachment[] = [];
    for (const file of Array.from(files)) {
      next.push({
        id: `${file.name}-${file.lastModified}-${file.size}`,
        name: file.name,
        extension: extractExtension(file.name),
        size: file.size,
        file,
      });
    }
    setAttachments((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const costHint = estimateCost(text);
  const canSend = !disabled && !isSubmitting && (text.trim().length > 0 || attachments.length > 0);

  const skills = skillsQuery.data ?? [];
  const commands = commandsQuery.data ?? [];

  return (
    <div style={{ padding: '12px 20px 20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 720, position: 'relative' }}>
        <div
          style={{
            background: 'var(--lk-panel)',
            border: '1px solid var(--lk-border-strong)',
            borderRadius: 12,
            boxShadow: 'var(--lk-sh-3)',
            padding: 10,
            opacity: disabled ? 0.6 : 1,
          }}
        >
          {attachments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {attachments.map((a) => (
                <FileAttachmentChip key={a.id} name={a.name} extension={a.extension} onRemove={() => removeAttachment(a.id)} />
              ))}
            </div>
          )}
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={disabled}
            style={{
              width: '100%',
              padding: '4px 6px',
              border: 0,
              background: 'transparent',
              outline: 'none',
              resize: 'none',
              fontSize: 13.5,
              lineHeight: 1.5,
              color: 'var(--lk-fg)',
              fontFamily: 'inherit',
            }}
            aria-label="Mensagem"
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, position: 'relative' }}>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              disabled={disabled}
              onClick={() => {
                setPlusMenuOpen((o) => !o);
                setSubmenu(null);
              }}
              aria-label="Mais opções"
              aria-haspopup="menu"
              aria-expanded={plusMenuOpen}
            >
              <Icon name="Plus" size="sm" />
            </Button>
            {plusMenuOpen && submenu === null && (
              <div
                role="menu"
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 6px)',
                  left: 0,
                  background: 'var(--lk-panel)',
                  border: '1px solid var(--lk-border-strong)',
                  borderRadius: 8,
                  boxShadow: 'var(--lk-sh-3)',
                  padding: 4,
                  minWidth: 200,
                  zIndex: 90,
                }}
              >
                <MenuItem
                  label="Inserir contexto"
                  disabled
                  title="Em breve: picker de workspace/arquivos"
                  onClick={() => {
                    /* reserved */
                  }}
                />
                <MenuItem label="Adicionar skill" onClick={() => setSubmenu('skills')} />
                <MenuItem label="Usar template" onClick={() => setSubmenu('templates')} />
              </div>
            )}
            {plusMenuOpen && submenu === 'skills' && (
              <Popover title="Adicionar skill" onBack={() => setSubmenu(null)}>
                {skillsQuery.isLoading && <div style={popHintStyle}>Carregando…</div>}
                {!skillsQuery.isLoading && skills.length === 0 && <div style={popHintStyle}>Nenhuma skill disponível.</div>}
                {skills.map((s) => (
                  <MenuItem key={s.id} label={s.name} subtitle={s.description} onClick={() => handleSkillInsert(s.name)} />
                ))}
              </Popover>
            )}
            {plusMenuOpen && submenu === 'templates' && (
              <Popover title="Usar template" onBack={() => setSubmenu(null)}>
                {commandsQuery.isLoading && <div style={popHintStyle}>Carregando…</div>}
                {!commandsQuery.isLoading && commands.length === 0 && <div style={popHintStyle}>Nenhum template cadastrado.</div>}
                {commands.map((c) => (
                  <MenuItem
                    key={c.id}
                    label={c.name}
                    subtitle={c.description ?? undefined}
                    onClick={() => handleTemplateUse(c.inputTemplate ?? '')}
                    disabled={!c.inputTemplate}
                    title={!c.inputTemplate ? 'Template sem corpo' : undefined}
                  />
                ))}
              </Popover>
            )}
            <Button variant="ghost" size="sm" disabled={disabled} onClick={() => fileInputRef.current?.click()} aria-label="Anexar arquivo">
              <Icon name="Folder" size="sm" /> Anexar
            </Button>
            <input ref={fileInputRef} type="file" multiple hidden onChange={handleFilesSelected} aria-hidden="true" tabIndex={-1} />
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)' }}>{costHint}</span>
            <Button variant="primary" size="sm" onClick={() => void handleSubmit()} disabled={!canSend}>
              <Icon name="Send" size="sm" /> Enviar
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

const popHintStyle: React.CSSProperties = { padding: '6px 10px', fontSize: 11, color: 'var(--lk-fg-3)' };

function Popover({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div
      role="menu"
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 6px)',
        left: 0,
        background: 'var(--lk-panel)',
        border: '1px solid var(--lk-border-strong)',
        borderRadius: 8,
        boxShadow: 'var(--lk-sh-3)',
        padding: 4,
        minWidth: 260,
        maxHeight: 320,
        overflowY: 'auto',
        zIndex: 90,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px 6px', borderBottom: '1px solid var(--lk-divider)', marginBottom: 4 }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            border: 0,
            background: 'transparent',
            cursor: 'pointer',
            color: 'var(--lk-fg-2)',
            fontSize: 12,
          }}
          aria-label="Voltar"
        >
          <Icon name="ChevR" size="sm" style={{ transform: 'rotate(180deg)' }} /> Voltar
        </button>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{title}</span>
      </div>
      {children}
    </div>
  );
}

function MenuItem({
  label,
  subtitle,
  disabled,
  title,
  onClick,
}: {
  label: string;
  subtitle?: string;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      title={title}
      onClick={onClick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        padding: '6px 10px',
        border: 0,
        background: 'transparent',
        textAlign: 'left',
        fontSize: 12.5,
        color: disabled ? 'var(--lk-fg-4)' : 'var(--lk-fg)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        borderRadius: 6,
        fontFamily: 'inherit',
        gap: 2,
      }}
    >
      <span>{label}</span>
      {subtitle && <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{subtitle}</span>}
    </button>
  );
}
