import { describe, expect, it } from 'bun:test';
import { buildWorkspaceAssetUrl } from '@/client/lilka/features/code/documents/useWorkspaceAssetUrl';

/**
 * In the test runtime `config.trpcUrl` defaults to the relative `/trpc`, so the
 * builder returns a relative `/api/workspace-asset` URL (dev-proxy behaviour).
 */
describe('buildWorkspaceAssetUrl', () => {
  it('encodes the path and points at the asset endpoint', () => {
    const url = buildWorkspaceAssetUrl('/workspace/my docs/a&b.pdf');
    expect(url.startsWith('/api/workspace-asset?')).toBe(true);
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('path')).toBe('/workspace/my docs/a&b.pdf');
    expect(params.get('projectRoot')).toBeNull();
    expect(params.get('download')).toBeNull();
  });

  it('includes the project boundary root when provided', () => {
    const url = buildWorkspaceAssetUrl('/w/p/file.png', '/w/p');
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('path')).toBe('/w/p/file.png');
    expect(params.get('projectRoot')).toBe('/w/p');
  });

  it('adds the download flag when requested', () => {
    const url = buildWorkspaceAssetUrl('/w/p/file.png', '/w/p', { download: true });
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('download')).toBe('1');
  });

  it('omits the download flag when not requested', () => {
    const url = buildWorkspaceAssetUrl('/w/p/file.png', '/w/p', { download: false });
    expect(url).not.toContain('download');
  });
});
