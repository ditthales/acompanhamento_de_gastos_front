import { Link } from 'react-router';
import type { CycleStatus } from '@/features/cycles/types';
import { t } from '@/i18n/pt-BR';
import { formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { amountOf, type PlanAmounts } from '../lib/plan-math';
import type { PlanInstallment } from '../types';
import classes from './InstallmentTimeline.module.css';

export interface InstallmentTimelineProps {
  name: string;
  installments: PlanInstallment[];
  /** Valores do plano, para o valor de cada parcela. */
  amounts: PlanAmounts;
  /** Mês da "foto" (`status.reference_month`): a parcela desse mês fica marcada. */
  referenceMonth: string;
  /** Situação dos ciclos conhecidos, para marcar as parcelas que a edição não muda. */
  cycleStatus: (cycleId: string) => CycleStatus | undefined;
  /**
   * O ciclo conhecido de um mês, para dizer por que uma parcela `not_generated` não nasce: o
   * ciclo do mês está fechado, o plano foi cancelado ou o mês é de antes do app.
   */
  cycleOfMonth: (month: string) => { status: CycleStatus } | undefined;
  /** Mês do ciclo mais antigo conhecido. */
  firstCycleMonth: string | undefined;
  cancelled: boolean;
  /** O que uma pessoa me paga (FE-135): a parcela é "recebida", não "paga". */
  income?: boolean;
}

type StubLabel = PlanInstallment['state'] | 'closed' | 'cancelled';

/** Endereço do lançamento da parcela: a lista do ciclo com a edição (FE-053) aberta. */
export const installmentHref = (item: PlanInstallment) =>
  `/ciclos/${encodeURIComponent(item.cycle_id!)}/lancamentos?dialog=editar&id=${encodeURIComponent(
    item.transaction_id!,
  )}`;

function Stub({
  item,
  label,
  current,
  closed,
  amountCents,
  income,
}: {
  item: PlanInstallment;
  label: StubLabel;
  current: boolean;
  closed: boolean;
  /** `null` quando o lançamento pode ter outro valor: o de ciclo fechado não muda com o plano. */
  amountCents: number | null;
  income: boolean;
}) {
  const settledText = t(income ? 'installments.income.settled' : 'installments.timeline.settled');
  const settled = item.state === 'generated' ? (item.is_settled ?? false) : undefined;
  // O `aria-label` esconde o texto de dentro, então o valor vai junto.
  const spoken = amountCents === null ? '' : `, ${formatMoney(amountCents)}`;
  const body = (
    <>
      <span className={classes.number}>{item.number}</span>
      <span className={classes.month}>{formatMonth(item.reference_month)}</span>
      {amountCents !== null && <span className={classes.amount}>{formatMoney(amountCents)}</span>}
      <span className={classes.state}>
        {t(`installments.timeline.${label}`)}
        {settled !== undefined && (
          <span className={classes.settled} data-settled={settled}>
            {settled ? settledText : t('installments.timeline.pending')}
          </span>
        )}
      </span>
      {(current || closed) && (
        <span className={classes.note}>
          {current ? t('installments.timeline.current') : t('installments.timeline.closedCycle')}
        </span>
      )}
    </>
  );
  return (
    <li
      className={classes.stub}
      data-state={item.state}
      data-current={current || undefined}
      title={
        item.state === 'future'
          ? t('installments.timeline.futureHint')
          : label === 'not_generated'
            ? t('installments.timeline.notGeneratedHint')
            : undefined
      }
    >
      {item.state === 'generated' && item.cycle_id && item.transaction_id ? (
        <Link
          to={installmentHref(item)}
          className={classes.inner}
          aria-label={`${t('installments.timeline.open', { number: item.number })}: ${formatMonth(
            item.reference_month,
          )}${spoken}, ${settled ? settledText : t('installments.timeline.pending')}`}
        >
          {body}
        </Link>
      ) : (
        <div
          className={classes.inner}
          aria-label={`${t('installments.timeline.number', { number: item.number })}: ${formatMonth(
            item.reference_month,
          )}${spoken}, ${t(`installments.timeline.${label}`)}`}
        >
          {body}
        </div>
      )}
    </li>
  );
}

/**
 * Linha do tempo das parcelas (FE-062), como um carnê: um canhoto por parcela, da 1ª à última.
 * **Lançada** já é um lançamento (link para ele, paga ou pendente); **Futura** nasce quando o
 * ciclo do mês for criado; **Antes do app** não vai virar lançamento. A do mês atual fica marcada;
 * a lançada em ciclo fechado avisa que a edição não a muda.
 */
export function InstallmentTimeline({
  name,
  installments,
  amounts,
  referenceMonth,
  cycleStatus,
  cycleOfMonth,
  firstCycleMonth,
  cancelled,
  income = false,
}: InstallmentTimelineProps) {
  const labelOf = (item: PlanInstallment): StubLabel => {
    if (item.state !== 'not_generated') return item.state;
    if (cycleOfMonth(item.reference_month)?.status === 'closed') return 'closed';
    const afterApp = firstCycleMonth !== undefined && item.reference_month >= firstCycleMonth;
    return cancelled && afterApp ? 'cancelled' : 'not_generated';
  };
  const mayDiffer = (item: PlanInstallment) => {
    if (item.state !== 'generated' || item.cycle_id === null) return false;
    const status = cycleStatus(item.cycle_id);
    return status !== 'open' && status !== 'planned';
  };
  return (
    <section className={classes.section} aria-labelledby="installment-timeline-title">
      <div className={classes.head}>
        <h2 id="installment-timeline-title" className={classes.title}>
          {t('installments.timeline.title')}
        </h2>
        <ul className={classes.legend}>
          {(['generated', 'future', 'not_generated'] as const).map((state) => (
            <li key={state} data-state={state}>
              {t(`installments.timeline.legend.${state}`)}
            </li>
          ))}
        </ul>
      </div>
      <ol className={classes.stubs} aria-label={t('installments.timeline.label', { name })}>
        {installments.map((item) => (
          <Stub
            key={item.number}
            item={item}
            income={income}
            label={labelOf(item)}
            current={item.reference_month === referenceMonth}
            amountCents={mayDiffer(item) ? null : amountOf(amounts, item.number)}
            closed={
              item.state === 'generated' &&
              item.cycle_id !== null &&
              cycleStatus(item.cycle_id) === 'closed'
            }
          />
        ))}
      </ol>
    </section>
  );
}
