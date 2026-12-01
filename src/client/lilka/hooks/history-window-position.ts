export type HistoryCursor = { createdAt: string; id: string };
export type HistoryPosition = { conversationId: string; before?: HistoryCursor; newer: Array<HistoryCursor | undefined>; search?: string };
const positions = new Map<string, HistoryPosition>();
export function readHistoryPosition(key: string, conversationId: string): HistoryPosition {
  return positions.get(key) ?? { conversationId, newer: [] };
}
export function writeHistoryPosition(key: string, value: HistoryPosition): void {
  positions.delete(key);
  positions.set(key, { ...value, newer: value.newer.slice(-128), search: value.search?.slice(0, 200) });
  while (positions.size > 32) positions.delete(positions.keys().next().value!);
}
const scrollPositions = new Map<string, number>();
export function saveHistoryScroll(key: string, top: number): void {
  scrollPositions.delete(key);
  scrollPositions.set(key, top);
  while (scrollPositions.size > 128) scrollPositions.delete(scrollPositions.keys().next().value!);
}
export function readHistoryScroll(key: string): number | undefined {
  return scrollPositions.get(key);
}
