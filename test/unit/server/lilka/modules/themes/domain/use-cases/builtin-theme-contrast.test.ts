import { expect, it } from 'bun:test';
import { DefaultAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/default-appearance-theme.data';
import { SolarizedAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/lilka-dark-appearance-theme.data';
import { LilkaDarkAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/lilka-dark-theme.data';
import { LilkaLightAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/lilka-light-appearance-theme.data';
import { LilkaMediumLightAppearanceThemeData } from '@/server/lilka/themes/outbound/seed/lilka-medium-light-appearance-theme.data';

function luminance(hex: string) {
  return [1, 3, 5]
    .map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}
for (const source of [
  new DefaultAppearanceThemeData(),
  new LilkaDarkAppearanceThemeData(),
  new SolarizedAppearanceThemeData(),
  new LilkaLightAppearanceThemeData(),
  new LilkaMediumLightAppearanceThemeData(),
]) {
  it(`${source.name} keeps small conversation text and semantic states at 4.5:1 on reading surfaces`, () => {
    const tokens = source.create().tokens!;
    const failures: string[] = [];
    for (const foreground of ['--lk-fg', '--lk-fg-2', '--lk-fg-3', '--lk-err', '--lk-ok', '--lk-run', '--lk-info']) {
      for (const background of ['--lk-bg', '--lk-bg-2', '--lk-panel']) {
        const [a, b] = [luminance(tokens[foreground]), luminance(tokens[background])].sort((a, b) => a - b);
        const ratio = (b + 0.05) / (a + 0.05);
        if (ratio < 4.5) failures.push(`${foreground} on ${background}: ${ratio.toFixed(2)}:1`);
      }
    }
    expect(failures).toEqual([]);
  });
}
