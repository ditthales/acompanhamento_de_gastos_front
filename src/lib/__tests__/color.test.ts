import { describe, expect, it } from 'vitest';
import {
  colorOrNeutral,
  contrastRatio,
  NEUTRAL_COLOR,
  readableTextColor,
  relativeLuminance,
} from '../color';

describe('cores', () => {
  it('luminância relativa nos extremos', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1);
  });

  it('cor clara usa texto preto e escura usa branco', () => {
    expect(readableTextColor('#FFD966')).toBe('#000000');
    expect(readableTextColor('#93C47D')).toBe('#000000');
    expect(readableTextColor('#1C4587')).toBe('#FFFFFF');
    expect(readableTextColor('#000000')).toBe('#FFFFFF');
  });

  it('o texto escolhido sempre passa de 4,5:1 nas cores da planilha', () => {
    for (const bg of [
      '#E06666',
      '#6FA8DC',
      '#F6B26B',
      '#8E7CC3',
      '#76A5AF',
      '#FF7A00',
      '#820AD1',
    ]) {
      const fg = readableTextColor(bg) === '#000000' ? 0 : 1;
      expect(contrastRatio(relativeLuminance(bg), fg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('cor nula ou inválida vira a neutra', () => {
    expect(colorOrNeutral(null)).toBe(NEUTRAL_COLOR);
    expect(colorOrNeutral('azul')).toBe(NEUTRAL_COLOR);
    expect(colorOrNeutral('93C47D')).toBe('#93C47D');
    expect(relativeLuminance('xyz')).toBe(relativeLuminance(NEUTRAL_COLOR));
  });
});
