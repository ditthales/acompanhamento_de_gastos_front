import { categoryTree } from '@/features/categories/tree';
import { categoryShares } from '@/features/dashboard/lib/category-shares';
import { differenceText, statementDifference } from '@/features/dashboard/lib/close-statement';
import {
  agreementText,
  balanceDirection,
  cycleAgreement,
  cycleAmount,
  cycleLineLabel,
  cycleLines,
  linkedCycles,
  type BalanceLineKind,
} from '@/features/people/balance';
import { iPayItems, theyPayItems, type LedgerItem } from '@/features/people/ledger';
import {
  groupTransactions,
  type AccountGroup,
} from '@/features/transactions/lib/group-transactions';
import type { Transaction } from '@/features/transactions/types';
import { t } from '@/i18n/pt-BR';
import { cycleBadge, formatDate, formatMonth, todayIn, type CycleBadgeKind } from '@/lib/dates';
import { formatMoney, formatMoneyInput, percent } from '@/lib/money';
import { clean, slug } from '@/lib/pdf/text';
import type { CategoryTotal, ChecklistItem, Statement } from '../types';
import type { CycleData } from './fetch';

/**
 * O conteúdo do PDF de um ciclo (FE-177, D-056), sem nada de desenho. É para quem usa o app guardar, e
 * não para a outra pessoa: mostra vencimentos, contas, observações e quem me deve. As seções usam poucos
 * blocos genéricos, para o desenho não conhecer cada uma.
 */
export interface CycleDocument {
  title: string;
  /** O nome do ciclo, o período e o espaço. */
  cycle: string;
  period: string;
  workspace: string;
  badge: CycleBadgeKind;
  /** "CICLO PLANEJADO", no quadro do topo. */
  status: string;
  explanation: string;
  /** A situação em poucas palavras, repetida em todas as páginas. */
  running: string;
  /** Data e hora da emissão. */
  issued: string;
  info: Pair[];
  sections: Section[];
}

export interface Pair {
  label: string;
  value: string;
}

/** Uma seção sempre tem o que dizer: sem dados, um texto conta que não há nada. */
export interface Section {
  title: string;
  groups: Group[];
}

export interface Group {
  title: string | null;
  blocks: Block[];
}

export type Block =
  | { kind: 'text'; text: string }
  | { kind: 'pairs'; title?: string; rows: Pair[] }
  | Table
  | Reckoning;

/** Situação de um item: pago, pago em parte ou em aberto. */
export type Mark = 'paid' | 'partial' | 'open';

export interface Column {
  label: string;
  /** `text` estica e quebra linha; os outros ocupam só o que precisam. */
  type: 'text' | 'date' | 'money' | 'short';
}

export interface Row {
  mark?: Mark;
  cells: string[];
  /** Vão na segunda linha, um depois do outro. */
  notes?: string[];
  /** Fica abaixo da linha anterior: subcategoria. */
  child?: boolean;
}

export interface Table {
  kind: 'table';
  title?: string;
  columns: Column[];
  rows: Row[];
  totals: string[][];
}

/** Uma conta à vista: as parcelas e o resultado. */
export interface Reckoning {
  kind: 'reckoning';
  title?: string;
  rows: ReckoningRow[];
  result: ReckoningRow;
  /** O número mais importante do ciclo. */
  highlight?: boolean;
}

export interface ReckoningRow {
  label: string;
  note?: string;
  amount: string;
}

export interface CycleDocumentInput {
  data: CycleData;
  /** Quem está vendo: num espaço compartilhado, "eu" pode ser outra pessoa. */
  viewerName: string;
  timeZone?: string | null;
  /** Momento da emissão. */
  now: Date;
}

/** Valor numa coluna, sem `R$`. */
const cell = formatMoneyInput;
const signedCell = (cents: number) => (cents > 0 ? `+${cell(cents)}` : cell(cents));
/** `05/12/26`: numa coluna, o ano inteiro só tomaria espaço. */
const dateCell = (iso: string | null) =>
  iso ? `${formatDate(iso).slice(0, 6)}${iso.slice(2, 4)}` : '';
const signed = (cents: number) => formatMoney(cents, { sign: 'always' });
const sum = <T>(items: readonly T[], value: (item: T) => number) =>
  items.reduce((total, item) => total + value(item), 0);
const notes = (...all: (string | false | null | undefined)[]) =>
  all.filter((note): note is string => Boolean(note));
const text = (value: string): Block => ({ kind: 'text', text: value });
const column = (label: string, type: Column['type']): Column => ({ label, type });
const table = (columns: Column[], rows: Row[], totals: string[][] = [], title?: string): Table => ({
  kind: 'table',
  title,
  columns,
  rows,
  totals,
});
const only = (...blocks: Block[]): Group[] => [{ title: null, blocks }];

/**
 * Tira de todos os textos o que a fonte não desenha. Um nome que era só emoji vira "Sem nome"; uma
 * observação que era só emoji some.
 */
function drawable<T>(value: T, key = ''): T {
  if (typeof value === 'string') {
    return clean(value, key === 'notes' ? '' : t('cycles.pdf.unnamed')) as T;
  }
  if (value instanceof Map) {
    return new Map([...(value as Map<string, unknown>)].map(([k, v]) => [k, drawable(v)])) as T;
  }
  if (Array.isArray(value)) return value.map((v): unknown => drawable(v)) as T;
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, drawable(v, k)])) as T;
  }
  return value;
}

