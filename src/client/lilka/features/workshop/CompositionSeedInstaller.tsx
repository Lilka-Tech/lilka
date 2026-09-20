import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

const copy = (key: string) => uiText(`processing.${key}`);

export function CompositionSeedInstaller({
  projectId,
  resourceType,
  onCreated,
}: {
  projectId: string;
  resourceType: 'agents' | 'agencies';
  onCreated: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={copy('installSeeds')} onClick={() => setOpen(true)}>
        <Icon name="Sparkles" size="sm" /> Seeds
      </Button>
      {open ? (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'var(--lk-bg-overlay, #0008)', display: 'grid', placeItems: 'center', padding: 20 }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={copy('installSeeds')}
            style={{
              width: 'min(560px, 100%)',
              maxHeight: '80vh',
              overflowY: 'auto',
              padding: 24,
              borderRadius: 10,
              background: 'var(--lk-panel)',
              display: 'grid',
              gap: 16,
            }}
          >
            <strong>{resourceType === 'agents' ? copy('fourSeeds') : copy('agencySeed')}</strong>
            <SeedForm projectId={projectId} resourceType={resourceType} onCreated={onCreated} />
            <Button size="sm" onClick={() => setOpen(false)}>
              {copy('close')}
            </Button>
          </section>
        </div>
      ) : null}
    </>
  );
}

function SeedForm({ projectId, resourceType, onCreated }: { projectId: string; resourceType: 'agents' | 'agencies'; onCreated: (id: string) => void }) {
  const utils = trpc.useUtils();
  const engines = trpc.agentRouter.cognitiveEngines.useQuery(undefined, { enabled: resourceType === 'agents' });
  const [decisionKey, setDecisionKey] = useState('');
  const [generationKey, setGenerationKey] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  const agentSeed = trpc.agentRouter.installCompositionSeeds.useMutation({
    onSuccess: (result) => {
      void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      setMissing(result.missingConfiguration);
      onCreated(result.agents.system1Only.id);
    },
  });
  const agencySeed = trpc.conversationProcessingRouter.installSeed.useMutation({
    onSuccess: (result) => {
      void utils.agencyRouter.queryAgenciesByProject.invalidate({ projectId });
      void utils.agentRouter.queryAgentsByProject.invalidate({ projectId });
      setMissing(result.missingConfiguration);
      onCreated(result.agency.id);
    },
  });
  const enginePicker = (label: string, value: string, setValue: (value: string) => void, decision: boolean) => (
    <label style={{ display: 'grid', gap: 6 }}>
      {label}
      <select aria-label={label} style={inputStyle} value={value} onChange={(event) => setValue(event.target.value)}>
        <option value="">{copy('configureLater')}</option>
        {(engines.data ?? [])
          .filter((engine) => (decision ? engine.ref.kind === 'decision' : engine.capabilities.includes('generation')))
          .map((engine) => (
            <option key={`${engine.ref.kind}:${engine.ref.id}`} value={`${engine.ref.kind}:${engine.ref.id}`} disabled={Boolean(engine.unavailableReason)}>
              {engine.name}
              {engine.unavailableReason ? ` (${engine.unavailableReason})` : ''}
            </option>
          ))}
      </select>
    </label>
  );
  const selected = (key: string) => engines.data?.find((engine) => `${engine.ref.kind}:${engine.ref.id}` === key)?.ref;
  const busy = agentSeed.isPending || agencySeed.isPending;
  return (
    <>
      <p style={{ fontSize: 12, lineHeight: 1.5, margin: 0 }}>{resourceType === 'agents' ? copy('agentSeedHelp') : copy('agencySeedHelp')}</p>
      {resourceType === 'agents' ? (
        <>
          {enginePicker(copy('decisionEngine'), decisionKey, setDecisionKey, true)}
          {enginePicker(copy('generativeEngine'), generationKey, setGenerationKey, false)}
        </>
      ) : null}
      <Button
        variant="primary"
        disabled={busy}
        onClick={() =>
          resourceType === 'agents'
            ? agentSeed.mutate({ projectId, decisionEngine: selected(decisionKey), generativeEngine: selected(generationKey) })
            : agencySeed.mutate({ projectId })
        }
      >
        {busy ? copy('installing') : copy('install')}
      </Button>
      {agentSeed.isError || agencySeed.isError ? <InlineStatus tone="error">{agentSeed.error?.message ?? agencySeed.error?.message}</InlineStatus> : null}
      {agentSeed.isSuccess || agencySeed.isSuccess ? <InlineStatus>{copy('installed')}</InlineStatus> : null}
      {missing.length ? (
        <InlineStatus tone="warning">
          <ul>
            {missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </InlineStatus>
      ) : null}
    </>
  );
}
