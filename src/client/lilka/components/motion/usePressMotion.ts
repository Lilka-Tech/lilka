import type { CSSProperties } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { motionDurations, motionEasings } from './motion-tokens';

const pressStyle: CSSProperties = {
  transition: `transform ${motionDurations.fast}ms ${motionEasings.spring}`,
};

export type PressMotionState = {
  'data-motion': 'press' | 'static';
  pressClassName: string | undefined;
  pressStyle: CSSProperties | undefined;
};

/** Token-driven press micro-interaction for `.lk-btn` surfaces (buttons or links). */
export function usePressMotion(): PressMotionState {
  const reduced = useReducedMotion();
  const animate = !reduced;
  return {
    'data-motion': animate ? 'press' : 'static',
    pressClassName: animate ? 'lk-btn-press' : undefined,
    pressStyle: animate ? pressStyle : undefined,
  };
}
