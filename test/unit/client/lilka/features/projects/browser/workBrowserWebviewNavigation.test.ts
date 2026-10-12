import { describe, expect, it } from 'bun:test';
import {
  type ElectronWebviewElement,
  readWorkBrowserWebviewUrl,
  setWorkBrowserWebviewUrl,
} from '@/client/lilka/features/projects/views/browser/workBrowserWebviewNavigation';

function mockWebview(initialSrc = ''): ElectronWebviewElement {
  let src = initialSrc;
  return {
    getAttribute: (name: string) => (name === 'src' ? src : null),
    setAttribute: (name: string, value: string) => {
      if (name === 'src') src = value;
    },
    getURL: () => src,
  } as unknown as ElectronWebviewElement;
}

describe('workBrowserWebviewNavigation', () => {
  it('sets src without calling guest loadURL', () => {
    const webview = mockWebview();
    setWorkBrowserWebviewUrl(webview, 'https://example.com');
    expect(webview.getAttribute('src')).toBe('https://example.com');
  });

  it('prefers event url before guest APIs', () => {
    const webview = mockWebview('about:blank');
    expect(readWorkBrowserWebviewUrl(webview, 'https://nav.example', false)).toBe('https://nav.example');
  });

  it('falls back to src when guest APIs are not ready', () => {
    const webview = mockWebview('https://cached.example');
    expect(readWorkBrowserWebviewUrl(webview, undefined, false)).toBe('https://cached.example');
  });
  it('never reads guest APIs when assigning the initial URL before dom-ready', () => {
    const webview = mockWebview();
    let reads = 0;
    webview.getURL = () => {
      reads++;
      throw new Error('The WebView must be attached to the DOM');
    };
    setWorkBrowserWebviewUrl(webview, 'https://initial.example');
    expect(reads).toBe(0);
    expect(webview.getAttribute('src')).toBe('https://initial.example');
  });

  it('does not reload the guest when a redirect already reached the requested URL', () => {
    const webview = mockWebview('https://initial.example');
    webview.getURL = () => 'https://redirect.example/';
    setWorkBrowserWebviewUrl(webview, 'https://redirect.example', true);
    expect(webview.getAttribute('src')).toBe('https://initial.example');
  });

  it('falls back safely if the guest detaches after dom-ready', () => {
    const webview = mockWebview('https://initial.example');
    webview.getURL = () => {
      throw new Error('The WebView must be attached to the DOM');
    };
    expect(readWorkBrowserWebviewUrl(webview, undefined, true)).toBe('https://initial.example');
    setWorkBrowserWebviewUrl(webview, 'https://next.example', true);
    expect(webview.getAttribute('src')).toBe('https://next.example');
  });
});
