import { useCallback, useMemo, useState } from 'react';
import type { ModelOption } from './useModels';

export function useModelFilters(models: ModelOption[]) {
  const [selectedInputs, setSelectedInputs] = useState<Set<string>>(new Set());
  const [selectedOutputs, setSelectedOutputs] = useState<Set<string>>(new Set());

  const availableInputs = useMemo(() => {
    const set = new Set<string>();
    for (const m of models) {
      for (const mod of m.inputModalities) set.add(mod);
    }
    return [...set].sort();
  }, [models]);

  const availableOutputs = useMemo(() => {
    const set = new Set<string>();
    for (const m of models) {
      for (const mod of m.outputModalities) set.add(mod);
    }
    return [...set].sort();
  }, [models]);

  const filtered = useMemo(() => {
    const hasInputFilter = selectedInputs.size > 0;
    const hasOutputFilter = selectedOutputs.size > 0;
    if (!hasInputFilter && !hasOutputFilter) return models;

    return models.filter((m) => {
      const hasModalities = m.inputModalities.length > 0 || m.outputModalities.length > 0;
      if (!hasModalities) return false;

      if (hasInputFilter) {
        for (const required of selectedInputs) {
          if (!m.inputModalities.includes(required)) return false;
        }
      }

      if (hasOutputFilter) {
        for (const required of selectedOutputs) {
          if (!m.outputModalities.includes(required)) return false;
        }
      }

      return true;
    });
  }, [models, selectedInputs, selectedOutputs]);

  const toggleInput = useCallback((modality: string) => {
    setSelectedInputs((prev) => {
      const next = new Set(prev);
      if (next.has(modality)) next.delete(modality);
      else next.add(modality);
      return next;
    });
  }, []);

  const toggleOutput = useCallback((modality: string) => {
    setSelectedOutputs((prev) => {
      const next = new Set(prev);
      if (next.has(modality)) next.delete(modality);
      else next.add(modality);
      return next;
    });
  }, []);

  return {
    filtered,
    availableInputs,
    availableOutputs,
    selectedInputs,
    selectedOutputs,
    toggleInput,
    toggleOutput,
  };
}
