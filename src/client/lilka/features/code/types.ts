export type EntityKind = 'agent' | 'agency';

/** Shared shape used by the code feature to track which agent/agency is active. */
export interface EntitySelection {
  type: EntityKind;
  id: string;
  name: string;
}
