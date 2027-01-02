import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Row } from '@/client/lilka/components/molecules/Row';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { useDebouncedAgentUpdate } from '@/client/lilka/hooks';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isSystemOneAgent } from '@/client/lilka/utils/agent-cognitive-kind';
import { isAcpAgent } from '@/client/lilka/utils/agentPresentation';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { isNativeAgentIdentity } from '@/server/shared/types/native-agent-identity';
import { AgentIoProfileSection } from './AgentIoProfileSection';
import styles from './ConfigTab.module.css';
import { ExplorationControlsSection } from './ExplorationControlsSection';
import { KnowledgeLabBindings } from './KnowledgeLabBindings';
import { SaveStatusLabel } from './SaveStatusLabel';

export interface ConfigTabProps {
  agent: AgentResponse;
  actions?: {
    saveLabel: string;
    isSaving: boolean;
    saveError?: string | null;
    isDeleting: boolean;
    onSave: () => void;
    onDelete: () => void;
  };
}

const tabSectionsCss = `
.lk-agent-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;

const contextStrategyOptions = [
  {
    value: AgentContextStrategy.SLIDING_WINDOW,
    label: 'Sliding window',
    description: uiText('console.removes.the.oldest.messages.when.the.context.window.fills.9c1402'),
  },
  {
    value: AgentContextStrategy.COMPACTION,
    label: uiText('console.compaction.526028'),
    description: uiText('console.summarizes.older.history.and.keeps.recent.messages.949608'),
  },
];

function AgentModelParametersSection({
  agent,
  temperature,
  topP,
  frequencyPenalty,
  onTemperatureChange,
  onTopPChange,
  onFrequencyPenaltyChange,
  onExplorationChange,
}: {
  agent: AgentResponse;
  temperature: number;
  topP: number;
  frequencyPenalty: number;
  onTemperatureChange: (value: number) => void;
  onTopPChange: (value: number) => void;
  onFrequencyPenaltyChange: (value: number) => void;
  onExplorationChange: (next: unknown) => void;
}) {
  if (isAcpAgent(agent)) return null;
  if (agent.model?.interactionKind === 'choice') {
    return <ExplorationControlsSection agentId={agent.id} config={agent.explorationConfig} onChange={onExplorationChange} />;
  }
  return (
    <CollapsibleCard defaultExpanded={false} title={uiText('console.parameters.405e9a')} subtitle={uiText('console.generation.controls.d7dd53')}>
      <Text as="div" size={11} tone="muted" leading={1.4} className={styles.paramsHint}>
        {uiText('console.applies.only.when.the.active.backend.is.an.llm.f97fbf')}
      </Text>
      <Slider
        label={uiText('components.temperature.df1278')}
        value={temperature}
        max={1}
        step={0.05}
        help={uiText('components.higher.more.creative.fc68cd')}
        onChange={onTemperatureChange}
      />
      <Slider label="Top P" value={topP} max={1} step={0.01} help="Nucleus sampling." onChange={onTopPChange} />
      <Slider label={uiText('console.repetition.penalty.fc2ba2')} value={frequencyPenalty} min={-2} max={2} step={0.05} onChange={onFrequencyPenaltyChange} />
    </CollapsibleCard>
  );
}

/**
 * ConfigTab — identity, execution backends, and parameters for an agent.
 * Fields are controlled and persist through `agentRouter.updateAgent` via
 * `useDebouncedAgentUpdate`.
 */
export function ConfigTab({ agent, actions }: ConfigTabProps) {
  const { updateField, status, error, lastSavedAt } = useDebouncedAgentUpdate(agent.id);
  const systemOne = isSystemOneAgent(agent);
  const knowledgeLabsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery(
    { projectId: agent.scopeProjectId as never },
    { enabled: Boolean(agent.scopeProjectId) && !systemOne },
  );
  const compressionEnabled = true;

  const nativeIdentity = isNativeAgentIdentity(agent);
  const [name, setName] = useState(agent.name ?? '');
  const [description, setDescription] = useState(agent.description ?? '');
  const [temperature, setTemperature] = useState(agent.temperature ?? 0.7);
  const [topP, setTopP] = useState(agent.topP ?? 0.95);
  const [frequencyPenalty, setFrequencyPenalty] = useState(agent.frequencyPenalty ?? 0);
  const [contextStrategy, setContextStrategy] = useState(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
  const [knowledgeLabIds, setKnowledgeLabIds] = useState<string[]>(agent.knowledgeLabIds ?? []);
  const persistedKnowledgeLabIds = [...(agent.knowledgeLabIds ?? [])].sort().join('\0');
  const [injectSkillMarkdown, setInjectSkillMarkdown] = useState<boolean>(agent.injectSkillMarkdown ?? true);
  const [injectKnowledgeContext, setInjectKnowledgeContext] = useState<boolean>(agent.injectKnowledgeContext ?? true);
  const [generativeUiEnabled, setGenerativeUiEnabled] = useState<boolean>(agent.generativeUiEnabled ?? true);
  // Resync local state when switching agents (not on every tRPC refetch).
  // Using agent.id as the sole dependency avoids unnecessary resets caused by
  // new array/object references from tRPC cache invalidations.
  // biome-ignore lint/correctness/useExhaustiveDependencies: agent identity intentionally owns the form reset boundary.
  useEffect(() => {
    setName(agent.name ?? '');
    setDescription(agent.description ?? '');
    setTemperature(agent.temperature ?? 0.7);
    setTopP(agent.topP ?? 0.95);
    setFrequencyPenalty(agent.frequencyPenalty ?? 0);
    setContextStrategy(agent.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW);
    setInjectSkillMarkdown(agent.injectSkillMarkdown ?? true);
    setInjectKnowledgeContext(agent.injectKnowledgeContext ?? true);
    setGenerativeUiEnabled(agent.generativeUiEnabled ?? true);
  }, [agent.id]);

  // The selection is optimistic while saving, then converges to the binding
  // relation returned by the server after invalidation/reload.
  // biome-ignore lint/correctness/useExhaustiveDependencies: stable serialized IDs avoid resets caused by query object identity.
  useEffect(() => {
    setKnowledgeLabIds(agent.knowledgeLabIds ?? []);
  }, [agent.id, agent.scopeProjectId, persistedKnowledgeLabIds]);

  return (
    <div className={`lk-agent-tab-sections ${styles.root}`}>
      <style>{tabSectionsCss}</style>
      <CollapsibleCard
        defaultExpanded
        title={uiText('components.identity.75d067')}
        subtitle={uiText('console.name.and.description.shown.in.workshop.and.harness.b38d48')}
        right={<SaveStatusLabel status={status} error={error} lastSavedAt={lastSavedAt} />}
      >
        {nativeIdentity ? <InlineStatus>{uiText('console.native.identity.name.type.and.scope.are.protected.execution.97adfe')}</InlineStatus> : null}
        <Row label={uiText('account.name.13030d')}>
          <input
            aria-label={uiText('console.agent.name.b2695a')}
            readOnly={nativeIdentity}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (e.target.value.trim().length > 0) updateField('name', e.target.value);
            }}
            style={inputStyle}
          />
        </Row>
        <Row label={`${uiText('components.description.469768')} (optional)`}>
          <textarea
            rows={2}
            style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5, minHeight: 78, height: 'auto', padding: '10px 12px' }}
            value={description}
            placeholder={uiText('console.e.g.reviews.prs.writes.documentation.and.suggests.tests.6da4ed')}
            onChange={(e) => {
              setDescription(e.target.value);
              updateField('description', e.target.value);
            }}
          />
        </Row>
      </CollapsibleCard>

      {systemOne ? (
        <>
          <InlineStatus>{uiText('agents.system1.configNotice')}</InlineStatus>
          <ExplorationControlsSection
            agentId={agent.id}
            config={agent.explorationConfig}
            onChange={(next) => updateField('explorationConfig', next as never)}
          />
          {actions && (
            <CollapsibleCard
              defaultExpanded
              title={uiText('console.actions.66c341')}
              subtitle={uiText('console.administrative.operations.for.this.agent.131f69')}
            >
              <Inline wrap gap={8} align="stretch">
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Icon name="Check" size="sm" />}
                  disabled={actions.isSaving}
                  title={actions.saveError ?? uiText('console.saves.this.tab.s.pending.changes.17bc1c')}
                  onClick={actions.onSave}
                >
                  {actions.saveLabel}
                </Button>
                <Button
                  size="sm"
                  leftIcon={<Icon name="Trash" size="sm" />}
                  disabled={actions.isDeleting}
                  title={uiText('agents.delete.agent.f0f37d')}
                  onClick={actions.onDelete}
                >
                  {actions.isDeleting ? uiText('console.deleting.agent.a735d2') : uiText('agents.delete.agent.f0f37d')}
                </Button>
              </Inline>
            </CollapsibleCard>
          )}
        </>
      ) : (
        <>
          <CollapsibleCard
            defaultExpanded
            title={uiText('components.context.007861')}
            subtitle={uiText('console.strategy.used.when.the.conversation.approaches.its.context.limit.cab371')}
          >
            {!compressionEnabled ? (
              <InlineStatus tone="warning">{uiText('console.compaction.unavailable.disabled.in.harness.this.agent.uses.a.fef75f')}</InlineStatus>
            ) : null}
            <Grid gap={8}>
              {contextStrategyOptions.map((option) => {
                const selected = contextStrategy === option.value;
                const disabled = option.value === AgentContextStrategy.COMPACTION && !compressionEnabled;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => {
                      setContextStrategy(option.value);
                      updateField('contextStrategy', option.value);
                    }}
                    className={styles.strategyOption}
                    style={{
                      border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                      background: selected ? 'color-mix(in srgb, var(--lk-accent) 12%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                      cursor: disabled ? 'not-allowed' : 'pointer',
                      opacity: disabled ? 0.55 : 1,
                    }}
                  >
                    <Text as="span" size={13} weight={700}>
                      {option.label}
                    </Text>
                    <Text as="span" tone="secondary" leading={1.4} className={styles.optionDescription}>
                      {option.description}
                    </Text>
                  </button>
                );
              })}
            </Grid>
          </CollapsibleCard>

          <CollapsibleCard
            defaultExpanded
            title={uiText('console.context.injection.a1b2c3')}
            subtitle={uiText('console.control.what.this.agent.injects.into.its.context.d4e5f6')}
          >
            <Grid gap={12}>
              <Toggle
                on={injectSkillMarkdown}
                label={uiText('console.inject.skill.markdown.111aaa')}
                helpText={uiText('console.inject.skill.markdown.help.222bbb')}
                onChange={(next) => {
                  setInjectSkillMarkdown(next);
                  updateField('injectSkillMarkdown', next as never);
                }}
              />
              <Toggle
                on={injectKnowledgeContext}
                label={uiText('console.inject.knowledge.context.999ccc')}
                helpText={uiText('console.inject.knowledge.context.help.000ddd')}
                onChange={(next) => {
                  setInjectKnowledgeContext(next);
                  updateField('injectKnowledgeContext', next as never);
                }}
              />
              <Toggle
                on={generativeUiEnabled}
                label={uiText('console.generativeUi.enabled')}
                helpText={uiText('console.generativeUi.enabledHelp')}
                onChange={(next) => {
                  setGenerativeUiEnabled(next);
                  updateField('generativeUiEnabled', next);
                }}
              />
            </Grid>
          </CollapsibleCard>

          <AgentIoProfileSection agent={agent} readOnly={nativeIdentity} onChange={(ioProfile) => updateField('ioProfile', ioProfile as never)} />

          <CollapsibleCard defaultExpanded title="Knowledge Labs" subtitle={uiText('console.knowledge.labs.tool.access.help.a1c040')}>
            <KnowledgeLabBindings
              projectId={agent.scopeProjectId}
              labs={knowledgeLabsQuery.data ?? []}
              selectedIds={knowledgeLabIds}
              loading={knowledgeLabsQuery.isLoading}
              failed={knowledgeLabsQuery.isError}
              retry={() => void knowledgeLabsQuery.refetch()}
              onChange={(next) => {
                setKnowledgeLabIds(next);
                updateField('knowledgeLabIds', next as never);
              }}
            />
          </CollapsibleCard>

          {actions && (
            <CollapsibleCard
              defaultExpanded
              title={uiText('console.actions.66c341')}
              subtitle={uiText('console.administrative.operations.for.this.agent.131f69')}
            >
              <Inline wrap gap={8} align="stretch">
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Icon name="Check" size="sm" />}
                  disabled={actions.isSaving}
                  title={actions.saveError ?? uiText('console.saves.this.tab.s.pending.changes.17bc1c')}
                  onClick={actions.onSave}
                >
                  {actions.saveLabel}
                </Button>
                <Button
                  size="sm"
                  leftIcon={<Icon name="Trash" size="sm" />}
                  disabled={actions.isDeleting}
                  title={uiText('agents.delete.agent.f0f37d')}
                  onClick={actions.onDelete}
                >
                  {actions.isDeleting ? uiText('console.deleting.agent.a735d2') : uiText('agents.delete.agent.f0f37d')}
                </Button>
              </Inline>
            </CollapsibleCard>
          )}

          <AgentModelParametersSection
            agent={agent}
            temperature={temperature}
            topP={topP}
            frequencyPenalty={frequencyPenalty}
            onTemperatureChange={(v) => {
              setTemperature(v);
              updateField('temperature', v);
            }}
            onTopPChange={(v) => {
              setTopP(v);
              updateField('topP', v);
            }}
            onFrequencyPenaltyChange={(v) => {
              setFrequencyPenalty(v);
              updateField('frequencyPenalty', v);
            }}
            onExplorationChange={(next) => updateField('explorationConfig', next as never)}
          />
        </>
      )}
    </div>
  );
}
