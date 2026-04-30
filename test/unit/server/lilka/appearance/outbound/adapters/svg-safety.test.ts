import { describe, expect, test } from 'bun:test';

// We test the regex pattern directly since assertSafeSvg is private
const SVG_UNSAFE_PATTERN =
  /<script\b|on[a-z]+\s*=|<foreignObject\b|(?:xlink:)?href\s*=\s*["'](?:https?:|file:|data:|\/\/)|url\s*\(\s*["']?(?:https?:|file:|data:|\/\/)/i;

describe('SVG safety pattern', () => {
  test('allows clean SVG', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="red"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(false);
  });

  test('allows internal href references', () => {
    const svg = '<svg><use href="#icon-file"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(false);
  });

  test('allows internal xlink:href references', () => {
    const svg = '<svg><use xlink:href="#icon-folder"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(false);
  });

  test('blocks script tags', () => {
    const svg = '<svg><script>alert(1)</script></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks event handlers', () => {
    const svg = '<svg><rect onclick="alert(1)"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks onload handler', () => {
    const svg = '<svg onload="alert(1)"><rect/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks foreignObject', () => {
    const svg = '<svg><foreignObject><div>html</div></foreignObject></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks external href', () => {
    const svg = '<svg><a href="https://evil.com"><rect/></a></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks external xlink:href', () => {
    const svg = '<svg><use xlink:href="https://evil.com/sprite.svg#icon"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks data: href', () => {
    const svg = '<svg><image href="data:text/html,<script>alert(1)</script>"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks file: href', () => {
    const svg = '<svg><image href="file:///etc/passwd"/></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks CSS url() with external reference', () => {
    const svg = '<svg><style>.icon { background: url(https://evil.com/track.png) }</style></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks CSS url() with data: reference', () => {
    const svg = '<svg><style>.icon { background: url(data:image/svg+xml,...) }</style></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('blocks CSS url() with quoted external reference', () => {
    const svg = "<svg><style>.icon { background: url('https://evil.com/img.png') }</style></svg>";
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(true);
  });

  test('allows CSS url() with relative reference', () => {
    const svg = '<svg><style>.icon { background: url(icon.png) }</style></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(false);
  });

  test('allows CSS url() with hash reference', () => {
    const svg = '<svg><style>.icon { fill: url(#gradient) }</style></svg>';
    expect(SVG_UNSAFE_PATTERN.test(svg)).toBe(false);
  });
});
