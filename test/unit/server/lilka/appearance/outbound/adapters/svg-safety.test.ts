import { describe, expect, test } from 'bun:test';

const SVG_UNSAFE_PATTERN = /<script\b|[\s<]on[a-z]+\s*=|<foreignObject\b|url\s*\(\s*["']?(?:https?:|file:|data:|\/\/)/i;
const SVG_HREF_PATTERN = /(?:xlink:)?href\s*=\s*["']([^"']+)["']/gi;
const SVG_SAFE_DATA_IMAGE_PATTERN = /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;
const SVG_SAFE_DATA_IMAGE_VALUE_PATTERN = /data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+/gi;

function isUnsafeSvg(svg: string): boolean {
  for (const match of svg.matchAll(SVG_HREF_PATTERN)) {
    const href = match[1].trim();
    if (href.startsWith('#') || SVG_SAFE_DATA_IMAGE_PATTERN.test(href)) continue;
    return true;
  }
  return SVG_UNSAFE_PATTERN.test(svg.replace(SVG_SAFE_DATA_IMAGE_VALUE_PATTERN, 'data:image/png;base64,'));
}

describe('SVG safety pattern', () => {
  test('allows clean SVG', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="red"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(false);
  });

  test('allows internal href references', () => {
    const svg = '<svg><use href="#icon-file"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(false);
  });

  test('allows internal xlink:href references', () => {
    const svg = '<svg><use xlink:href="#icon-folder"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(false);
  });

  test('blocks script tags', () => {
    const svg = '<svg><script>alert(1)</script></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks event handlers', () => {
    const svg = '<svg><rect onclick="alert(1)"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks onload handler', () => {
    const svg = '<svg onload="alert(1)"><rect/></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks foreignObject', () => {
    const svg = '<svg><foreignObject><div>html</div></foreignObject></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks external href', () => {
    const svg = '<svg><a href="https://evil.com"><rect/></a></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks external xlink:href', () => {
    const svg = '<svg><use xlink:href="https://evil.com/sprite.svg#icon"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks data: href', () => {
    const svg = '<svg><image href="data:text/html,<script>alert(1)</script>"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('allows raster data image hrefs', () => {
    const svg = '<svg><defs><pattern patternContentUnits="objectBoundingBox"><image href="data:image/png;base64,onabc="/></pattern></defs></svg>';
    expect(isUnsafeSvg(svg)).toBe(false);
  });

  test('blocks SVG data image hrefs', () => {
    const svg = '<svg><image href="data:image/svg+xml;base64,PHN2Zy8+"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks file: href', () => {
    const svg = '<svg><image href="file:///etc/passwd"/></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks CSS url() with external reference', () => {
    const svg = '<svg><style>.icon { background: url(https://evil.com/track.png) }</style></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks CSS url() with data: reference', () => {
    const svg = '<svg><style>.icon { background: url(data:image/svg+xml,...) }</style></svg>';
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('blocks CSS url() with quoted external reference', () => {
    const svg = "<svg><style>.icon { background: url('https://evil.com/img.png') }</style></svg>";
    expect(isUnsafeSvg(svg)).toBe(true);
  });

  test('allows CSS url() with relative reference', () => {
    const svg = '<svg><style>.icon { background: url(icon.png) }</style></svg>';
    expect(isUnsafeSvg(svg)).toBe(false);
  });

  test('allows CSS url() with hash reference', () => {
    const svg = '<svg><style>.icon { fill: url(#gradient) }</style></svg>';
    expect(isUnsafeSvg(svg)).toBe(false);
  });
});
