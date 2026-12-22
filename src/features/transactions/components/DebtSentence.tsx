import { Text } from '@mantine/core';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';

/**
 * "Você vai dever R$ 200,00 a Parceira" (FE-081): a minha parte numa despesa que outra pessoa pagou
 * vira dívida com ela. Estorno diminui a dívida.
 */
export function DebtSentence({
  name,
  myCents,
}: {
  name: string;
  /** A minha parte, com sinal; `null` enquanto não há valor. */
  myCents: number | null;
}) {
  const amount = formatMoney(Math.abs(myCents ?? 0));
  let text;
  if (myCents === null) text = t('transactions.form.debt.noAmount', { name });
  else if (myCents === 0) text = t('transactions.form.debt.nothing', { name });
  else if (myCents < 0) text = t('transactions.form.debt.refund', { name, amount });
  else text = t('transactions.form.debt.owe', { name, amount });

  return (
    <Text size="sm" fw={myCents ? 600 : 400} c={myCents ? undefined : 'dimmed'} role="status">
      {text}
    </Text>
  );
}
