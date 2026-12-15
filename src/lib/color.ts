/**
 * Cores de categoria e conta (`#RRGGBB`). O texto sobre a cor é preto ou branco, o que tiver mais
 * contraste pela luminância relativa (WCAG 2.x).
 */

/** Cor de quem não tem cor (ex.: "Sem categoria" chega com `color: null`, BE-060). */
export const NEUTRAL_COLOR = '#CED4DA';

const HEX = /^#?([0-9a-f]{6})$/i;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Luminância relativa de `#RRGGBB` (0 = preto, 1 = branco). Cor inválida conta como neutra. */
export function relativeLuminance(hex: string): number {
  const match = HEX.exec(hex) ?? HEX.exec(NEUTRAL_COLOR)!;
  const n = Number.parseInt(match[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(channel) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste entre duas luminâncias (1 a 21). */
export function contrastRatio(l1: number, l2: number): number {
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Texto preto ou branco sobre `background`, o de maior contraste. */
export function readableTextColor(background: string): '#000000' | '#FFFFFF' {
  const l = relativeLuminance(background);
  return contrastRatio(l, 0) >= contrastRatio(l, 1) ? '#000000' : '#FFFFFF';
}

/** A cor da categoria ou a neutra, quando nula ou inválida. */
export function colorOrNeutral(color: string | null | undefined): string {
  return color && HEX.test(color) ? (color.startsWith('#') ? color : `#${color}`) : NEUTRAL_COLOR;
}
