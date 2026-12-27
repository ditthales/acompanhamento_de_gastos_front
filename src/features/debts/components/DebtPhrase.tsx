import { t } from '@/i18n/pt-BR';
import { absMoney, balanceDirection } from '@/features/people/balance';
import classes from '@/features/people/components/CycleBalance.module.css';

/** O sinal daqui é o de quem lê (positivo: eu devo), e o do extrato é o de quem recebe. */
export const debtDirection = (cents: number) => balanceDirection(-cents);

/** "Você deve R$ 1.400,00 a Ana", "Ana te deve R$ 30,00" ou "Tudo em dia". */
export function DebtTotal({ owner, cents }: { owner: string; cents: number }) {
  const direction = debtDirection(cents);
  const amount = <span className={classes.totalAmount}>{absMoney(cents)}</span>;
  return (
    <p className={classes.total} data-direction={direction}>
      {direction === 'i_owe' && (
        <>
          {t('debts.total.iOwe')} {amount} {t('debts.total.to', { owner })}
        </>
      )}
      {direction === 'owes_me' && (
        <>
          {t('debts.total.owesMe', { owner })} {amount}
        </>
      )}
      {direction === 'settled' && (
        <span className={classes.totalAmount}>{t('debts.total.settled')}</span>
      )}
    </p>
  );
}