/** As palavras de quem é dono dos números: "eu", ou o nome dele quando quem vê é outra pessoa. */
function voices(self: string | null) {
  const pair =
    <K extends Parameters<typeof t>[0]>(mine: K, other: K, selfKey: string, nameKey: string) =>
    (name: string) =>
      self === null ? t(mine, { name }) : t(other, { [selfKey]: self, [nameKey]: name });
  return {
    myShare:
      self === null ? t('cycles.pdf.words.myShare') : t('cycles.pdf.words.shareOf', { self }),
    spentHint:
      self === null
        ? t('cycles.pdf.budgets.spentHintMine')
        : t('cycles.pdf.budgets.spentHint', { self }),
    paysMe: pair('cycles.pdf.words.paysMe', 'cycles.pdf.words.pays', 'payee', 'payer'),
    iPay: pair('cycles.pdf.words.iPay', 'cycles.pdf.words.pays', 'payer', 'payee'),
    owesMe: pair('cycles.pdf.words.owesMe', 'cycles.pdf.words.owes', 'creditor', 'debtor'),
    iOwe: pair('cycles.pdf.words.iOwe', 'cycles.pdf.words.owes', 'debtor', 'creditor'),
    paidMe: pair('cycles.pdf.words.paidMe', 'cycles.pdf.words.paid', 'payee', 'payer'),
    iPaid: pair('cycles.pdf.words.iPaid', 'cycles.pdf.words.paid', 'payer', 'payee'),
    iHavePaid:
      self === null
        ? t('cycles.pdf.words.iHavePaid')
        : t('cycles.pdf.words.hasPaid', { name: self }),
  };
}

interface Context {
  data: CycleData;
  badge: CycleBadgeKind;
  say: ReturnType<typeof voices>;
  today: string;
  /** Dia de um momento (`settled_at`), no fuso de quem vê. */
  dayOf: (moment: string) => string;
}

const accountName = ({ data }: Context, id: string | null) =>
  id === null
    ? t('cycles.pdf.noAccount')
    : (data.accounts.find((a) => a.id === id)?.name ?? t('cycles.pdf.unnamed'));

const personName = ({ data }: Context, id: string) =>
  data.persons.find((p) => p.id === id)?.name ?? t('cycles.pdf.unnamed');

/** "Transporte, Uber": a principal e a subcategoria. */
function categoryName({ data }: Context, id: string | null): string {
  const category = data.categories.find((c) => c.id === id);
  if (!category) return t(id === null ? 'cycles.pdf.noCategory' : 'cycles.pdf.unnamed');
  const parent = data.categories.find((c) => c.id === category.parent_id);
  return parent ? `${parent.name}, ${category.name}` : category.name;
}

const withInstallment = (description: string, number: number | null, total: number | null) =>
  number === null || total === null
    ? description
    : t('cycles.pdf.installment', { description, number, total });

function summary({ data, badge }: Context): Section {
  const s = data.summary;
  const planned = badge === 'planned';
  // O resto de uma fatura que passou para a próxima não foi pago, mas também não falta aqui.
  const carriedOut = sum(data.statements, (x) => x.carried_out_cents);
  const total = (label: string, all: number, pending: number, moved = 0) => ({
    cells: [label, cell(all), cell(all - pending - moved), cell(pending)],
  });
  const details = [
    s.deferred_income_cents !== 0 && {
      label: t('cycles.pdf.summary.deferred'),
      value: formatMoney(s.deferred_income_cents),
    },
    carriedOut !== 0 && {
      label: t('cycles.pdf.summary.carriedOut'),
      value: formatMoney(carriedOut),
    },
    s.budget_reserved_cents !== 0 && {
      label: t('cycles.pdf.summary.reserved'),
      value: formatMoney(s.budget_reserved_cents),
    },
    {
      label: t('cycles.pdf.summary.progress'),
      value: t('cycles.pdf.summary.progressValue', {
        done: s.items_count - s.pending_count,
        total: s.items_count,
      }),
    },
  ].filter((row) => row !== false);

  const projected: Reckoning = {
    kind: 'reckoning',
    title: t('cycles.pdf.summary.projectedTitle'),
    rows: [
      {
        label: t('cycles.pdf.summary.bank'),
        amount:
          s.bank_balance_cents === null
            ? t('cycles.pdf.summary.noBank')
            : formatMoney(s.bank_balance_cents),
      },
      {
        label: t(planned ? 'cycles.pdf.summary.plannedToReceive' : 'cycles.pdf.summary.toReceive'),
        amount: signed(s.pending_income_cents),
      },
      {
        label: t(planned ? 'cycles.pdf.summary.plannedToPay' : 'cycles.pdf.summary.toPay'),
        amount: signed(-s.pending_expense_cents),
      },
    ],
    result: {
      label: t('cycles.pdf.summary.projected'),
      amount: formatMoney(s.projected_balance_cents),
    },
    highlight: badge !== 'closed',
  };
  const result: Reckoning = {
    kind: 'reckoning',
    title: t('cycles.pdf.summary.resultTitle'),
    rows: [
      { label: t('cycles.pdf.summary.incomes'), amount: signed(s.total_income_cents) },
      { label: t('cycles.pdf.summary.expenses'), amount: signed(-s.total_expense_cents) },
    ],
    result: {
      label: t('cycles.pdf.summary.result'),
      amount: formatMoney(s.total_income_cents - s.total_expense_cents),
    },
    highlight: badge === 'closed',
  };

  return {
    title: t('cycles.pdf.sections.summary'),
    groups: only(
      table(
        [
          column('', 'text'),
          column(t('cycles.pdf.total'), 'money'),
          column(t('cycles.pdf.summary.done'), 'money'),
          column(t('cycles.pdf.missing'), 'money'),
        ],
        [
          total(t('cycles.pdf.summary.incomes'), s.total_income_cents, s.pending_income_cents),
          total(
            t('cycles.pdf.summary.expenses'),
            s.total_expense_cents,
            s.pending_expense_cents,
            carriedOut,
          ),
        ],
      ),
      // No fechado não falta mais nada, então o resultado do ciclo é a diferença.
      ...(badge === 'closed' ? [result, projected] : [projected, result]),
      { kind: 'pairs', title: t('cycles.pdf.summary.details'), rows: details },
    ),
  };
}

