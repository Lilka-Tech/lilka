import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AcpOptionsBar } from '@/client/lilka/features/chat/components/AcpOptionsBar';
import { AcpRegistryBindingsManager } from '@/client/lilka/features/console/views/AcpView/AcpRegistryBindingsManager';

// Real ACP-native discovery payload as returned by a ready warm session.
const readyDiscovery = {
  ok: true as const,
  error: null,
  agentCapabilities: null,
  availableCommands: [],
  configOptions: [
    {
      id: 'model',
      type: 'select',
      name: 'Modelo',
      currentValue: 'gpt-5',
      options: [
        { value: 'gpt-5', name: 'GPT-5' },
        { value: 'sonnet', name: 'Sonnet' },
      ],
    },
    {
      id: 'effort',
      type: 'select',
      name: 'Esforço',
      currentValue: 'medium',
      options: [
        { value: 'low', name: 'Baixo' },
        { value: 'medium', name: 'Médio' },
        { value: 'high', name: 'Alto' },
      ],
    },
  ],
  modes: {
    currentModeId: 'code',
    availableModes: [
      { id: 'code', name: 'Code' },
      { id: 'ask', name: 'Ask' },
    ],
  },
} as never;

function Harness() {
  const [ready, setReady] = useState(true);
  return (
    <MemoryRouter>
      <div style={{ padding: 16, display: 'grid', gap: 24 }}>
        <section data-testid="chat-bar">
          <h2>Chat AcpOptionsBar</h2>
          <button type="button" data-testid="toggle-ready" onClick={() => setReady((v) => !v)}>
            toggle
          </button>
          <AcpOptionsBar
            agentId="agent-a"
            projectId="project-a"
            acpProvider={{ id: 'provider-a', name: 'Cursor', command: 'cursor' }}
            discovery={ready ? readyDiscovery : ({ ok: false } as never)}
            warmStatus={ready ? 'ready' : 'error'}
            onRefresh={() => {}}
          />
        </section>
        <section data-testid="connected-accounts">
          <h2>Connected accounts</h2>
          <AcpRegistryBindingsManager />
        </section>
      </div>
    </MemoryRouter>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
