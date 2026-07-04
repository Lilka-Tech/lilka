export type BridgeConnectionState = 'connected' | 'connecting' | 'disconnected';

let connectionState: BridgeConnectionState = 'disconnected';
let lastEventAt = 0;

const listeners = new Set<(state: BridgeConnectionState, lastEventAt: number) => void>();

export function getBridgeConnectionState() {
  return { state: connectionState, lastEventAt };
}

export function setBridgeConnectionState(state: BridgeConnectionState) {
  connectionState = state;
  for (const listener of listeners) {
    listener(connectionState, lastEventAt);
  }
}

export function markBridgeEventReceived() {
  lastEventAt = Date.now();
  if (connectionState !== 'connected') {
    setBridgeConnectionState('connected');
  }
}

export function onBridgeConnectionStateChange(listener: (state: BridgeConnectionState, lastEventAt: number) => void) {
  listeners.add(listener);
  listener(connectionState, lastEventAt);
  return () => listeners.delete(listener);
}