/** Quanto do item já foi pago ou recebido. O que ficou para o próximo ciclo não foi. */
function doneCents(item: ChecklistItem): number {
  const done = item.amount_cents - item.pending_cents;
  if (item.item_kind === 'statement') return done - item.carried_out_cents;
  return 'deferred_cents' in item ? done - item.deferred_cents : done;
}

/** "Atrasado" toma o lugar de "Em aberto"; o pago em parte continua dito. */
function stateNotes(state: string, mark: Mark, due: string | null, today: string): string[] {
  if (mark === 'paid' || due === null || due >= today) return [state];
  const late = t('cycles.pdf.state.late');
  return mark === 'open' ? [late] : [late, state];
}

function checklistRow(context: Context, item: ChecklistItem): Row {
  const { data, say, today } = context;
  const income = item.type === 'income';
  const done = doneCents(item);
  const mark: Mark = item.is_settled ? 'paid' : done !== 0 ? 'partial' : 'open';
  const state = t(
    mark === 'paid'
      ? income
        ? 'cycles.pdf.state.received'
        : 'cycles.pdf.state.paid'
      : mark === 'partial'
        ? income
          ? 'cycles.pdf.state.partialIncome'
          : 'cycles.pdf.state.partialExpense'
        : 'cycles.pdf.state.open',
  );
  const soFar =
    mark === 'partial' &&
    t(income ? 'cycles.pdf.checklist.receivedSoFar' : 'cycles.pdf.checklist.paidSoFar', {
      value: formatMoney(done),
    });

  let label = item.label;
  let details: string[] = [];
  switch (item.item_kind) {
    case 'statement':
      details = notes(
        t('cycles.pdf.checklist.statement'),
        item.carried_out_cents !== 0 &&
          t('cycles.pdf.statements.carriedOut', { value: formatMoney(item.carried_out_cents) }),
        item.custom_dates && t('cycles.pdf.checklist.customDates'),
      );
      break;
    case 'transaction': {
      const tx = data.transactions.find((x) => x.id === item.item_id);
      if (tx) label = withInstallment(label, tx.installment_number, tx.installments_count);
      details = notes(
        accountName(context, item.account_id),
        categoryName(context, item.category_id),
        item.recurring_template_id !== null && t('cycles.pdf.checklist.recurring'),
        item.custom_amount && t('cycles.pdf.checklist.customAmount'),
        item.custom_dates && t('cycles.pdf.checklist.customDates'),
      );
      break;
    }
    case 'receivable':
    case 'payable':
      label = item.item_kind === 'receivable' ? say.paysMe(label) : say.iPay(label);
      details = notes(
        item.agreed_cents !== null &&
          t('cycles.pdf.checklist.agreed', { value: formatMoney(item.agreed_cents) }),
        item.deferred_cents !== 0 &&
          t('cycles.pdf.checklist.deferred', { value: formatMoney(item.deferred_cents) }),
        item.carried_in_cents !== 0 &&
          t('cycles.pdf.checklist.carriedIn', { value: formatMoney(item.carried_in_cents) }),
        item.forecast_in_cents !== 0 &&
          t('cycles.pdf.checklist.forecast', { value: formatMoney(item.forecast_in_cents) }),
      );
      break;
    case 'goal_contribution':
      details = [
        t('cycles.pdf.checklist.contribution'),
        t('cycles.pdf.checklist.planned', { value: formatMoney(item.planned_cents) }),
        t('cycles.pdf.checklist.deposited', { value: formatMoney(item.deposited_cents) }),
      ];
      break;
    case 'goal_withdrawal':
      details = [t('cycles.pdf.checklist.withdrawal')];
      break;
    case 'budget':
      details = [
        t('cycles.pdf.checklist.budget'),
        t('cycles.pdf.checklist.budgetSpent', {
          spent: formatMoney(item.spent_cents),
          limit: formatMoney(item.limit_cents),
        }),
      ];
      break;
  }
  return {
    mark,
    cells: [label, dateCell(item.due_date), cell(item.pending_cents), cell(item.amount_cents)],
    notes: notes(...stateNotes(state, mark, item.due_date, today), soFar, ...details),
  };
}

