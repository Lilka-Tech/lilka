import { useState } from 'react';
import { trpc } from '@/client/lilka/service';

export function usePlayground() {
  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<Record<string, any>>({});
  
  const executeMutation = trpc.playgroundRouter.execute.useMutation();

  const execute = async (modelIds: string[], prompt: string, systemPrompt?: string) => {
    setIsLoading(true);
    try {
      const response = await executeMutation.mutateAsync({
        modelIds,
        prompt,
        systemPrompt,
      });
      
      const newResults: Record<string, any> = {};
      response.forEach((res) => {
        newResults[res.modelId] = res;
      });
      setResults(newResults);
    } catch (error) {
      console.error('Playground execution failed', error);
    } finally {
      setIsLoading(false);
    }
  };

  return {
    execute,
    isLoading,
    results,
  };
}
