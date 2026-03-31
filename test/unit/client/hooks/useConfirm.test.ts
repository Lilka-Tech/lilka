import { describe, expect, it, mock, beforeEach } from 'bun:test';

// Variables to hold the state of our mocks
let currentState: any;
let resolverRef: { current: any } = { current: null };

// Mock react BEFORE importing useConfirm
mock.module('react', () => {
  return {
    useState: (initial: any) => {
      if (currentState === undefined) {
        currentState = initial;
      }
      const setter = (next: any) => {
        if (typeof next === 'function') {
          currentState = next(currentState);
        } else {
          currentState = next;
        }
      };
      return [currentState, setter];
    },
    useRef: (initial: any) => {
      return resolverRef;
    },
    useCallback: (fn: any) => fn,
    useEffect: () => {},
    useMemo: (fn: any) => fn(),
  };
});

describe('useConfirm', () => {
  beforeEach(() => {
    // Reset state for each test
    currentState = undefined;
    resolverRef = { current: null };
  });

  it('should initialize with default closed state', async () => {
    const { useConfirm } = await import('@/client/hooks/useConfirm');
    const { dialogProps } = useConfirm();

    expect(dialogProps.isOpen).toBe(false);
    expect(dialogProps.title).toBe('');
    expect(dialogProps.message).toBe('');
    expect(dialogProps.confirmLabel).toBeUndefined();
    expect(dialogProps.variant).toBeUndefined();
  });

  it('should update state and return a promise when confirm is called', async () => {
    const { useConfirm } = await import('@/client/hooks/useConfirm');
    const { confirm } = useConfirm();

    const confirmPromise = confirm({
      title: 'Delete Item',
      message: 'Are you sure?',
      confirmLabel: 'Delete Now',
      variant: 'danger',
    });

    expect(currentState.isOpen).toBe(true);
    expect(currentState.title).toBe('Delete Item');
    expect(currentState.message).toBe('Are you sure?');
    expect(currentState.confirmLabel).toBe('Delete Now');
    expect(currentState.variant).toBe('danger');
    expect(typeof resolverRef.current).toBe('function');
    expect(confirmPromise).toBeInstanceOf(Promise);
  });

  it('should resolve true and close dialog when onConfirm is called', async () => {
    const { useConfirm } = await import('@/client/hooks/useConfirm');
    const { confirm } = useConfirm();

    const confirmPromise = confirm({
      title: 'Confirm Action',
      message: 'Proceed?',
    });

    // In our simplified mock, we need to call useConfirm again to get updated dialogProps
    // that reflect the new currentState.
    const { dialogProps: updatedDialogProps } = useConfirm();
    updatedDialogProps.onConfirm();

    expect(currentState.isOpen).toBe(false);
    const result = await confirmPromise;
    expect(result).toBe(true);
    expect(resolverRef.current).toBe(null);
  });

  it('should resolve false and close dialog when onCancel is called', async () => {
    const { useConfirm } = await import('@/client/hooks/useConfirm');
    const { confirm } = useConfirm();

    const confirmPromise = confirm({
      title: 'Confirm Action',
      message: 'Proceed?',
    });

    const { dialogProps: updatedDialogProps } = useConfirm();
    updatedDialogProps.onCancel();

    expect(currentState.isOpen).toBe(false);
    const result = await confirmPromise;
    expect(result).toBe(false);
    expect(resolverRef.current).toBe(null);
  });
});
