import { Button } from '@/client/lilka/components/atoms/Button';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import { isRouterModelEligible, type RouterConfig, type RouterEntry } from './router-model-options';

type Model = {
  id: string;
  name: string;
  interactionKind?: string;
  executionSequence?: unknown[] | null;
  routerConfig?: unknown;
  provider?: { id: string; name: string } | null;
};
type Provider = { id: string; credentials?: { id: string; name: string; configured: boolean }[] };
export function isRouterDraftValid(config: RouterConfig, models: Model[], providers: Provider[]): boolean {
  const validEntry = (entry: RouterEntry | undefined, role: 'candidate' | 'decision' | 'synthesis') => {
    const model = models.find((item) => item.id === entry?.id);
    return (
      !!model &&
      isRouterModelEligible(model, role) &&
      !(model.interactionKind === 'choice' && entry?.credentialId) &&
      (!entry?.credentialId || !!providers.find((provider) => provider.id === model.provider?.id)?.credentials?.some((key) => key.id === entry.credentialId))
    );
  };
  return (
    config.candidates.length >= 1 &&
    config.candidates.length <= 20 &&
    config.candidates.every((entry) => validEntry(entry, 'candidate')) &&
    new Set(config.candidates.map((entry) => `${entry.id}:${entry.credentialId ?? ''}`)).size === config.candidates.length &&
    validEntry(config.decisionModel, 'decision') &&
    (config.mode === 'select' || validEntry(config.synthesisModel ?? config.decisionModel, 'synthesis')) &&
    Number.isInteger(config.timeoutMs) &&
    config.timeoutMs >= 100 &&
    config.timeoutMs <= 300000 &&
    Number.isInteger(config.decisionTimeoutMs) &&
    config.decisionTimeoutMs >= 100 &&
    config.decisionTimeoutMs <= 300000 &&
    Number.isInteger(config.maxOutputTokens) &&
    config.maxOutputTokens >= 1 &&
    config.maxOutputTokens <= 32768 &&
    !!config.criteria.trim() &&
    config.criteria.trim().length <= 10000
  );
}

