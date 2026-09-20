import { expect, it } from 'bun:test';
import { resolveAcpToolStrategy } from '@/server/lilka/messages/outbound/adapters/resolve-acp-tool-strategy';

it('always resolves ACP tool strategy to hybrid', () => {
  expect(resolveAcpToolStrategy({ acpOptions: { acpToolStrategy: 'native' } } as never)).toBe('hybrid');
  expect(resolveAcpToolStrategy({ acpOptions: { acpToolStrategy: 'mcp' } } as never)).toBe('hybrid');
  expect(resolveAcpToolStrategy({ acpOptions: {} } as never)).toBe('hybrid');
});
