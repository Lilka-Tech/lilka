export interface AutomationLogEntry {
  id: string;
  type: string;
  selector?: string;
  url?: string;
  text?: string;
  timestamp: string;
  status: 'pending' | 'success' | 'error';
  error?: string;
}

type AutomationLogAddListener = (entry: AutomationLogEntry) => void;
type AutomationLogUpdateListener = (id: string, patch: Partial<AutomationLogEntry>) => void;

const addListeners = new Set<AutomationLogAddListener>();
const updateListeners = new Set<AutomationLogUpdateListener>();

export function onBrowserAutomationLogAdd(listener: AutomationLogAddListener) {
  addListeners.add(listener);
  return () => addListeners.delete(listener);
}

export function onBrowserAutomationLogUpdate(listener: AutomationLogUpdateListener) {
  updateListeners.add(listener);
  return () => updateListeners.delete(listener);
}

export function emitBrowserAutomationLogAdd(entry: AutomationLogEntry) {
  for (const listener of addListeners) {
    listener(entry);
  }
}

export function emitBrowserAutomationLogUpdate(id: string, patch: Partial<AutomationLogEntry>) {
  for (const listener of updateListeners) {
    listener(id, patch);
  }
}