export function RouterModelEditor({
  config,
  models,
  providers,
  disabled,
  onChange,
}: {
  config: RouterConfig;
  models: Model[];
  providers: Provider[];
  disabled: boolean;
  onChange: (config: RouterConfig) => void;
}) {
  const picker = (label: string, entry: RouterEntry, role: 'candidate' | 'decision' | 'synthesis', change: (entry: RouterEntry) => void) => {
    const options = models.filter((model) => isRouterModelEligible(model, role));
    const selected = options.find((model) => model.id === entry.id);
    const credentials = providers.find((provider) => provider.id === selected?.provider?.id)?.credentials ?? [];
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 8, flex: 1 }}>
        <label style={{ flex: 1, minWidth: 180 }}>
          {label}
          <select
            className={INPUT_CLASS}
            aria-label={label}
            value={entry.id}
            disabled={disabled}
            onChange={(event) => change({ type: 'model', id: event.target.value })}
          >
            <option value="">
              {role === 'synthesis' && models.find((model) => model.id === config.decisionModel.id)?.interactionKind !== 'choice'
                ? 'Usar o modelo decisor'
                : 'Selecione um modelo…'}
            </option>
            {entry.id && !selected ? <option value={entry.id}>{uiText('settings.router.modelUnavailable')}</option> : null}
            {options.map((model) => (
              <option key={model.id} value={model.id}>
                {model.provider?.name} · {model.name}
                {model.interactionKind === 'choice' ? ' (System 1)' : ''}
              </option>
            ))}
          </select>
        </label>
        {selected?.interactionKind === 'choice' ? (
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('settings.router.system1OwnConnection')}</span>
        ) : (
          <label style={{ minWidth: 160 }}>
            {uiText('settings.router.connection')}
            <select
              className={INPUT_CLASS}
              aria-label={`Conexão de ${label}`}
              value={entry.credentialId ?? ''}
              disabled={disabled || !entry.id}
              onChange={(event) => change({ ...entry, credentialId: event.target.value || undefined })}
            >
              <option value="">{uiText('settings.router.primaryKey')}</option>
              {entry.credentialId && !credentials.some((key) => key.id === entry.credentialId) ? (
                <option value={entry.credentialId}>{uiText('settings.router.connectionUnavailable')}</option>
              ) : null}
              {credentials.map((key) => (
                <option key={key.id} value={key.id}>
                  {key.name}
                  {key.configured ? '' : ' (não configurada)'}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    );
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('settings.router.parallel.help')}</p>
      <fieldset disabled={disabled} style={{ border: '1px solid var(--lk-border)', borderRadius: 'var(--lk-r-sm)', padding: 12 }}>
        <legend>{uiText('settings.router.parallel.title')}</legend>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {config.candidates.map((entry, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Controlled rows retain focus by position while participants are edited.
            <div key={index} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
              {picker(`Participante ${index + 1}`, entry, 'candidate', (next) =>
                onChange({ ...config, candidates: config.candidates.map((item, position) => (position === index ? next : item)) }),
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remover participante ${index + 1}`}
                disabled={disabled || config.candidates.length <= 1}
                onClick={() => onChange({ ...config, candidates: config.candidates.filter((_, position) => position !== index) })}
              >
                {uiText('common.remove')}
              </Button>
            </div>
          ))}
        </div>
        <Button
          size="sm"
          disabled={disabled || config.candidates.length >= 20}
          onClick={() => onChange({ ...config, candidates: [...config.candidates, { type: 'model', id: '' }] })}
        >
          {uiText('settings.router.parallel.add')}
        </Button>
        <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 6 }}>{uiText('settings.router.parallel.limits')}</div>
      </fieldset>
      {picker('Modelo decisor', config.decisionModel, 'decision', (entry) => onChange({ ...config, decisionModel: entry }))}
      <label>
        {uiText('settings.router.finalResponse')}
        <select
          className={INPUT_CLASS}
          aria-label={uiText('settings.router.finalResponse')}
          value={config.mode}
          disabled={disabled}
          onChange={(event) => onChange({ ...config, mode: event.target.value as RouterConfig['mode'] })}
        >
          <option value="select">{uiText('settings.router.mode.select')}</option>
          <option value="synthesize">{uiText('settings.router.mode.synthesize')}</option>
          <option value="auto">{uiText('settings.router.mode.auto')}</option>
        </select>
      </label>
      {config.mode !== 'select' ? (
        <>
          {picker('Modelo de síntese', config.synthesisModel ?? { type: 'model', id: '' }, 'synthesis', (entry) =>
            onChange({ ...config, synthesisModel: entry.id ? entry : undefined }),
          )}
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('settings.router.synthesis.help')}</div>
        </>
      ) : null}
      <label>
        {uiText('settings.router.criteria')}
        <textarea
          className={INPUT_CLASS}
          aria-label={uiText('settings.router.criteria')}
          rows={3}
          maxLength={10000}
          value={config.criteria}
          disabled={disabled}
          onChange={(event) => onChange({ ...config, criteria: event.target.value })}
        />
      </label>
      <details>
        <summary>{uiText('settings.router.budget.title')}</summary>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          <label>
            {uiText('settings.router.budget.candidateTimeout')}
            <input
              className={INPUT_CLASS}
              aria-label={uiText('settings.router.budget.candidateTimeout')}
              type="number"
              min={0.1}
              step={0.1}
              max={300}
              value={config.timeoutMs / 1000}
              disabled={disabled}
              onChange={(event) => onChange({ ...config, timeoutMs: Number(event.target.value) * 1000 })}
            />
          </label>
          <label>
            {uiText('settings.router.budget.decisionTimeout')}
            <input
              className={INPUT_CLASS}
              aria-label={uiText('settings.router.budget.decisionTimeout')}
              type="number"
              min={0.1}
              step={0.1}
              max={300}
              value={config.decisionTimeoutMs / 1000}
              disabled={disabled}
              onChange={(event) => onChange({ ...config, decisionTimeoutMs: Number(event.target.value) * 1000 })}
            />
          </label>
          <label>
            {uiText('settings.router.budget.maxTokens')}
            <input
              className={INPUT_CLASS}
              aria-label={uiText('settings.router.budget.maxTokens')}
              type="number"
              min={1}
              max={32768}
              value={config.maxOutputTokens}
              disabled={disabled}
              onChange={(event) => onChange({ ...config, maxOutputTokens: Number(event.target.value) })}
            />
          </label>
        </div>
        <p style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('settings.router.budget.help')}</p>
      </details>
    </div>
  );
}
