import { describe, expect, it } from 'bun:test';
import {
  countPendingMetadata,
  formatContextWindow,
  groupModelsWithinProvider,
  isExperimentalModelName,
  modelMetadataBadge,
  modelMetadataStatus,
} from '@/client/lilka/features/console/modelPresentation';

describe('modelPresentation', () => {
  it('classifies metadata completeness', () => {
    expect(modelMetadataStatus({ id: '1', name: 'gpt-4o', openRouterId: 'openai/gpt-4o' })).toBe('enriched');
    expect(modelMetadataStatus({ id: '2', name: 'local', contextWindow: 8192 })).toBe('partial');
    expect(modelMetadataStatus({ id: '3', name: 'raw-model' })).toBe('pending');
    expect(modelMetadataBadge('pending').label).toBe('Metadados pendentes');
  });

  it('avoids repeating missing context text', () => {
    expect(formatContextWindow(null)).toBeNull();
    expect(formatContextWindow(128_000)).toBe('128.000 tokens');
  });

  it('detects experimental model names', () => {
    expect(isExperimentalModelName('gpt-4.1-preview')).toBe(true);
    expect(isExperimentalModelName('gpt-4o')).toBe(false);
  });

  it('groups provider models into display buckets', () => {
    const sections = groupModelsWithinProvider([
      { id: '1', name: 'gpt-4o', openRouterId: 'openai/gpt-4o', contextWindow: 128_000 },
      { id: '2', name: 'llama3.2' },
      { id: '3', name: 'gpt-4.1-preview' },
    ]);

    expect(sections.map((section) => section.bucket)).toEqual(['ready', 'pendingMetadata', 'experimental']);
    expect(countPendingMetadata(sections.flatMap((section) => section.models))).toBe(1);
  });
});
