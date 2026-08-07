import { type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { consoleSectionPath } from '@/client/lilka/layouts/ConsoleSidebar';
import { trpc } from '@/client/lilka/service';

const dialogBackdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.002 240 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 75,
};

const dialogStyle: CSSProperties = {
  width: 'min(920px, 94vw)',
  height: 'min(760px, calc(100dvh - 32px))',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const dialogBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const dialogHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const dialogTitleStyle: CSSProperties = {
  fontWeight: 600,
  fontSize: 13,
  color: 'var(--lk-fg)',
  overflowWrap: 'anywhere',
};

const dialogDescriptionStyle: CSSProperties = {
  marginTop: 3,
  color: 'var(--lk-fg-3)',
  fontSize: 12,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const dialogFooterStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 8,
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
};

const controlStyle: CSSProperties = {
  ...inputStyle,
  overflowWrap: 'anywhere',
};

const textAreaStyle: CSSProperties = {
  ...controlStyle,
  padding: '8px 10px',
  minHeight: 60,
  height: 'auto',
  resize: 'vertical',
  fontSize: 12,
  lineHeight: 1.5,
};

const systemPromptStyle: CSSProperties = {
  ...textAreaStyle,
  minHeight: 120,
};

const dialogButtonStyle: CSSProperties = {
  minHeight: 32,
  minWidth: 80,
  maxWidth: '100%',
};

const getFocusableElements = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');

const focusFirstDialogControl = (container: HTMLElement | null, preferred?: HTMLElement | null) => {
  if (!container) return;
  const focusTarget = preferred ?? getFocusableElements(container)[0];
  focusTarget?.focus();
};

const trapDialogFocus = (event: ReactKeyboardEvent<HTMLElement>, container: HTMLElement | null) => {
  if (event.key !== 'Tab' || !container) return;
  const focusableElements = getFocusableElements(container);
  if (focusableElements.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const firstElement = focusableElements[0];
  const lastElement = focusableElements.at(-1);
  if (!lastElement) return;
  if (event.shiftKey && document.activeElement === firstElement) {
    event.preventDefault();
    lastElement.focus();
  } else if (!event.shiftKey && document.activeElement === lastElement) {
    event.preventDefault();
    firstElement.focus();
  }
};

export interface NewAgentDialogProps {
  onClose: () => void;
  onCreated: (agentId: string) => void;
  scopeProjectId?: string | null;
}

export function NewAgentDialog({ onClose, onCreated, scopeProjectId }: NewAgentDialogProps) {
  const utils = trpc.useUtils();
  const dialogRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [description, setDescription] = useState('');
  const [agentType, setAgentType] = useState<'internal' | 'acp'>('internal');
  const [systemPrompt, setSystemPrompt] = useState('Você é um agente especializado. Responda de forma objetiva e útil.');
  const [acpProviderId, setAcpProviderId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isAcpType = agentType === 'acp';

  const acpProvidersQuery = trpc.acpRouter.queryAcpProviders.useQuery(undefined, { enabled: isAcpType });
  const acpProviders = (acpProvidersQuery.data ?? []) as Array<{ id: string; name: string; command: string }>;
  const navigate = useNavigate();

  const createAgent = trpc.agentRouter.createAgent.useMutation({
    onSuccess: (agent) => {
      void utils.agentRouter.queryAgents.invalidate();
      onCreated(agent.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message || 'Não foi possível criar o agente.');
    },
  });

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => focusFirstDialogControl(dialogRef.current, nameInputRef.current));
    return () => {
      cancelAnimationFrame(frame);
      const previousFocus = previousFocusRef.current;
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
      previousFocusRef.current = null;
    };
  }, []);

  const handleSubmit = (event?: FormEvent) => {
    event?.preventDefault();
    if (createAgent.isPending) return;
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    const trimmedSystemPrompt = systemPrompt.trim();

    if (!trimmedName) {
      setErrorMessage('Digite um nome para criar o agente.');
      nameInputRef.current?.focus();
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage('Descreva quando este agente deve ser usado.');
      return;
    }
    if (isAcpType && !acpProviderId) {
      setErrorMessage('Selecione um provedor ACP para o agente.');
      return;
    }
    if (!isAcpType && !trimmedSystemPrompt) {
      setErrorMessage('Adicione um prompt do sistema para orientar as respostas do agente.');
      return;
    }

    createAgent.mutate({
      name: trimmedName,
      emoji: emoji.trim() || undefined,
      description: trimmedDescription,
      type: agentType,
      ...(scopeProjectId ? { scopeProjectId } : {}),
      ...(isAcpType
        ? {
            acpProviderId,
          }
        : {
            systemPrompt: trimmedSystemPrompt,
            temperature: 0.7,
            topP: 0.95,
            frequencyPenalty: 0,
          }),
    });
  };

  const busy = createAgent.isPending;
  const describedBy = errorMessage ? 'new-agent-dialog-description new-agent-dialog-error' : 'new-agent-dialog-description';

  return (
    <div style={dialogBackdropStyle}>
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={() => !busy && onClose()} disabled={busy} style={backdropButtonStyle} />
      <form
        ref={dialogRef}
        onSubmit={handleSubmit}
        style={dialogStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-agent-dialog-title"
        aria-describedby={describedBy}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            onClose();
            return;
          }
          trapDialogFocus(event, dialogRef.current);
        }}
      >
        <div style={dialogHeaderStyle}>
          <Icon name="Agents" size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="new-agent-dialog-title" style={dialogTitleStyle}>
              Novo agente
            </div>
            <div id="new-agent-dialog-description" style={dialogDescriptionStyle}>
              Configure nome, descrição e prompt para criar um agente reutilizável no workspace.
            </div>
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label="Fechar diálogo" onClick={onClose} disabled={busy} type="button" style={dialogButtonStyle}>
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={dialogBodyStyle}>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Tipo</span>
            <select
              value={agentType}
              onChange={(e) => setAgentType(e.target.value as 'internal' | 'acp')}
              disabled={busy}
              style={controlStyle}
              aria-label="Tipo do agente"
            >
              <option value="internal">Interno (LLM)</option>
              <option value="acp">ACP (Agent Command Protocol)</option>
            </select>
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Nome</span>
            <input
              ref={nameInputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Redator técnico"
              disabled={busy}
              aria-invalid={errorMessage && !name.trim() ? true : undefined}
              style={controlStyle}
              maxLength={160}
            />
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Emoji</span>
            <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="Opcional" maxLength={16} disabled={busy} style={controlStyle} />
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Descrição</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: revisa PRs, escreve documentação e sugere testes."
              disabled={busy}
              aria-invalid={errorMessage && !description.trim() ? true : undefined}
              style={textAreaStyle}
              maxLength={1200}
            />
          </label>

          {isAcpType ? (
            <>
              <div style={fieldStyle}>
                <span style={fieldLabelStyle}>Provedor ACP</span>
                {acpProviders.length > 0 ? (
                  <select
                    value={acpProviderId}
                    onChange={(e) => setAcpProviderId(e.target.value)}
                    disabled={busy}
                    style={controlStyle}
                    aria-label="Provedor ACP"
                    aria-invalid={errorMessage && !acpProviderId ? true : undefined}
                  >
                    <option value="">Selecione um provedor…</option>
                    {acpProviders.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.command})
                      </option>
                    ))}
                  </select>
                ) : acpProvidersQuery.isLoading ? (
                  <span style={{ fontSize: 12, color: 'var(--lk-fg-3)', padding: '6px 0' }}>Carregando provedores ACP…</span>
                ) : (
                  <>
                    <span style={{ fontSize: 12, color: 'var(--lk-fg-3)', padding: '6px 0' }}>Nenhum provedor ACP configurado.</span>
                    <Button
                      variant="primary"
                      size="sm"
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(`${consoleSectionPath('acp')}&install=1`);
                      }}
                      style={{ alignSelf: 'flex-start', fontSize: 11 }}
                    >
                      Instalar agente ACP
                    </Button>
                  </>
                )}
              </div>
              {acpProviders.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(consoleSectionPath('acp'));
                  }}
                  style={{ alignSelf: 'flex-start', fontSize: 11 }}
                >
                  Gerenciar ACPs →
                </Button>
              ) : null}
            </>
          ) : (
            <label style={fieldStyle}>
              <span style={fieldLabelStyle}>Prompt do sistema</span>
              <textarea
                rows={6}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                disabled={busy}
                aria-invalid={errorMessage && !systemPrompt.trim() ? true : undefined}
                style={systemPromptStyle}
              />
            </label>
          )}

          {errorMessage && (
            <div
              id="new-agent-dialog-error"
              role="alert"
              style={{
                color: 'var(--lk-err)',
                background: 'var(--lk-err-soft)',
                border: '1px solid color-mix(in oklab, var(--lk-err) 35%, transparent)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12,
                lineHeight: 1.45,
                overflowWrap: 'anywhere',
              }}
            >
              {errorMessage}
            </div>
          )}
        </div>

        <div style={dialogFooterStyle}>
          <Button size="sm" onClick={onClose} disabled={busy} type="button" style={dialogButtonStyle}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} type="submit" disabled={busy} style={dialogButtonStyle}>
            {busy ? 'Criando agente...' : 'Criar agente'}
          </Button>
        </div>
      </form>
    </div>
  );
}
