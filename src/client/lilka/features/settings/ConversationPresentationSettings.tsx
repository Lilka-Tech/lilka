import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';

export function ConversationPresentationSettings() {
  const presentation = useConversationPresentation();
  if (!presentation) return null;
  return (
    <section aria-label="Apresentação da conversa" style={{ display: 'grid', gap: 10, padding: 16, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
      <h2 style={{ fontSize: 15, margin: 0 }}>Apresentação da conversa</h2>
      <label style={{ display: 'grid', gap: 6, maxWidth: 360 }}>
        Detalhes da atividade
        <select
          className="lk-select"
          value={presentation.mode}
          onChange={(event) => presentation.setMode(event.target.value === 'detailed' ? 'detailed' : 'summary')}
        >
          <option value="summary">Resumido</option>
          <option value="detailed">Detalhado</option>
        </select>
      </label>
      <label className="lk-checkbox-label" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          className="lk-checkbox"
          type="checkbox"
          checked={presentation.showMetrics}
          onChange={(event) => presentation.setShowMetrics(event.target.checked)}
        />
        Mostrar métricas de geração
      </label>
      <p style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-2)' }}>
        Preferência deste perfil neste dispositivo. Altera somente a apresentação; histórico, agente e execução permanecem os mesmos. Falhas e ações necessárias
        continuam visíveis.
      </p>
    </section>
  );
}
