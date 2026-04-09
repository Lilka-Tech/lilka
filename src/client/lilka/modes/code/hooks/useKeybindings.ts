import { useEffect } from 'react';
import { DEFAULT_KEYBINDINGS } from '../constants/keybindings';

type ActionHandler = () => void;

export function useKeybindings(actions: Record<string, ActionHandler>) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = buildKeyString(e);
      const binding = DEFAULT_KEYBINDINGS.find((b) => b.key === key);
      if (!binding) return;
      const handler = actions[binding.action];
      if (handler) {
        e.preventDefault();
        handler();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actions]);
}

function buildKeyString(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.shiftKey) parts.push('shift');
  if (e.altKey) parts.push('alt');
  const key = e.key.toLowerCase();
  parts.push(key);
  return parts.join('+');
}
