import type { CSSProperties } from 'react';
import { useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { PlaygroundPanel } from './PlaygroundPanel';
import { usePlayground } from './hooks';

const pageStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  width: '100%',
  backgroundColor: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
};

const headerStyle: CSSProperties = {
  padding: '16px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
};

const titleStyle: CSSProperties = {
  fontSize: '20px',
  fontWeight: 'bold',
  margin: 0,
};

const controlsStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
};

const formGroupStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const labelStyle: CSSProperties = {
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

const inputStyle: CSSProperties = {
  padding: '8px 12px',
  backgroundColor: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: '4px',
  color: 'var(--lk-fg)',
  fontSize: '14px',
  fontFamily: 'inherit',
};

const selectStyle: CSSProperties = {
  ...inputStyle,
  height: 'auto',
  minHeight: '100px',
};

const buttonStyle: CSSProperties = {
  padding: '8px 16px',
  backgroundColor: 'var(--lk-primary)',
  color: 'white',
  border: 'none',
  borderRadius: '4px',
  fontWeight: 600,
  cursor: 'pointer',
  alignSelf: 'flex-start',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
};

const panelsContainerStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
};

export function PlaygroundPage() {
  const { data: modelsData, isLoading: isModelsLoading } = trpc.modelRouter.queryModels.useQuery();
  const models = (modelsData as any[]) || [];
  
  const { execute, isLoading: isExecuting, results } = usePlayground();
  const [prompt, setPrompt] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [selectedModels, setSelectedModels] = useState<string[]>([]);

  const handleExecute = () => {
    if (selectedModels.length > 0 && prompt.trim()) {
      execute(selectedModels, prompt, systemPrompt || undefined);
    }
  };

  const selectedModelEntities = selectedModels.map((id) => (models as any[])?.find((m) => m.id === id)).filter(Boolean);

  return (
    <div style={pageStyle}>
      <div style={headerStyle}>
        <h1 style={titleStyle}>Agent Playground</h1>
        
        <div style={controlsStyle}>
          <div style={{ display: 'flex', gap: '16px' }}>
            <div style={{ ...formGroupStyle, flex: 2 }}>
              <label style={labelStyle}>System Prompt</label>
              <textarea 
                style={{ ...inputStyle, minHeight: '60px', resize: 'vertical' }} 
                value={systemPrompt} 
                onChange={(e) => setSystemPrompt(e.target.value)} 
                placeholder="You are a helpful assistant..."
              />

              <label style={labelStyle}>User Prompt</label>
              <textarea 
                style={{ ...inputStyle, minHeight: '100px', resize: 'vertical' }} 
                value={prompt} 
                onChange={(e) => setPrompt(e.target.value)} 
                placeholder="Enter prompt..."
              />
            </div>
            
            <div style={{ ...formGroupStyle, flex: 1 }}>
              <label style={labelStyle}>Models to Compare (Select multiple)</label>
              <select 
                multiple
                style={selectStyle}
                value={selectedModels}
                onChange={(e) => {
                  const options = Array.from(e.target.options);
                  setSelectedModels(options.filter(o => o.selected).map(o => o.value));
                }}
                disabled={isModelsLoading}
              >
                {models?.map((model: any) => (
                  <option key={model.id} value={model.id}>
                    {model.provider.name} / {model.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          
          <button 
            style={{ ...buttonStyle, opacity: (isExecuting || selectedModels.length === 0 || !prompt.trim()) ? 0.5 : 1 }} 
            onClick={handleExecute}
            disabled={isExecuting || selectedModels.length === 0 || !prompt.trim()}
          >
            {isExecuting ? 'Executing...' : 'Execute Parallel Request'}
          </button>
        </div>
      </div>
      
      <div style={panelsContainerStyle}>
        {selectedModelEntities.length > 0 ? (
          selectedModelEntities.map((model: any) => {
            if (!model) return null;
            return (
              <PlaygroundPanel 
                key={model.id} 
                modelName={`${model.provider.name}/${model.name}`} 
                result={results[model.id]} 
              />
            );
          })
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--lk-fg-3)' }}>
            Select models and enter a prompt to compare outputs side-by-side.
          </div>
        )}
      </div>
    </div>
  );
}
