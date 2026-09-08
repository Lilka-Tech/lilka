import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';

export function ConversationPresentationSettings() {
  const presentation = useConversationPresentation();
  if (!presentation) return null;
  return (
    <section
      aria-label="Apresentação da conversa"
      style={{
        display: 'grid',
        gap: 10,
        padding: 16,
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
      }}
    >
      <h2 style={{ fontSize: 15, margin: 0 }}>Apresentação da conversa</h2>
      <label style={{ display: 'grid', gap: 6, maxWidth: 360 }}>
        Raciocínio e chamadas de ferramentas
        <select
          className="lk-select"
          aria-describedby="conversation-presentation-help"
          value={presentation.mode}
          onChange={(event) => presentation.setMode(event.target.value === 'detailed' ? 'detailed' : 'summary')}
        >
          <option value="summary">Resumido — ocultar detalhes</option>
          <option value="detailed">Detalhado — mostrar detalhes</option>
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
      <p id="conversation-presentation-help" style={{ margin: 0, fontSize: 12, color: 'var(--lk-fg-2)' }}>
        Resumido oculta o raciocínio e as ferramentas sem erro. Detalhado mostra esses blocos; seus detalhes individuais podem ser expandidos ou recolhidos.
        Falhas e ações necessárias continuam visíveis. Preferência deste perfil neste dispositivo: não altera o histórico, o agente ou a execução.
      </p>
    </section>
  );
}
