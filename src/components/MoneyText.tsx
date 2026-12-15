import { Text, type TextProps } from '@mantine/core';
import { formatMoney } from '@/lib/money';

export interface MoneyTextProps extends Omit<TextProps, 'c'> {
  cents: number;
  /** `auto`: negativo em vermelho e receita (`income`) em verde. `none` (padrão): cor do texto. */
  tone?: 'none' | 'auto';
  /** O valor é uma receita: fica verde com `tone="auto"`. */
  income?: boolean;
  /** `always` mostra `+R$` nos positivos. */
  sign?: 'auto' | 'always';
}

/** Valor em reais. O único jeito de mostrar dinheiro na tela: formata só com `formatMoney` (FE-005). */
export function MoneyText({ cents, tone = 'none', income, sign, ...props }: MoneyTextProps) {
  const color =
    tone === 'auto'
      ? cents < 0
        ? 'red.8'
        : income && cents > 0
          ? 'teal.8'
          : undefined
      : undefined;
  return (
    <Text span inherit c={color} style={{ whiteSpace: 'nowrap' }} {...props}>
      {formatMoney(cents, { sign })}
    </Text>
  );
}
