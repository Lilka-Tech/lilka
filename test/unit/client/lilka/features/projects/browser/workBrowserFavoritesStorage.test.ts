import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import {
  normalizeWorkBrowserUrl,
  resolveWorkBrowserNavigation,
  resolveWorkBrowserNavigationResult,
} from '@/client/lilka/features/projects/views/browser/normalizeWorkBrowserUrl';
import {
  createWorkBrowserBookmark,
  createWorkBrowserFolder,
  deleteWorkBrowserNode,
  getWorkBrowserFavoritesStorageKey,
  moveWorkBrowserNode,
  readWorkBrowserFavorites,
  readWorkBrowserHomeUrl,
  readWorkBrowserLastUrl,
  renameWorkBrowserNode,
  updateWorkBrowserBookmarkUrl,
  writeWorkBrowserHomeUrl,
  writeWorkBrowserLastUrl,
} from '@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage';

const previousWindow = globalThis.window;
const previousStorage = globalThis.localStorage;
let browser: Window;

beforeEach(() => {
  browser = new Window({ url: 'http://localhost/' });
  Object.assign(globalThis, { window: browser, localStorage: browser.localStorage });
});

afterEach(() => {
  Object.assign(globalThis, { window: previousWindow, localStorage: previousStorage });
});

describe('normalizeWorkBrowserUrl', () => {
  it('accepts http and https URLs and adds https when the scheme is omitted', () => {
    expect(normalizeWorkBrowserUrl('https://example.com/docs')).toBe('https://example.com/docs');
    expect(normalizeWorkBrowserUrl('http://intranet.local/')).toBe('http://intranet.local/');
    expect(normalizeWorkBrowserUrl('example.com/path')).toBe('https://example.com/path');
  });

  it('rejects empty, malformed, and non-http(s) schemes', () => {
    expect(normalizeWorkBrowserUrl('   ')).toBeNull();
    expect(normalizeWorkBrowserUrl('not a url')).toBeNull();
    expect(normalizeWorkBrowserUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeWorkBrowserUrl('file:///etc/passwd')).toBeNull();
  });
});

describe('resolveWorkBrowserNavigation', () => {
  it('uses Google search when the input is not a valid URL', () => {
    expect(resolveWorkBrowserNavigation('hello world')).toBe('https://www.google.com/search?q=hello%20world');
    expect(resolveWorkBrowserNavigation('example.com/docs')).toBe('https://example.com/docs');
    expect(resolveWorkBrowserNavigation('duckduck go')).toBe('https://www.google.com/search?q=duckduck%20go');
  });

  it('flags explicit schemes that cannot be parsed as invalid', () => {
    expect(resolveWorkBrowserNavigation('http://')).toBeNull();
    expect(resolveWorkBrowserNavigationResult('http://')).toEqual({ kind: 'invalid' });
  });
});

describe('work browser favorites storage', () => {
  it('isolates favorites and lastUrl per project', () => {
    expect(getWorkBrowserFavoritesStorageKey('project-a')).toBe('lilka:work-browser:project:project-a');
    writeWorkBrowserLastUrl('project-a', 'https://a.example/');
    writeWorkBrowserLastUrl('project-b', 'https://b.example/');

    expect(readWorkBrowserLastUrl('project-a')).toBe('https://a.example/');
    expect(readWorkBrowserLastUrl('project-b')).toBe('https://b.example/');
    expect(readWorkBrowserFavorites('project-a').lastUrl).not.toBe(readWorkBrowserFavorites('project-b').lastUrl);
  });

  it('creates folders and bookmarks in nested trees with CRUD helpers', () => {
    const rootFolder = createWorkBrowserFolder('project-a', 'Docs');
    expect(rootFolder?.kind).toBe('folder');

    const bookmark = createWorkBrowserBookmark('project-a', 'Guide', 'docs.example.com/start', rootFolder?.id);
    expect(bookmark?.url).toBe('https://docs.example.com/start');

    expect(renameWorkBrowserNode('project-a', bookmark!.id, 'Playbook')).toBe(true);
    expect(updateWorkBrowserBookmarkUrl('project-a', bookmark!.id, 'https://docs.example.com/playbook')).toBe(true);

    const nestedFolder = createWorkBrowserFolder('project-a', 'Archive', rootFolder?.id);
    expect(moveWorkBrowserNode('project-a', bookmark!.id, nestedFolder?.id)).toBe(true);

    const snapshot = readWorkBrowserFavorites('project-a');
    expect(snapshot.roots).toHaveLength(1);
    expect(snapshot.roots[0]?.kind).toBe('folder');
    if (snapshot.roots[0]?.kind !== 'folder') throw new Error('expected folder');
    expect(snapshot.roots[0].children[0]?.kind).toBe('folder');
    const archive = snapshot.roots[0].children[0];
    if (archive?.kind !== 'folder') throw new Error('expected archive folder');
    expect(archive.children[0]).toEqual({
      kind: 'bookmark',
      id: bookmark!.id,
      title: 'Playbook',
      url: 'https://docs.example.com/playbook',
    });

    expect(deleteWorkBrowserNode('project-a', bookmark!.id)).toBe(true);
    expect(readWorkBrowserFavorites('project-a').roots[0]?.kind).toBe('folder');
  });

  it('ignores invalid lastUrl writes while keeping existing state', () => {
    writeWorkBrowserLastUrl('project-a', 'https://keep.example/');
    writeWorkBrowserLastUrl('project-a', 'javascript:alert(1)');
    expect(readWorkBrowserLastUrl('project-a')).toBe('https://keep.example/');
  });

  it('stores homeUrl separately from lastUrl', () => {
    writeWorkBrowserHomeUrl('project-a', 'https://home.example/');
    writeWorkBrowserLastUrl('project-a', 'https://last.example/');
    expect(readWorkBrowserHomeUrl('project-a')).toBe('https://home.example/');
    expect(readWorkBrowserLastUrl('project-a')).toBe('https://last.example/');
  });
});
