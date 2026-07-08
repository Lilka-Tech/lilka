import { type CSSProperties, type ReactNode, useId, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AttachmentItem, AttachmentPicker } from '@/client/lilka/components/molecules/AttachmentPicker';
import { EntityIdentityBadge } from '@/client/lilka/components/molecules/EntityIdentityBadge';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { type TaskLike, taskLabel, toShortId, upsertTaskCache } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useAgencyKanban } from '@/client/lilka/hooks/useAgencyKanban';
import { trpc } from '@/client/lilka/service';
import { estimateCost } from '@/client/lilka/utils/cost';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

type StartMode = 'auto' | 'manual' | 'dependency';
type WorktreeCompletionAction = 'none' | 'merge_local' | 'open_pr';

export interface AgencyTaskCreateFormProps {
  agencyId: string;
  disabled?: boolean;
  compact?: boolean;
  onCreated?: (task: TaskLike, options?: { stayOnForm?: boolean }) => void;
  onError?: (message: string) => void;
}

const shellStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-1)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const fieldGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
  gap: 10,
};

const labelTextStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-3)',
  fontWeight: 700,
  textTransform: 'uppercase',
  lineHeight: 1.35,
};

const helpTextStyle: CSSProperties = {
  fontSize: 11.5,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const modeButtonStyle: CSSProperties = {
  flex: 1,
  minWidth: 'min(100%, 96px)',
  minHeight: 44,
  padding: '7px 10px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 650,
  fontFamily: 'var(--lk-ff)',
  lineHeight: 1.25,
  textAlign: 'center',
  overflowWrap: 'anywhere',
};

export function AgencyTaskCreateForm({ agencyId, disabled = false, compact = false, onCreated, onError }: AgencyTaskCreateFormProps) {
  const formId = useId();
  const utils = trpc.useUtils();
  const { agencyName, agencyEmoji, currentVersionLabel, tasks, steps, running, done, errored, refetch } = useAgencyKanban(agencyId, {
    subscribeToVisibleTasks: false,
  });
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [startMode, setStartMode] = useState<StartMode>('manual');
  const [dependsOnTaskId, setDependsOnTaskId] = useState('');
  const [targetStepId, setTargetStepId] = useState('');
  const [startStepId, setStartStepId] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [useWorktree, setUseWorktree] = useState(false);
  const [worktreeBaseBranch, setWorktreeBaseBranch] = useState('');
  const [worktreeCompletionAction, setWorktreeCompletionAction] = useState<WorktreeCompletionAction>('none');
  const [prAgentId, setPrAgentId] = useState('');

  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agentOptions = useMemo(() => (agentsQuery.data ?? []) as Array<{ id: string; name: string }>, [agentsQuery.data]);
  const lastStepAgentId = useMemo(() => [...steps].sort((a, b) => a.order - b.order).at(-1)?.agentId ?? '', [steps]);
  const effectivePrAgentId = prAgentId || lastStepAgentId;

  const githubCapabilityQuery = trpc.messageRouter.queryHasGithubPrCapability.useQuery(
    { agentId: effectivePrAgentId },
    { enabled: worktreeCompletionAction === 'open_pr' && Boolean(effectivePrAgentId) },
  );
  const showGithubMcpWarning = worktreeCompletionAction === 'open_pr' && Boolean(effectivePrAgentId) && githubCapabilityQuery.data?.hasGithubMcp === false;

  const createTask = trpc.taskRouter.createTask.useMutation({
    onSuccess: (task, variables) => {
      if (task) {
        const nextTask = task as unknown as TaskLike;
        upsertTaskCache(utils, agencyId, nextTask);
        onCreated?.(nextTask, { stayOnForm: (variables as Record<string, unknown>).stayOnForm as boolean | undefined });
      }
      setInput('');
      setAttachments([]);
      setStartMode('manual');
      setDependsOnTaskId('');
      setTargetStepId('');
      setStartStepId('');
      setLocalError(null);
      setUseWorktree(false);
      setWorktreeBaseBranch('');
      setWorktreeCompletionAction('none');
      setPrAgentId('');
      void refetch();
    },
    onError: (err) => {
      const message = err.message ?? 'Erro ao criar tarefa';
      setLocalError(message);
      onError?.(message);
    },
  });

  const dependencyOptions = useMemo(() => tasks.slice(0, 20), [tasks]);
  const selectedDependency = dependencyOptions.find((task) => task.id === dependsOnTaskId) ?? null;
  const selectedTargetStep = steps.find((step) => step.id === targetStepId) ?? null;
  const selectedInitialStep = steps.find((step) => step.id === startStepId) ?? null;
  const canCreate = !disabled && !createTask.isPending && (startMode !== 'dependency' || Boolean(dependsOnTaskId));
  const hasDraft = Boolean(input.trim() || attachments.length > 0 || dependsOnTaskId || targetStepId || startStepId || startMode !== 'manual' || useWorktree);
  const controlsDisabled = disabled || createTask.isPending;
  const inputHelpId = `${formId}-input-help`;
  const errorId = `${formId}-error`;
  const dependencyHelpId = `${formId}-dependency-help`;
  const targetStepHelpId = `${formId}-target-step-help`;
  const initialStepHelpId = `${formId}-initial-step-help`;
  const worktreeHelpId = `${formId}-worktree-help`;
  const worktreeBaseBranchHelpId = `${formId}-worktree-base-branch-help`;
  const worktreeCompletionHelpId = `${formId}-worktree-completion-help`;
  const prAgentHelpId = `${formId}-pr-agent-help`;

  const submit = (autoStart: boolean, stayOnForm = false) => {
    if (!canCreate) return;
    setLocalError(null);
    createTask.mutate({
      type: TaskType.AGENCY,
      agencyId,
      input: input.trim() || undefined,
      attachments: attachments.map((a) => ({ path: a.path || (a.file as { path?: string } | undefined)?.path || a.name, mimeType: a.mimeType })),
      autoStart,
      dependsOnTaskId: startMode === 'dependency' ? dependsOnTaskId : undefined,
      targetStepId: startMode === 'dependency' && targetStepId ? targetStepId : undefined,
      startStepId: startStepId || undefined,
      useWorktree,
      worktreeBaseBranch: useWorktree ? worktreeBaseBranch.trim() || undefined : undefined,
      worktreeCompletionAction: useWorktree ? worktreeCompletionAction : undefined,
      prAgentId: useWorktree && worktreeCompletionAction === 'open_pr' ? effectivePrAgentId || undefined : undefined,
      stayOnForm,
    } as Parameters<typeof createTask.mutate>[0] & { stayOnForm?: boolean });
  };

  const reset = () => {
    setInput('');
    setAttachments([]);
    setStartMode('manual');
    setDependsOnTaskId('');
    setTargetStepId('');
    setStartStepId('');
    setLocalError(null);
    setUseWorktree(false);
    setWorktreeBaseBranch('');
    setWorktreeCompletionAction('none');
    setPrAgentId('');
  };

  return (
    <div style={{ ...shellStyle, minWidth: 0, padding: compact ? 10 : 14, opacity: disabled ? 0.65 : 1 }} aria-busy={createTask.isPending}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <EntityIdentityBadge kind="agency" name={agencyName || 'Agência'} emoji={agencyEmoji} size="sm" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 12.5, fontWeight: 750, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {agencyName || 'Agência'}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Fluxo · {currentVersionLabel}
          </div>
        </div>
        {!compact && (
          <>
            <Metric label="Exec." value={running} />
            <Metric label="Feitas" value={done} />
            <Metric label="Erro" value={errored} />
          </>
        )}
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={labelTextStyle}>Entrada principal</span>
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Contexto, comando ou dados para a tarefa"
          disabled={controlsDisabled}
          aria-describedby={localError ? `${inputHelpId} ${errorId}` : inputHelpId}
          style={{ ...inputStyle, height: 'auto', minHeight: compact ? 88 : 112, padding: '9px 10px', lineHeight: 1.45, resize: 'vertical' }}
        />
        <span id={inputHelpId} style={helpTextStyle}>
          Pode ficar vazio; nesse caso a tarefa começa com o contexto da agência e da coluna selecionada.
        </span>
        {attachments.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {attachments.map((a) => (
              <FileAttachmentChip
                key={a.id}
                name={a.name}
                extension={a.extension}
                onRemove={() => setAttachments((atts) => atts.filter((x) => x.id !== a.id))}
              />
            ))}
          </div>
        )}
        <div style={{ marginTop: 4 }}>
          <AttachmentPicker disabled={controlsDisabled} onAttachmentsSelected={(next) => setAttachments((prev) => [...prev, ...next])} />
        </div>
      </label>

      <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <legend style={{ ...labelTextStyle, marginBottom: 6 }}>Dependência (opcional)</legend>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <ModeButton label="Sem dependência" active={startMode === 'manual'} disabled={controlsDisabled} onClick={() => setStartMode('manual')} />
          <ModeButton label="Aguardar tarefa" active={startMode === 'dependency'} disabled={controlsDisabled} onClick={() => setStartMode('dependency')} />
        </div>
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <legend style={{ ...labelTextStyle, marginBottom: 6 }}>Execução isolada (opcional)</legend>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: controlsDisabled ? 'not-allowed' : 'pointer' }}>
          <input
            type="checkbox"
            checked={useWorktree}
            disabled={controlsDisabled}
            onChange={(event) => setUseWorktree(event.target.checked)}
            aria-describedby={worktreeHelpId}
            style={{ marginTop: 2 }}
          />
          <span>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--lk-fg)' }}>Executar em worktree isolada</div>
            <span id={worktreeHelpId} style={helpTextStyle}>
              Cria uma branch e um git worktree dedicados para esta execução, sem afetar o checkout atual do repositório.
            </span>
          </span>
        </label>

        {useWorktree && (
          <div style={fieldGridStyle}>
            <Field
              label="Branch base"
              htmlFor={`${formId}-worktree-base-branch`}
              help="Branch de onde o worktree será criado. Deixe em branco para usar HEAD."
              helpId={worktreeBaseBranchHelpId}
            >
              <input
                id={`${formId}-worktree-base-branch`}
                type="text"
                value={worktreeBaseBranch}
                onChange={(event) => setWorktreeBaseBranch(event.target.value)}
                placeholder="main"
                disabled={controlsDisabled}
                aria-describedby={worktreeBaseBranchHelpId}
                style={inputStyle}
              />
            </Field>
            <Field
              label="Ao concluir"
              htmlFor={`${formId}-worktree-completion`}
              help="O que fazer com as mudanças da branch isolada quando a tarefa terminar."
              helpId={worktreeCompletionHelpId}
            >
              <select
                id={`${formId}-worktree-completion`}
                value={worktreeCompletionAction}
                onChange={(event) => setWorktreeCompletionAction(event.target.value as WorktreeCompletionAction)}
                disabled={controlsDisabled}
                aria-describedby={worktreeCompletionHelpId}
                style={inputStyle}
              >
                <option value="none">Nada (mantém a branch)</option>
                <option value="merge_local">Mesclar localmente</option>
                <option value="open_pr">Abrir Pull Request</option>
              </select>
            </Field>
            {worktreeCompletionAction === 'open_pr' && (
              <Field
                label="Agente responsável pelo PR"
                htmlFor={`${formId}-pr-agent`}
                help="Agente que fará commit, push e abertura do Pull Request via MCP do GitHub."
                helpId={prAgentHelpId}
              >
                <select
                  id={`${formId}-pr-agent`}
                  value={effectivePrAgentId}
                  onChange={(event) => setPrAgentId(event.target.value)}
                  disabled={controlsDisabled || agentOptions.length === 0}
                  aria-describedby={prAgentHelpId}
                  style={inputStyle}
                >
                  <option value="">{agentOptions.length === 0 ? 'Nenhum agente disponível' : 'Selecione um agente'}</option>
                  {agentOptions.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
        )}

        {showGithubMcpWarning && (
          <InlineStatus tone="warning" compact>
            Este agente não tem um MCP do GitHub configurado. Adicione um em Console &gt; MCP e anexe-o ao agente para habilitar a abertura automática de PR.
          </InlineStatus>
        )}
      </fieldset>

      <div style={fieldGridStyle}>
        {startMode === 'dependency' && (
          <>
            <Field label="Esperar tarefa" htmlFor={`${formId}-dependency`} help="A nova tarefa só começa depois desta referência." helpId={dependencyHelpId}>
              <select
                id={`${formId}-dependency`}
                value={dependsOnTaskId}
                onChange={(event) => setDependsOnTaskId(event.target.value)}
                disabled={controlsDisabled || dependencyOptions.length === 0}
                aria-describedby={dependencyHelpId}
                style={inputStyle}
              >
                <option value="">{dependencyOptions.length === 0 ? 'Nenhuma tarefa disponível' : 'Selecione uma tarefa'}</option>
                {dependencyOptions.map((task) => (
                  <option key={task.id} value={task.id}>
                    {toShortId(task.id)} · {taskLabel(task, agencyName || 'Tarefa')}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Condição"
              htmlFor={`${formId}-target-step`}
              help="Sem coluna marcada, a dependência espera a tarefa terminar."
              helpId={targetStepHelpId}
            >
              <select
                id={`${formId}-target-step`}
                value={targetStepId}
                onChange={(event) => setTargetStepId(event.target.value)}
                disabled={controlsDisabled || !dependsOnTaskId}
                aria-describedby={targetStepHelpId}
                style={inputStyle}
              >
                <option value="">Tarefa concluída</option>
                {steps.map((step) => (
                  <option key={step.id} value={step.id}>
                    Etapa #{step.order} · {step.name}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field
          label="Coluna inicial"
          htmlFor={`${formId}-initial-step`}
          help="Escolha uma coluna para iniciar fora da primeira etapa."
          helpId={initialStepHelpId}
        >
          <select
            id={`${formId}-initial-step`}
            value={startStepId}
            onChange={(event) => setStartStepId(event.target.value)}
            disabled={controlsDisabled}
            aria-describedby={initialStepHelpId}
            style={inputStyle}
          >
            <option value="">Primeira coluna do fluxo</option>
            {steps.map((step) => (
              <option key={step.id} value={step.id}>
                Etapa #{step.order} · {step.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div
        style={{
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          background: 'var(--lk-bg)',
          boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--lk-accent) 18%, transparent)',
          padding: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name={startMode === 'dependency' ? 'Git' : 'Clock'} size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 750, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {input.trim() || 'Tarefa sem entrada explícita'}
            </div>
            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
              <span>{startModeLabel(startMode)}</span>
              {selectedDependency && <span>depende de {toShortId(selectedDependency.id)}</span>}
              {selectedTargetStep && <span>até {selectedTargetStep.name}</span>}
              {selectedInitialStep && <span>coluna {selectedInitialStep.name}</span>}
            </div>
          </div>
          <span style={{ flexShrink: 0 }}>
            <StatusChip status="queued" />
          </span>
        </div>
      </div>

      {(localError || (startMode === 'dependency' && dependencyOptions.length === 0)) && (
        <div
          id={errorId}
          role="alert"
          style={{ color: localError ? 'var(--lk-err)' : 'var(--lk-fg-2)', fontSize: 12, lineHeight: 1.45, overflowWrap: 'anywhere' }}
        >
          {localError ?? 'Não há tarefas anteriores para aguardar. Crie uma tarefa sem dependência primeiro.'}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 11.5,
            color: 'var(--lk-fg-3)',
            background: 'var(--lk-bg)',
            padding: '4px 8px',
            borderRadius: 6,
            border: '1px solid var(--lk-border)',
          }}
        >
          <Icon name="Dollar" size="sm" style={{ marginRight: 4, opacity: 0.7 }} />
          Est. Max Cost: <strong style={{ color: 'var(--lk-fg)', marginLeft: 4, fontWeight: 700 }}>{estimateCost(input.length, 'gpt-4o')}</strong>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <Button size="sm" disabled={disabled || !hasDraft || createTask.isPending} onClick={reset}>
            Limpar
          </Button>
          <Button variant="ghost" size="sm" disabled={!canCreate} onClick={() => submit(false)} aria-describedby={localError ? errorId : undefined}>
            <Icon name="Plus" size="sm" /> {createTask.isPending ? 'Criando...' : 'Criar task'}
          </Button>
          <Button variant="primary" size="sm" disabled={!canCreate} onClick={() => submit(true)} aria-describedby={localError ? errorId : undefined}>
            <Icon name="Play" size="sm" /> {createTask.isPending ? 'Executando...' : 'Executar task'}
          </Button>
          <Button variant="primary" size="sm" disabled={!canCreate} onClick={() => submit(true, true)} aria-describedby={localError ? errorId : undefined}>
            <Icon name="Refresh" size="sm" /> {createTask.isPending ? 'Executando...' : 'Executar + nova task'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, htmlFor, help, helpId, children }: { label: string; htmlFor: string; help: string; helpId: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <label htmlFor={htmlFor} style={labelTextStyle}>
        {label}
      </label>
      {children}
      <span id={helpId} style={helpTextStyle}>
        {help}
      </span>
    </div>
  );
}

function ModeButton({ label, active, disabled, onClick }: { label: string; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      style={{
        ...modeButtonStyle,
        borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg)',
        color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.72 : 1,
      }}
    >
      {label}
    </button>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: 34 }}>
      <span style={{ fontSize: 10, color: 'var(--lk-fg-4)' }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--lk-fg)' }}>{value}</span>
    </div>
  );
}

function startModeLabel(mode: StartMode): string {
  if (mode === 'dependency') return 'Aguardando dependência';
  return 'Sem dependência';
}
