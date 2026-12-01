import { A2UI_JSONL_FENCE_OPEN, A2UI_PROTOCOL_VERSION } from '@/server/shared/a2ui/constants';

/**
 * Instruction block appended when an agent may emit declarative UI via A2UI v0.9.
 * Does not introduce tools or alter System 1 choice routing.
 */
export function a2uiGenerativeInstructionBlock(catalogId = 'https://a2ui.org/basic_catalog/v0.9'): string {
  return [
    '## Generative UI (A2UI v0.9)',
    'You may accompany normal Markdown with an interactive UI using the open A2UI protocol.',
    'When a rich layout, form, or structured presentation helps the user, emit A2UI messages inside a fenced JSONL block:',
    A2UI_JSONL_FENCE_OPEN,
    `{"version":"${A2UI_PROTOCOL_VERSION}","createSurface":{"surfaceId":"<unique-id>","catalogId":"${catalogId}"}}`,
    `{"version":"${A2UI_PROTOCOL_VERSION}","updateComponents":{"surfaceId":"<unique-id>","components":[...]}}`,
    `{"version":"${A2UI_PROTOCOL_VERSION}","updateDataModel":{"surfaceId":"<unique-id>","path":"/","value":{...}}}`,
    '```',
    'Rules:',
    '- One JSON object per line (JSONL). Use protocol version v0.9 or v0.9.1 on every message.',
    '- Prefer the basic catalog components (Column, Row, Text, Button, TextField, Card, List, etc.).',
    '- Keep explanatory prose outside the fence as Markdown; do not replace all text with UI unless appropriate.',
    '- Button actions must use catalog Action bindings; never emit executable code or script URLs.',
    '- Use a stable surfaceId per UI surface for the turn; stream partial updates with updateComponents/updateDataModel.',
  ].join('\n');
}