function checklist(context: Context): Section {
  const { data } = context;
  // Por data, com o que não vence no fim: no papel, "pendentes primeiro" atrapalharia a procura.
  const byDue = (a: ChecklistItem, b: ChecklistItem) =>
    (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') ||
    a.label.localeCompare(b.label, 'pt-BR');
  const side = (title: string, empty: string, items: ChecklistItem[], deferred: number): Group => {
    if (items.length === 0) return { title, blocks: [text(empty)] };
    const pending = sum(items, (i) => i.pending_cents);
    const amount = sum(items, (i) => i.amount_cents);
    const totals = [[t('cycles.pdf.total'), '', cell(pending), cell(amount)]];
    if (deferred !== 0) {
      totals.push(
        [t('cycles.pdf.checklist.deferredTotal'), '', '', cell(-deferred)],
        [t('cycles.pdf.checklist.incomesTotal'), '', cell(pending), cell(amount - deferred)],
      );
    }
    return {
      title,
      blocks: [
        table(
          [
            column(t('cycles.pdf.item'), 'text'),
            column(t('cycles.pdf.due'), 'date'),
            column(t('cycles.pdf.missing'), 'money'),
            column(t('cycles.pdf.amount'), 'money'),
          ],
          [...items].sort(byDue).map((item) => checklistRow(context, item)),
          totals,
        ),
      ],
    };
  };
  return {
    title: t('cycles.pdf.sections.checklist'),
    groups: [
      side(
        t('cycles.pdf.checklist.expenses'),
        t('cycles.pdf.empty.expenses'),
        data.checklist.expenses,
        0,
      ),
      side(
        t('cycles.pdf.checklist.incomes'),
        t('cycles.pdf.empty.incomes'),
        data.checklist.incomes,
        data.summary.deferred_income_cents,
      ),
    ],
  };
}

const statementState = ({ status }: Statement) =>
  t(`cycles.pdf.state.${status === 'partial' ? 'partialExpense' : status}`);

function statements({ data, today, dayOf }: Context): Section {
  const row = (s: Statement): Row => {
    return {
      mark: s.status,
      cells: [
        s.account_name,
        dateCell(s.closing_date),
        dateCell(s.due_date),
        cell(s.pending_cents),
        cell(s.amount_cents),
      ],
      notes: notes(
        ...stateNotes(statementState(s), s.status, s.due_date, today),
        s.settled_at !== null &&
          t('cycles.pdf.statements.paidOn', {
            value: formatMoney(s.settled_amount_cents ?? s.amount_cents),
            date: dayOf(s.settled_at),
          }),
        s.closed_on !== null &&
          t('cycles.pdf.statements.closedOn', { date: formatDate(s.closed_on) }),
        differenceText(statementDifference(s)),
        s.carried_in_cents !== 0 &&
          t('cycles.pdf.statements.carriedIn', { value: formatMoney(s.carried_in_cents) }),
        s.carried_out_cents !== 0 &&
          t('cycles.pdf.statements.carriedOut', { value: formatMoney(s.carried_out_cents) }),
        s.custom_dates && t('cycles.pdf.statements.customDates'),
        t('cycles.pdf.statements.count', { count: s.transactions_count }),
      ),
    };
  };
  const all = data.statements;
  return {
    title: t('cycles.pdf.sections.statements'),
    groups: only(
      all.length === 0
        ? text(t('cycles.pdf.empty.statements'))
        : table(
            [
              column(t('cycles.pdf.statements.card'), 'text'),
              column(t('cycles.pdf.statements.closing'), 'date'),
              column(t('cycles.pdf.due'), 'date'),
              column(t('cycles.pdf.missing'), 'money'),
              column(t('cycles.pdf.amount'), 'money'),
            ],
            all.map(row),
            [
              [
                t('cycles.pdf.total'),
                '',
                '',
                cell(sum(all, (s) => s.pending_cents)),
                cell(sum(all, (s) => s.amount_cents)),
              ],
            ],
          ),
    ),
  };
}

function transactionRow(context: Context, tx: Transaction, card: boolean): Row {
  const { dayOf } = context;
  const income = tx.type === 'income';
  const shown = income ? signedCell : cell;
  const withPerson =
    tx.is_settled && tx.settled_at === null && tx.counterparty_person_id !== null
      ? t('cycles.pdf.transactions.withPerson', {
          name: personName(context, tx.counterparty_person_id),
        })
      : null;
  // No cartão quem se paga é a fatura: a situação dela está no fim do grupo.
  const state =
    tx.settled_at !== null
      ? t(income ? 'cycles.pdf.transactions.receivedOn' : 'cycles.pdf.transactions.paidOn', {
          date: dayOf(tx.settled_at),
        })
      : (withPerson ??
        (card
          ? null
          : tx.is_settled
            ? t(income ? 'cycles.pdf.state.received' : 'cycles.pdf.state.paid')
            : t('cycles.pdf.state.open')));
  return {
    mark: tx.is_settled ? 'paid' : 'open',
    cells: [
      dateCell(tx.occurred_on),
      withInstallment(tx.description, tx.installment_number, tx.installments_count),
      categoryName(context, tx.category_id),
      shown(tx.my_amount_cents),
      shown(tx.amount_cents),
    ],
    notes: notes(
      !income && tx.amount_cents < 0 && t('cycles.pdf.transactions.refund'),
      tx.paid_by_person_id !== null &&
        t('cycles.pdf.transactions.paidBy', { name: personName(context, tx.paid_by_person_id) }),
      tx.counterparty_person_id !== null &&
        t(income ? 'cycles.pdf.transactions.from' : 'cycles.pdf.transactions.to', {
          name: personName(context, tx.counterparty_person_id),
        }),
      ...tx.shares.map((s) =>
        t('cycles.pdf.transactions.share', {
          name: s.person_name,
          value: formatMoney(s.amount_cents),
        }),
      ),
      tx.recurring_template_id !== null && t('cycles.pdf.checklist.recurring'),
      tx.custom_amount && t('cycles.pdf.checklist.customAmount'),
      tx.due_date !== null &&
        t(tx.custom_dates ? 'cycles.pdf.transactions.dueCustom' : 'cycles.pdf.transactions.due', {
          date: formatDate(tx.due_date),
        }),
      state,
      tx.notes,
    ),
  };
}

function accountBlocks(context: Context, group: AccountGroup): Block[] {
  const { data, say } = context;
  const { totals } = group;
  const card = group.account?.kind === 'credit_card';
  const statement = data.statements.find((s) => s.account_id === group.accountId);
  const rows = [...group.items]
    .sort(
      (a, b) =>
        a.occurred_on.localeCompare(b.occurred_on) || a.created_at.localeCompare(b.created_at),
    )
    .map((tx) => transactionRow(context, tx, card));
  const footer: string[][] = [];
  if (totals && group.items.some((tx) => tx.type === 'expense')) {
    footer.push([
      t('cycles.pdf.transactions.expenses'),
      '',
      '',
      cell(totals.my_expense_cents),
      cell(totals.expense_cents),
    ]);
  }
  if (totals && group.items.some((tx) => tx.type === 'income')) {
    footer.push([
      t('cycles.pdf.transactions.incomes'),
      '',
      '',
      signedCell(totals.my_income_cents),
      signedCell(totals.income_cents),
    ]);
  }
  const blocks: Block[] = [
    rows.length === 0
      ? text(t('cycles.pdf.empty.group'))
      : table(
          [
            column(t('cycles.pdf.date'), 'date'),
            column(t('cycles.pdf.transactions.description'), 'text'),
            column(t('cycles.pdf.category'), 'text'),
            column(say.myShare, 'money'),
            column(t('cycles.pdf.amount'), 'money'),
          ],
          rows,
          footer,
        ),
  ];
  if (statement) {
    const difference = statementDifference(statement);
    blocks.push({
      kind: 'reckoning',
      title: t('cycles.pdf.transactions.statementTitle'),
      rows: [
        {
          label: t('cycles.pdf.transactions.statementExpenses'),
          amount: formatMoney(statement.projected_cents - statement.carried_in_cents),
        },
        ...(statement.carried_in_cents === 0
          ? []
          : [
              {
                label: t('cycles.pdf.transactions.statementCarried'),
                amount: signed(statement.carried_in_cents),
              },
            ]),
        ...(difference === 0
          ? []
          : [
              {
                label: t('cycles.pdf.transactions.statementDifference'),
                amount: signed(difference),
              },
            ]),
      ],
      result: {
        label: t('cycles.pdf.transactions.statement'),
        note: statementState(statement),
        amount: formatMoney(statement.amount_cents),
      },
    });
  }
  return blocks;
}

function transactions(context: Context): Section {
  const { data, say } = context;
  const title = t('cycles.pdf.sections.transactions');
  const groups = groupTransactions(
    data.transactions,
    data.accounts,
    data.totals.by_account,
    // Uma fatura pode ter valor sem compra: o resto da anterior ou o que o banco cobrou.
    data.statements.filter((s) => s.amount_cents !== 0).map((s) => s.account_id),
  );
  if (groups.length === 0) return { title, groups: only(text(t('cycles.pdf.empty.transactions'))) };
  const { totals } = data;
  return {
    title,
    groups: [
      ...only(text(t('cycles.pdf.transactions.legend'))),
      ...groups.map((group) => {
        const name = accountName(context, group.accountId);
        return {
          title:
            group.account?.kind === 'credit_card'
              ? t('cycles.pdf.transactions.card', { name })
              : name,
          blocks: accountBlocks(context, group),
        };
      }),
      {
        title: t('cycles.pdf.transactions.all'),
        blocks: [
          table(
            [
              column(t('cycles.pdf.transactions.kind'), 'text'),
              column(t('cycles.pdf.transactions.count'), 'short'),
              column(say.myShare, 'money'),
              column(t('cycles.pdf.amount'), 'money'),
            ],
            (['expense', 'income'] as const).map((type) => {
              const income = type === 'income';
              const shown = income ? signedCell : cell;
              return {
                cells: [
                  t(
                    income ? 'cycles.pdf.transactions.incomes' : 'cycles.pdf.transactions.expenses',
                  ),
                  String(data.transactions.filter((tx) => tx.type === type).length),
                  shown(income ? totals.my_income_cents : totals.my_expense_cents),
                  shown(income ? totals.income_cents : totals.expense_cents),
                ],
              };
            }),
          ),
        ],
      },
    ],
  };
}

function installments(context: Context): Section {
  const { data, say } = context;
  const group = (type: 'expense' | 'income'): Group[] => {
    const { items, totals } = data.plans[type];
    if (items.length === 0) return [];
    const rows = [...items]
      .sort((a, b) => a.description.localeCompare(b.description, 'pt-BR'))
      .map((plan): Row => {
        const { status } = plan;
        const amount =
          status.current_number === 1
            ? (plan.first_installment_amount_cents ?? plan.installment_amount_cents)
            : plan.installment_amount_cents;
        return {
          cells: [
            plan.description,
            t('cycles.pdf.installments.numberValue', {
              number: status.current_number ?? 0,
              total: plan.installments_count,
            }),
            cell(status.my_installment_cents),
            cell(amount),
          ],
          notes: notes(
            plan.account_name,
            plan.counterparty_person_name !== null &&
              t(type === 'income' ? 'cycles.pdf.transactions.from' : 'cycles.pdf.transactions.to', {
                name: plan.counterparty_person_name,
              }),
            plan.due_day !== null && t('cycles.pdf.installments.dueDay', { day: plan.due_day }),
            categoryName(context, plan.category_id),
            ...plan.shares.map((s) =>
              t('cycles.pdf.transactions.share', {
                name: s.person_name,
                value: formatMoney(s.amount_cents),
              }),
            ),
            status.remaining === 0
              ? t('cycles.pdf.installments.last')
              : t('cycles.pdf.installments.remaining', { count: status.remaining }),
            status.remaining > 0 &&
              t('cycles.pdf.installments.until', { month: formatMonth(plan.last_reference_month) }),
            status.outstanding_cents !== 0 &&
              (status.outstanding_cents === status.my_outstanding_cents
                ? t('cycles.pdf.installments.outstanding', {
                    value: formatMoney(status.outstanding_cents),
                  })
                : t('cycles.pdf.installments.outstandingMine', {
                    value: formatMoney(status.outstanding_cents),
                    share: say.myShare.toLowerCase(),
                    mine: formatMoney(status.my_outstanding_cents),
                  })),
            plan.total_amount_cents !== null &&
              t('cycles.pdf.installments.purchase', {
                value: formatMoney(plan.total_amount_cents),
              }),
            plan.purchase_date !== null &&
              t('cycles.pdf.installments.purchasedOn', { date: formatDate(plan.purchase_date) }),
          ),
        };
      });
    return [
      {
        title: t(`cycles.pdf.installments.${type}`),
        blocks: [
          table(
            [
              column(t('cycles.pdf.installments.plan'), 'text'),
              column(t('cycles.pdf.installments.number'), 'short'),
              column(say.myShare, 'money'),
              column(t('cycles.pdf.amount'), 'money'),
            ],
            rows,
            [
              [
                t('cycles.pdf.total'),
                '',
                cell(totals.my_monthly_cents),
                cell(totals.monthly_cents),
              ],
              [
                t('cycles.pdf.installments.outstandingTotal'),
                '',
                cell(totals.my_outstanding_cents),
                cell(totals.outstanding_cents),
              ],
            ],
          ),
        ],
      },
    ];
  };
  const groups = [...group('expense'), ...group('income')];
  return {
    title: t('cycles.pdf.sections.installments'),
    groups: groups.length > 0 ? groups : only(text(t('cycles.pdf.empty.installments'))),
  };
}

function person(context: Context, row: CycleData['people'][number]): Group {
  const { data, say } = context;
  const { cycles, detail } = data.balances.get(row.person_id)!;
  const { name } = row;
  const cycle = { ...row, status: data.cycle.status };
  const linked = linkedCycles(cycles, data.cycle.id);
  const direction = (cents: number) => {
    const kind = balanceDirection(cents);
    if (kind === 'settled') return t('cycles.pdf.words.settled', { name });
    return kind === 'owes_me' ? say.owesMe(name) : say.iOwe(name);
  };

  const items = (title: string, list: LedgerItem[]): Block[] =>
    list.length === 0
      ? []
      : [
          table(
            [column(t('cycles.pdf.item'), 'text'), column(t('cycles.pdf.amount'), 'money')],
            list.map((item) => ({
              cells: [
                item.installment ? `${item.description}, ${item.installment}` : item.description,
                cell(item.cents),
              ],
              notes: notes(item.origin),
            })),
            // Com um item só, o total o repetiria.
            list.length > 1 ? [[t('cycles.pdf.total'), cell(sum(list, (item) => item.cents))]] : [],
            title,
          ),
        ];
  const words = {
    received: t('cycles.pdf.state.paid'),
    paid: t('cycles.pdf.state.paid'),
    myShare: (total: string) => `${say.myShare}, de ${total}`,
    paidInFull: t('cycles.pdf.transactions.paidBy', { name }),
  };
  const settlements = [...(detail?.settlements ?? [])].sort((a, b) =>
    a.settled_on.localeCompare(b.settled_on),
  );
  const carryovers = detail?.carryovers ?? [];

  const labels: Partial<Record<BalanceLineKind, string>> = {
    owed: say.paysMe(name),
    iOwe: say.iPay(name),
    settled: t('cycles.pdf.words.hasPaid', { name }),
    paidByMe: say.iHavePaid,
  };
  // A conta parte de quem deve, para o resultado sair positivo como na frase.
  const amount = cycleAmount(cycle);
  const sign = amount < 0 ? -1 : 1;
  const lines = cycleLines(cycle)
    .map(({ kind, cents }) => ({
      cents: cents * sign,
      label: labels[kind] ?? cycleLineLabel(kind, name, linked),
      note: kind === 'forecast' ? t('people.balanceLines.canChange') : undefined,
    }))
    .sort((a, b) => Number(a.cents < 0) - Number(b.cents < 0));
  const agreement = cycleAgreement(cycle);

  const blocks: Block[] = [
    ...(detail ? items(say.paysMe(name), theyPayItems(detail, words)) : []),
    ...(detail ? items(say.iPay(name), iPayItems(detail, words)) : []),
    ...(settlements.length === 0
      ? []
      : [
          table(
            [
              column(t('cycles.pdf.date'), 'date'),
              column(t('cycles.pdf.people.who'), 'text'),
              column(t('cycles.pdf.amount'), 'money'),
            ],
            settlements.map((s) => ({
              cells: [
                dateCell(s.settled_on),
                s.amount_cents > 0 ? say.paidMe(name) : say.iPaid(name),
                cell(Math.abs(s.amount_cents)),
              ],
              notes: notes(accountName(context, s.account_id), s.notes),
            })),
            [],
            t('cycles.pdf.people.settlements'),
          ),
        ]),
    ...(carryovers.length === 0
      ? []
      : [
          table(
            [column(t('cycles.pdf.item'), 'text'), column(t('cycles.pdf.amount'), 'money')],
            carryovers.map((c) => ({
              cells: [
                t(
                  c.direction === 'in'
                    ? 'cycles.pdf.people.carriedFrom'
                    : 'cycles.pdf.people.carriedTo',
                  { cycle: c.cycle.label },
                ),
                cell(Math.abs(c.amount_cents)),
              ],
              notes: [direction(c.amount_cents)],
            })),
            [],
            t('cycles.pdf.people.transfers'),
          ),
        ]),
    lines.length === 0 && agreement === null
      ? text(t('cycles.pdf.people.nothing'))
      : {
          kind: 'reckoning',
          title: t('cycles.pdf.people.reckoning'),
          rows: [
            ...lines.map(({ label, note, cents }) => ({ label, note, amount: signed(cents) })),
            ...(agreement
              ? [
                  {
                    label: t('people.agreement.label'),
                    note:
                      agreement.missing === null
                        ? undefined
                        : t('people.agreement.missing', { amount: formatMoney(agreement.missing) }),
                    amount: agreementText(agreement),
                  },
                ]
              : []),
          ],
          result: { label: direction(amount), amount: formatMoney(Math.abs(amount)) },
        },
  ];
  if (row.previous_balance_cents !== 0) {
    const value = `${direction(row.previous_balance_cents)} ${formatMoney(Math.abs(row.previous_balance_cents))}`;
    blocks.push(text(t('cycles.pdf.people.previous', { value })));
  }
  return { title: name, blocks };
}

function people(context: Context): Section {
  const rows = [...context.data.people].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return {
    title: t('cycles.pdf.sections.people'),
    groups:
      rows.length === 0
        ? only(text(t('cycles.pdf.empty.people')))
        : rows.map((row) => person(context, row)),
  };
}

function budgets({ data, say }: Context): Section {
  const title = t('cycles.pdf.sections.budgets');
  const { items, totals } = data.budgets;
  if (items.length === 0) return { title, groups: only(text(t('cycles.pdf.empty.budgets'))) };
  const limited = new Set(items.map((b) => b.category_id));
  const order = categoryTree(data.categories).map((c) => c.id);
  // O geral não tem categoria e vem primeiro.
  const place = (id: string | null) => {
    if (id === null) return -1;
    const index = order.indexOf(id);
    return index === -1 ? order.length : index;
  };
  const rows = [...items]
    .sort((a, b) => place(a.category_id) - place(b.category_id))
    .map((b): Row => {
      const child = b.parent_id !== null && limited.has(b.parent_id);
      const parent = data.categories.find((c) => c.id === b.parent_id);
      return {
        child,
        cells: [
          parent && !child ? `${parent.name}, ${b.name}` : b.name,
          cell(b.limit_cents),
          cell(b.spent_cents),
          cell(b.remaining_cents),
          percent(b.percent),
        ],
        notes: notes(
          b.category_id === null && t('cycles.pdf.budgets.general'),
          b.status !== 'ok' && t(`cycles.pdf.budgets.${b.status}`),
          b.is_override && t('cycles.pdf.budgets.override'),
          b.is_closed && t('cycles.pdf.budgets.closed'),
          b.reserved_cents !== 0 &&
            t('cycles.pdf.budgets.reserved', { value: formatMoney(b.reserved_cents) }),
        ),
      };
    });
  return {
    title,
    groups: only(
      text(say.spentHint),
      table(
        [
          column(t('cycles.pdf.category'), 'text'),
          column(t('cycles.pdf.budgets.limit'), 'money'),
          column(t('cycles.pdf.budgets.spent'), 'money'),
          column(t('cycles.pdf.budgets.remaining'), 'money'),
          column(t('cycles.pdf.budgets.percent'), 'short'),
        ],
        rows,
        [
          [
            t('cycles.pdf.total'),
            cell(totals.limit_cents),
            cell(totals.spent_cents),
            cell(totals.remaining_cents),
            '',
          ],
          [t('cycles.pdf.budgets.totalHint'), '', '', cell(totals.reserved_cents), ''],
        ],
      ),
    ),
  };
}

function goals({ data, badge }: Context): Section {
  const title = t('cycles.pdf.sections.goals');
  if (data.goals.length === 0) return { title, groups: only(text(t('cycles.pdf.empty.goals'))) };
  const closed = badge === 'closed';
  return {
    title,
    groups: data.goals.map((goal) => {
      const lines = [
        { label: t('cycles.pdf.goals.deposited'), cents: goal.deposited_cents },
        { label: t('cycles.pdf.goals.withdrawn'), cents: -goal.withdrawn_cents },
        { label: t('cycles.pdf.goals.adjusted'), cents: goal.adjusted_cents },
      ].filter(({ cents }) => cents !== 0);
      const pairs = [
        goal.planned_cents !== 0 && {
          label: t('cycles.pdf.goals.planned'),
          value: formatMoney(goal.planned_cents),
        },
        goal.pending_cents !== 0 && {
          label: t('cycles.pdf.goals.pending'),
          value: formatMoney(goal.pending_cents),
        },
        !closed && {
          label: t('cycles.pdf.goals.expected'),
          value: formatMoney(goal.expected_closing_cents),
        },
        goal.target_cents !== null && {
          label: t('cycles.pdf.goals.target'),
          value: goal.target_date
            ? t('cycles.pdf.goals.targetDate', {
                value: formatMoney(goal.target_cents),
                date: formatDate(goal.target_date),
              })
            : formatMoney(goal.target_cents),
        },
      ].filter((row) => row !== false);
      const blocks: Block[] = [];
      if (goal.movements.length > 0) {
        blocks.push(
          table(
            [
              column(t('cycles.pdf.date'), 'date'),
              column(t('cycles.pdf.goals.movement'), 'text'),
              column(t('cycles.pdf.amount'), 'money'),
            ],
            goal.movements.map((m) => ({
              cells: [
                dateCell(m.occurred_on),
                t(
                  m.kind === 'adjustment'
                    ? 'cycles.pdf.goals.adjustment'
                    : m.amount_cents < 0
                      ? 'cycles.pdf.goals.withdrawal'
                      : 'cycles.pdf.goals.deposit',
                ),
                signedCell(m.amount_cents),
              ],
              notes: notes(m.notes),
            })),
          ),
        );
      }
      blocks.push({
        kind: 'reckoning',
        rows: [
          { label: t('cycles.pdf.goals.opening'), amount: formatMoney(goal.opening_cents) },
          ...lines.map(({ label, cents }) => ({ label, amount: signed(cents) })),
        ],
        result: {
          label: t(closed ? 'cycles.pdf.goals.closing' : 'cycles.pdf.goals.closingSoFar'),
          amount: formatMoney(goal.closing_cents),
        },
      });
      if (pairs.length > 0) blocks.push({ kind: 'pairs', rows: pairs });
      return {
        title: goal.archived_at ? t('cycles.pdf.goals.archived', { name: goal.name }) : goal.name,
        blocks,
      };
    }),
  };
}

function categories({ data, say }: Context): Section {
  const title = t('cycles.pdf.sections.categories');
  const { items, reconciliation: r } = data.categoryTotals;
  const shares = categoryShares(items, 'total');
  interface Entry {
    item: CategoryTotal;
    share: number | null;
  }
  const branches = new Map<string | null, Entry[]>();
  items.forEach((item, index) => {
    const parent = data.categories.find((c) => c.id === item.category_id)?.parent_id;
    const root = parent ?? item.category_id;
    branches.set(root, [...(branches.get(root) ?? []), { item, share: shares[index]! }]);
  });
  const amountOf = (entries: Entry[]) => sum(entries, (e) => e.item.amount_cents);
  const mineOf = (entries: Entry[]) => sum(entries, (e) => e.item.my_amount_cents);
  const row = (name: string, entries: Entry[], child = false): Row => ({
    child,
    cells: [
      name,
      cell(mineOf(entries)),
      cell(amountOf(entries)),
      entries.every((e) => e.share === null) ? '' : percent(sum(entries, (e) => e.share ?? 0)),
    ],
  });
  const byAmount = (a: Entry[], b: Entry[]) => amountOf(b) - amountOf(a);
  const rows = [...branches.entries()]
    .sort(([, a], [, b]) => byAmount(a, b))
    .flatMap(([root, entries]) => {
      const alone = entries.length === 1 && entries[0]!.item.category_id === root;
      const name =
        data.categories.find((c) => c.id === root)?.name ??
        entries.find((e) => e.item.category_id === root)?.item.name ??
        t('cycles.pdf.unnamed');
      if (alone) return [row(name, entries)];
      return [
        row(name, entries),
        ...entries
          .map((entry) => [entry])
          .sort(byAmount)
          .map(([entry]) =>
            row(
              entry!.item.category_id === root
                ? t('cycles.pdf.categories.direct')
                : entry!.item.name,
              [entry!],
              true,
            ),
          ),
      ];
    });

  const parts = [
    {
      cents: r.people_cents,
      label: t('dashboard.categories.sum.people'),
    },
    {
      cents: r.statement_carried_in_cents,
      label: t('dashboard.categories.sum.statement'),
    },
    {
      cents: r.statement_adjustments_cents,
      label: t('dashboard.categories.sum.adjustments'),
      note: t('dashboard.categories.sum.adjustmentsHint'),
    },
    { cents: r.goal_contributions_cents, label: t('dashboard.categories.sum.goals') },
    { cents: r.budget_reserved_cents, label: t('dashboard.categories.reserved') },
  ].filter(({ cents }) => cents !== 0);
  const reckoning: Reckoning = {
    kind: 'reckoning',
    title: t('dashboard.categories.sum.title'),
    rows: [
      {
        label: t('dashboard.categories.sum.byCategory'),
        amount: formatMoney(r.expenses_cents),
      },
      ...parts.map(({ cents, ...rest }) => ({ ...rest, amount: signed(cents) })),
    ],
    result: {
      label: t('dashboard.categories.sum.result'),
      amount: formatMoney(r.total_expense_cents),
    },
  };
  return {
    title,
    groups: only(
      rows.length === 0
        ? text(t('cycles.pdf.empty.categories'))
        : table(
            [
              column(t('cycles.pdf.category'), 'text'),
              column(say.myShare, 'money'),
              column(t('cycles.pdf.amount'), 'money'),
              column(t('cycles.pdf.categories.percent'), 'short'),
            ],
            rows,
            [
              [
                t('cycles.pdf.total'),
                cell(sum(items, (i) => i.my_amount_cents)),
                cell(sum(items, (i) => i.amount_cents)),
                '',
              ],
            ],
          ),
      ...(rows.length === 0 && r.total_expense_cents === 0 ? [] : [reckoning]),
    ),
  };
}

export function cycleDocument(input: CycleDocumentInput): CycleDocument {
  const { now, timeZone } = input;
  const data = drawable(input.data);
  const { cycle, workspace } = data;
  const badge = cycleBadge(cycle, data.openCycle);
  const dayOf = (moment: string) => formatDate(todayIn(timeZone, new Date(moment)));
  const today = todayIn(timeZone, now);
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone: timeZone ?? undefined,
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);
  const issued = `${formatDate(today)}, ${time}`;
  const self = workspace.self_person_name;
  const viewerIsSelf = self === null || self === clean(input.viewerName, '');
  const context: Context = {
    data,
    badge,
    say: voices(viewerIsSelf ? null : self),
    today,
    dayOf,
  };
  const closedOn = cycle.closed_at ? dayOf(cycle.closed_at) : null;
  const explained = {
    now: issued,
    date: badge === 'closed' ? (closedOn ?? formatDate(cycle.end_date)) : formatDate(today),
  };

  return {
    title: t('cycles.pdf.title', { cycle: cycle.label }),
    cycle: cycle.label,
    period: t('cycles.pdf.period', {
      start: formatDate(cycle.start_date),
      end: formatDate(cycle.end_date),
    }),
    workspace: workspace.name,
    badge,
    status: t(`cycles.pdf.status.${badge}`),
    explanation: t(`cycles.pdf.explanation.${badge}`, explained),
    running: t(`cycles.pdf.running.${badge}`, explained),
    issued,
    info: [
      ...(viewerIsSelf ? [] : [{ label: t('cycles.pdf.info.pointOfView'), value: self }]),
      { label: t('cycles.pdf.info.created'), value: dayOf(cycle.created_at) },
      ...(closedOn ? [{ label: t('cycles.pdf.info.closed'), value: closedOn }] : []),
      ...(cycle.notes ? [{ label: t('cycles.pdf.info.notes'), value: cycle.notes }] : []),
    ],
    sections: [
      summary(context),
      checklist(context),
      statements(context),
      transactions(context),
      installments(context),
      people(context),
      budgets(context),
      goals(context),
      categories(context),
    ],
  };
}

/** `ciclo-dez-26-jan-27-fechado-2026-12-30.pdf`: a situação vai no nome, para o arquivo também ser claro. */
export function cycleFilename(document: { cycle: string; badge: CycleBadgeKind; today: string }) {
  const parts = [document.cycle, t(`cycles.badge.${document.badge}`), document.today];
  return `${[t('cycles.pdf.filename'), ...parts.map(slug).filter(Boolean)].join('-')}.pdf`;
}
