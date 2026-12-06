import { describe, expect, it } from 'vitest';
import type { FontFamilyInfo } from '../src/shared/api';
import { cssFor, firstFamily, missingFamilies, singleFamily, validFont, weightName } from '../ui/src/pages/font-picker';

const font = (family: string, local?: Record<string, string>): FontFamilyInfo => ({ family, ...(local ? { local } : {}), mono: false, cjk: false, weights: [400], italic: false });

describe('font picker values', () => {
  it('writes a picked family with fallbacks the settings accept', () => {
    expect(cssFor('Microsoft YaHei', 'sans')).toBe('"Microsoft YaHei", system-ui, sans-serif');
    expect(cssFor('Cascadia Code', 'code')).toBe('"Cascadia Code", ui-monospace, monospace');
    expect(validFont(cssFor('Segoe UI Variable Text', 'sans'))).toBe(true);
    expect(validFont('"X"; } body { color: red')).toBe(false);
  });

  it('reads a saved list back as one family only when the rest is generic', () => {
    expect(singleFamily('"Microsoft YaHei", system-ui, sans-serif')).toBe('Microsoft YaHei');
    expect(singleFamily("'Inter'")).toBe('Inter');
    // A list naming several real families is the user's own: it stays a custom list.
    expect(singleFamily('"Inter", "PingFang SC", sans-serif')).toBeNull();
    expect(singleFamily('sans-serif')).toBeNull();
    expect(firstFamily('"JetBrains Mono", Consolas')).toBe('JetBrains Mono');
    expect(firstFamily('Consolas, monospace')).toBe('Consolas');
  });

  it('names the families of a typed list that are not installed, by any of their names', () => {
    const fonts = [font('Microsoft YaHei', { 'zh-CN': '微软雅黑' }), font('Consolas')];
    expect(missingFamilies('"LXGW WenKai", 微软雅黑, sans-serif', fonts)).toEqual(['LXGW WenKai']);
    expect(missingFamilies('consolas, monospace', fonts)).toEqual([]);
  });

  it('names a weight after the nearest common one', () => {
    expect(weightName(400)).toBe('native.w400');
    expect(weightName(290)).toBe('native.w300');
    expect(weightName(350)).toBe('native.w350');
    expect(weightName(450)).toBe('native.w500');
    expect(weightName(950)).toBe('native.w900');
  });
});
