import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsMemoryScope, MemoryPolicyConfig } from '@/server/shared/dotagents/dotagents-memory.schema';

type MemoryScope = 'user' | 'project' | 'subproject';

const PRECEDENCE_PRESETS: Array<{ key: string; scopes: DotAgentsMemoryScope[] }> = [
  { key: 'subproject>project>user', scopes: ['subproject', 'project', 'user'] },
  { key: 'project>subproject>user', scopes: ['project', 'subproject', 'user'] },
  { key: 'user>project>subproject', scopes: ['user', 'project', 'subproject'] },
  { key: 'project>user>subproject', scopes: ['project', 'user', 'subproject'] },
];

function serializePrecedence(scopes: DotAgentsMemoryScope[]): string {
  return scopes.join('>');
}

function parsePrecedence(key: string): DotAgentsMemoryScope[] {
  const preset = PRECEDENCE_PRESETS.find((item) => item.key === key);
  if (preset) return [...preset.scopes];
  const parsed = key.split('>').filter((entry): entry is DotAgentsMemoryScope => entry === 'subproject' || entry === 'project' || entry === 'user');
  return parsed.length > 0 ? parsed : ['subproject', 'project', 'user'];
}

function formatPrecedenceLabel(scopes: DotAgentsMemoryScope[]): string {
  const names: Record<DotAgentsMemoryScope, string> = {
    subproject: uiText('memories.dotagents.policy.scope.subproject'),
    project: uiText('memories.dotagents.policy.scope.project'),
    user: uiText('memories.dotagents.policy.scope.user'),
  };
  return scopes.map((scope) => names[scope]).join(' → ');
}

/**
 * Edits the injection precedence rules stored in `.agents/memories/config.yaml`.
 * Extraction, consolidation, pruning and chronicles are governed exclusively
 * by DotAgents hooks and intentionally omitted from this surface.
 */
export function MemoryPolicyPanel({ projectId, editable = true }: { projectId?: string | null; editable?: boolean }) {
  const [scope, setScope] = useState<MemoryScope>(projectId ? 'project' : 'user');
  const [subprojectPath, setSubprojectPath] = useState('');
  const [draft, setDraft] = useState<MemoryPolicyConfig | null>(null);
  const target = {
    ...(projectId ? { projectId } : {}),
    scope,
    ...(scope === 'subproject' && subprojectPath.trim() ? { subprojectPath: subprojectPath.trim() } : {}),
  };
  const policy = trpc.memoryRouter.readMemoryPolicy.useQuery(target, {
    enabled: Boolean(projectId) || scope === 'user',
  });
  const write = trpc.memoryRouter.writeMemoryPolicy.useMutation({
    onSuccess: (data) => {
      setDraft(data.config);
      void policy.refetch();
    },
  });

  useEffect(() => {
    if (policy.data) setDraft(policy.data.config);
  }, [policy.data]);

  const updatePrecedence = (patch: Partial<MemoryPolicyConfig['precedence']>) =>
    setDraft((current) => (current ? { ...current, precedence: { ...current.precedence, ...patch } } : current));

  const technicalKey = draft ? serializePrecedence(draft.precedence.technical) : PRECEDENCE_PRESETS[0].key;
  const communicationKey = draft ? serializePrecedence(draft.precedence.communication) : PRECEDENCE_PRESETS[2].key;

  const technicalOptions = PRECEDENCE_PRESETS.some((item) => item.key === technicalKey)
    ? PRECEDENCE_PRESETS
    : [...PRECEDENCE_PRESETS, { key: technicalKey, scopes: draft?.precedence.technical ?? PRECEDENCE_PRESETS[0].scopes }];

  const communicationOptions = PRECEDENCE_PRESETS.some((item) => item.key === communicationKey)
    ? PRECEDENCE_PRESETS
    : [...PRECEDENCE_PRESETS, { key: communicationKey, scopes: draft?.precedence.communication ?? PRECEDENCE_PRESETS[2].scopes }];

  return (
    <EditorialPanel
      eyebrow="DotAgents · memories/config.yaml"
      title={uiText('memories.dotagents.policy.title')}
      description={uiText('memories.dotagents.policy.description')}
      actions={
        <select
          className={editorialStyles.scopeSelect}
          aria-label={uiText('memories.dotagents.policy.scope')}
          value={scope}
          onChange={(event) => setScope(event.target.value as MemoryScope)}
        >
          <option value="user">{uiText('memories.dotagents.policy.scope.user')}</option>
          {projectId && <option value="project">{uiText('memories.dotagents.policy.scope.project')}</option>}
          {projectId && <option value="subproject">{uiText('memories.dotagents.policy.scope.subproject')}</option>}
        </select>
      }
    >
      {scope === 'subproject' ? (
        <FormField
          label={uiText('memories.dotagents.policy.subproject.path')}
          aria-label={uiText('memories.dotagents.policy.subproject.path')}
          placeholder={uiText('memories.dotagents.policy.subproject.path')}
          value={subprojectPath}
          onChange={(event) => setSubprojectPath(event.target.value)}
        />
      ) : null}

      {policy.isLoading ? <InlineStatus compact>{uiText('memories.dotagents.policy.loading')}</InlineStatus> : null}
      {policy.isError ? <InlineStatus tone="error">{uiText('memories.dotagents.policy.error')}</InlineStatus> : null}

      {draft ? (
        <>
          <div className={editorialStyles.grid2}>
            <FormSelect
              label={uiText('memories.dotagents.policy.precedence.technical')}
              aria-label={uiText('memories.dotagents.policy.precedence.technical')}
              value={technicalKey}
              disabled={!editable}
              onChange={(event) => updatePrecedence({ technical: parsePrecedence(event.target.value) })}
            >
              {technicalOptions.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {formatPrecedenceLabel(preset.scopes)}
                </option>
              ))}
            </FormSelect>

            <FormSelect
              label={uiText('memories.dotagents.policy.precedence.communication')}
              aria-label={uiText('memories.dotagents.policy.precedence.communication')}
              value={communicationKey}
              disabled={!editable}
              onChange={(event) => updatePrecedence({ communication: parsePrecedence(event.target.value) })}
            >
              {communicationOptions.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {formatPrecedenceLabel(preset.scopes)}
                </option>
              ))}
            </FormSelect>
          </div>

          {(policy.data?.sources ?? []).length > 0 ? (
            <div className={editorialStyles.scopePath}>
              {(policy.data?.sources ?? []).map((source) => `${source.exists ? '●' : '○'} ${source.scope}: ${source.path}`).join('   ')}
            </div>
          ) : null}

          {editable ? (
            <Inline gap={8} align="center">
              <Button size="sm" variant="primary" disabled={write.isPending} onClick={() => write.mutate({ ...target, config: draft })}>
                {write.isPending ? uiText('memories.dotagents.policy.saving') : uiText('memories.dotagents.policy.save')}
              </Button>
              {write.isSuccess ? <InlineStatus compact>{uiText('memories.dotagents.policy.saved')}</InlineStatus> : null}
              {write.isError ? <InlineStatus tone="error">{uiText('memories.dotagents.policy.error')}</InlineStatus> : null}
            </Inline>
          ) : null}
        </>
      ) : null}

      {!policy.isLoading && !policy.isError && !draft ? (
        <Text as="div" size={12} tone="muted">
          {uiText('memories.dotagents.policy.description')}
        </Text>
      ) : null}
    </EditorialPanel>
  );
}
