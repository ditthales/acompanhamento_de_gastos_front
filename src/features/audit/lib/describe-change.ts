import { t, type MessageKey } from '@/i18n/pt-BR';
import { formatDate, formatMonth, todayIn } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { AuditChange, AuditEvent, AuditTable } from '../types';

/** Nome atual de cada id que aparece no histórico; sem ele, o texto diz "uma conta", "outro ciclo"… */
export interface Names {
  person: (id: string) => string | undefined;
  account: (id: string) => string | undefined;
  category: (id: string) => string | undefined;
  cycle: (id: string) => string | undefined;
  rule: (id: string) => string | undefined;
}

export interface Context {
  names: Names;
  /** Fuso da pessoa, para os horários virarem dias. */
  timeZone?: string | null;
}

/** Um valor de antes e o de depois. Os dois nulos: o campo mudou, mas o valor não diz nada (a cor). */
export interface FieldChange {
  label: string;
  before: string | null;
  after: string | null;
}

/** Uma alteração em palavras, sem quem fez: "mudou Mercado". */
export interface Described {
  text: string;
  /** O pedaço de `text` que diz qual é o item. */
  subject: string;
  /** O valor que conta a história sozinho, ao lado do texto. */
  headline: FieldChange | null;
  /** Os outros campos. */
  fields: FieldChange[];
  /** Numa alteração, os campos são a notícia; ao criar ou excluir, são detalhe. */
  edited: boolean;
}

export interface DescribedEvent {
  who: string;
  origin: string;
  /** O que a pessoa fez. */
  lead: Described;
  /** O resto, resumido: "3 transferências". */
  summary: string | null;
  others: Described[];
}

type Row = Record<string, unknown>;
type Format =
  | 'money'
  | 'date'
  | 'month'
  | 'stamp'
  | 'text'
  | 'type'
  | 'status'
  | 'role'
  | 'unreadable'
  | keyof Names;

/**
 * Campo → nome em português e formato, na ordem em que aparecem. Campo fora daqui (ids internos,
 * marcas do sistema, coluna nova do backend) não aparece no texto.
 */
const FIELDS = {
  description: 'text',
  name: 'text',
  label: 'text',
  role: 'role',
  type: 'type',
  status: 'status',
  amount_cents: 'money',
  planned_cents: 'money',
  target_cents: 'money',
  initial_balance_cents: 'money',
  bank_balance_cents: 'money',
  monthly_contribution_cents: 'money',
  installment_amount_cents: 'money',
  installments_count: 'text',
  first_installment_amount_cents: 'money',
  topup_cents: 'money',
  topup_day: 'text',
  total_amount_cents: 'money',
  settled_amount_cents: 'money',
  closed_amount_cents: 'money',
  category_id: 'category',
  account_id: 'account',
  person_id: 'person',
  counterparty_person_id: 'person',
  paid_by_person_id: 'person',
  split_rule_id: 'rule',
  cycle_id: 'cycle',
  installment_number: 'text',
  occurred_on: 'date',
  settled_on: 'date',
  purchase_date: 'date',
  closing_date: 'date',
  closed_on: 'date',
  due_date: 'date',
  settled_at: 'stamp',
  due_day: 'text',
  day_of_month: 'text',
  reference_month: 'month',
  start_date: 'date',
  end_date: 'date',
  first_reference_month: 'month',
  starts_on_month: 'month',
  ends_on_month: 'month',
  target_date: 'date',
  color: 'unreadable',
  notes: 'text',
} as const satisfies Record<string, Format>;

type Field = keyof typeof FIELDS;
const FIELD_KEYS = Object.keys(FIELDS) as Field[];

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isNumber = (value: unknown): value is number => typeof value === 'number';

const nameOf = (kind: keyof Names, value: unknown, { names }: Context): string =>
  (isText(value) ? names[kind](value) : undefined) ?? t(`audit.someone.${kind}`);

function formatValue(field: Field, value: unknown, context: Context): string {
  if (value === '' || (typeof value !== 'string' && typeof value !== 'number')) {
    return t('audit.empty');
  }
  const format = FIELDS[field];
  switch (format) {
    case 'money':
      return formatMoney(Number(value));
    case 'date':
      return formatDate(String(value));
    case 'month':
      return formatMonth(String(value));
    case 'stamp':
      return formatDate(todayIn(context.timeZone, new Date(value)));
    case 'type':
      return t(value === 'income' ? 'audit.types.income' : 'audit.types.expense');
    case 'status':
      return value === 'open' || value === 'closed' || value === 'planned'
        ? t(`audit.status.${value}`)
        : t('audit.empty');
    case 'role':
      return value === 'owner' || value === 'editor' || value === 'viewer'
        ? t(`settings.workspace.roles.${value}`)
        : t('audit.empty');
    case 'text':
      return String(value);
    case 'unreadable':
      return '';
    default:
      return nameOf(format, value, context);
  }
}

/** Os campos que mudaram (ou os preenchidos, ao criar e excluir), menos os que o texto já diz. */
function describeFields(
  { before, after }: Pick<AuditChange, 'before' | 'after'>,
  context: Context,
  said: readonly string[] = [],
): FieldChange[] {
  const value = (row: Row | null, field: Field) =>
    row === null || FIELDS[field] === 'unreadable' ? null : formatValue(field, row[field], context);
  return FIELD_KEYS.filter(
    (field) => !said.includes(field) && (field in (after ?? {}) || field in (before ?? {})),
  ).map((field) => ({
    label: t(`audit.fields.${field}`),
    before: value(before, field),
    after: value(after, field),
  }));
}

/** O nome de cada texto de `audit.changes`. */
type Phrase =
  Extract<MessageKey, `audit.changes.${string}`> extends `audit.changes.${infer K}` ? K : never;

interface Wording {
  phrase: Phrase;
  /** Campos que o texto ou o valor ao lado já dizem. */
  said?: Field[];
  headline?: string | null;
}

/** Virou não nulo (`true`), voltou a nulo (`false`) ou não mudou (`null`): exclusão, pagamento… */
function turnedOn({ action, before, after }: AuditChange, field: string): boolean | null {
  if (action !== 'UPDATE' || !(field in (after ?? {}))) return null;
  const [was, is] = [before?.[field] ?? null, after?.[field] ?? null];
  if ((was === null) === (is === null)) return null;
  return is !== null;
}

const money = (value: unknown) => (isNumber(value) ? formatMoney(Math.abs(value)) : null);

/** O tipo do movimento do pré-pago → a parte do nome da frase. */
const PREPAID_KINDS: Partial<Record<string, 'Opening' | 'Topup' | 'Spend' | 'Adjustment'>> = {
  opening: 'Opening',
  topup: 'Topup',
  spend: 'Spend',
  adjustment: 'Adjustment',
};

/** Que frase conta a alteração. Uma função por tabela; a que não está aqui cai no texto genérico. */
const WORDING: Record<
  Exclude<
    AuditTable,
    'transaction_shares' | 'installment_plan_shares' | 'recurring_template_shares'
  >,
  (change: AuditChange, row: Row, actorId: string | undefined) => Wording
> = {
  transactions(change, row) {
    const income = change.item.type === 'income';
    const said: Field[] = ['description', 'type', 'amount_cents'];
    // Estorno é negativo: o sinal faz parte do valor.
    const headline = isNumber(row.amount_cents) ? formatMoney(row.amount_cents) : null;
    if (change.action === 'INSERT') {
      return { phrase: income ? 'transactionIncome' : 'transactionExpense', said, headline };
    }
    if (change.action === 'DELETE') return { phrase: 'deleted', said, headline };
    const deleted = turnedOn(change, 'deleted_at');
    if (deleted !== null) return { phrase: deleted ? 'deleted' : 'transactionRestored' };
    const settled = turnedOn(change, 'settled_at');
    // Com outro campo junto, a data do pagamento é só mais uma linha.
    if (settled !== null && FIELD_KEYS.filter((f) => f in change.after!).length === 1) {
      const phrase = !settled
        ? 'transactionPending'
        : income
          ? 'transactionReceived'
          : 'transactionPaid';
      return { phrase, said: ['settled_at'] };
    }
    return { phrase: 'edited' };
  },
  cycles(change, row) {
    if (change.action === 'INSERT') return { phrase: 'cycleCreated', said: ['label', 'status'] };
    if (change.action === 'DELETE') return { phrase: 'cycleDeleted', said: ['label', 'status'] };
    const said: Field[] = ['status'];
    if (row.status === 'closed') return { phrase: 'cycleClosed', said };
    if (row.status === 'open') return { phrase: 'cycleOpened', said };
    if (row.status === 'planned') return { phrase: 'cycleReopened', said };
    if ('bank_balance_cents' in row) return { phrase: 'bankBalanceEdited' };
    return { phrase: 'cycleEdited' };
  },
  account_statements(change, row) {
    const said: Field[] = ['account_id', 'cycle_id'];
    if (change.action === 'INSERT') return { phrase: 'statementCreated', said };
    if (change.action === 'DELETE') return { phrase: 'statementDeleted', said };
    const settled = turnedOn(change, 'settled_at');
    if (settled === null) {
      const closed = turnedOn(change, 'closed_on');
      if (closed !== null) {
        return {
          phrase: closed ? 'statementClosed' : 'statementReopened',
          said: ['closed_amount_cents'],
          headline: money((closed ? row : change.before)?.closed_amount_cents),
        };
      }
      const corrected = 'closed_on' in row || 'closed_amount_cents' in row;
      return { phrase: corrected ? 'statementCloseEdited' : 'statementEdited' };
    }
    return {
      phrase: settled ? 'statementPaid' : 'statementUnpaid',
      said: ['settled_at', 'settled_amount_cents'],
      headline: money((settled ? row : change.before)?.settled_amount_cents),
    };
  },
  settlements({ action }, row) {
    if (action === 'UPDATE') return { phrase: 'settlementEdited' };
    const paidMe = Number(row.amount_cents) > 0;
    const phrase =
      action === 'INSERT'
        ? paidMe
          ? 'settlementFrom'
          : 'settlementTo'
        : paidMe
          ? 'settlementFromDeleted'
          : 'settlementToDeleted';
    return {
      phrase,
      said: ['person_id', 'cycle_id', 'amount_cents'],
      headline: money(row.amount_cents),
    };
  },
  balance_carryovers({ action, item }, row) {
    const card = isText(item.account_id);
    if (action === 'UPDATE') return { phrase: card ? 'cardCarryEdited' : 'personCarryEdited' };
    const phrase =
      action === 'INSERT'
        ? card
          ? 'cardCarried'
          : 'personCarried'
        : card
          ? 'cardCarryUndone'
          : 'personCarryUndone';
    return {
      phrase,
      said: ['person_id', 'account_id', 'amount_cents'],
      headline: money(row.amount_cents),
    };
  },
  person_cycle_agreements({ action }, row) {
    if (action === 'UPDATE') return { phrase: 'agreementEdited' };
    return {
      phrase: action === 'INSERT' ? 'agreementCreated' : 'agreementDeleted',
      said: ['person_id', 'cycle_id', 'amount_cents'],
      headline: money(row.amount_cents),
    };
  },
  installment_plans(change, row) {
    if (change.action !== 'UPDATE') {
      return {
        phrase: change.action === 'INSERT' ? 'planCreated' : 'planDeleted',
        said: ['description', 'type', 'installment_amount_cents', 'installments_count'],
        headline: t('audit.installments', {
          count: Number(row.installments_count),
          amount: money(row.installment_amount_cents) ?? t('audit.empty'),
        }),
      };
    }
    if (turnedOn(change, 'deleted_at')) return { phrase: 'planDeleted' };
    if (turnedOn(change, 'cancelled_at')) return { phrase: 'planEnded' };
    return { phrase: 'planEdited' };
  },
  recurring_templates(change, row) {
    if (change.action !== 'UPDATE') {
      return {
        phrase: change.action === 'INSERT' ? 'recurringCreated' : 'recurringDeleted',
        said: ['description', 'type', 'amount_cents'],
        headline: money(row.amount_cents),
      };
    }
    const archived = turnedOn(change, 'archived_at');
    if (archived === null) return { phrase: 'recurringEdited' };
    return { phrase: archived ? 'recurringArchived' : 'recurringRestored' };
  },
  budgets({ action, item }, row) {
    const own = isText(item.cycle_id);
    if (action === 'UPDATE') return { phrase: own ? 'cycleBudgetEdited' : 'budgetEdited' };
    const phrase =
      action === 'INSERT'
        ? own
          ? 'cycleBudgetCreated'
          : 'budgetCreated'
        : own
          ? 'cycleBudgetDeleted'
          : 'budgetDeleted';
    return {
      phrase,
      said: ['category_id', 'cycle_id', 'amount_cents'],
      headline: money(row.amount_cents),
    };
  },
  budget_closures: ({ action }) => ({
    phrase: action === 'DELETE' ? 'budgetReopened' : 'budgetClosed',
    said: ['category_id', 'cycle_id'],
  }),
  goals(change, row) {
    if (change.action !== 'UPDATE') {
      return {
        phrase: change.action === 'INSERT' ? 'goalCreated' : 'goalDeleted',
        said: ['name', 'target_cents'],
        headline: money(row.target_cents),
      };
    }
    const archived = turnedOn(change, 'archived_at');
    if (archived === null) return { phrase: 'goalEdited' };
    return { phrase: archived ? 'goalArchived' : 'goalRestored' };
  },
  goal_cycle_plans({ action }, row) {
    if (action === 'UPDATE') return { phrase: 'goalPlanEdited' };
    return {
      phrase: action === 'INSERT' ? 'goalPlanCreated' : 'goalPlanDeleted',
      said: ['cycle_id', 'planned_cents'],
      headline: money(row.planned_cents),
    };
  },
  goal_movements({ action }, row) {
    if (action === 'UPDATE') return { phrase: 'movementEdited' };
    if (row.kind === 'adjustment') {
      return {
        phrase: action === 'INSERT' ? 'goalAdjusted' : 'goalAdjustmentDeleted',
        said: ['amount_cents'],
        headline: formatMoney(Number(row.amount_cents), { sign: 'always' }),
      };
    }
    const deposit = Number(row.amount_cents) > 0;
    const phrase =
      action === 'INSERT'
        ? deposit
          ? 'deposit'
          : 'withdrawal'
        : deposit
          ? 'depositDeleted'
          : 'withdrawalDeleted';
    return { phrase, said: ['amount_cents'], headline: money(row.amount_cents) };
  },
  prepaid_cards(change) {
    if (change.action === 'INSERT') return { phrase: 'prepaidCreated', said: ['name'] };
    if (change.action === 'DELETE') return { phrase: 'prepaidDeleted', said: ['name'] };
    const archived = turnedOn(change, 'archived_at');
    if (archived === null) return { phrase: 'prepaidEdited' };
    return { phrase: archived ? 'prepaidArchived' : 'prepaidRestored' };
  },
  prepaid_movements({ action, item }, row) {
    const kind = PREPAID_KINDS[String(item.kind)] ?? 'Adjustment';
    if (action === 'UPDATE') return { phrase: `prepaid${kind}Edited` };
    const cents = Number(row.amount_cents);
    return {
      phrase: action === 'INSERT' ? `prepaid${kind}` : `prepaid${kind}Deleted`,
      said: ['amount_cents'],
      // Conferir pode achar para mais ou para menos, e aí o sinal importa. Sem diferença, não há valor.
      headline: kind === 'Adjustment' ? (cents ? formatMoney(cents) : null) : money(cents),
    };
  },
  prepaid_card_shares({ action }, row) {
    if (action === 'INSERT') return { phrase: 'prepaidShared' };
    if (action === 'DELETE') return { phrase: 'prepaidUnshared' };
    return { phrase: row.show_movements ? 'prepaidMovementsShown' : 'prepaidMovementsHidden' };
  },
  // Quem entra aceitou o próprio convite; quem sai, saiu ou foi tirado pelo dono (BE-181).
  workspace_members({ action, item }, _row, actorId) {
    if (action === 'INSERT') return { phrase: 'memberJoined', said: ['name'] };
    if (action === 'UPDATE') return { phrase: 'memberRoleEdited', said: ['name'] };
    const left = item.user_id === actorId;
    return { phrase: left ? 'memberLeft' : 'memberRemoved', said: ['name', 'role'] };
  },
};

/** De onde vem o nome do item, nas tabelas que só têm ids. */
function subjectOf({ table, item }: AuditChange, context: Context): string {
  if ((table === 'budgets' || table === 'budget_closures') && item.category_id === null) {
    return t('budgets.general.name');
  }
  // A frase fala do cartão; a descrição do gasto fica nos detalhes.
  if (table === 'prepaid_movements' && isText(item.name)) return item.name;
  if (isText(item.description)) return item.description;
  if (isText(item.name)) return item.name;
  if (isText(item.label)) return item.label;
  if (isText(item.person_id)) return nameOf('person', item.person_id, context);
  if (isText(item.account_id)) return nameOf('account', item.account_id, context);
  if (isText(item.category_id)) return nameOf('category', item.category_id, context);
  return t('audit.someone.item');
}

/** As partes de cada pessoa, junto do item dividido. */
const SHARES_OF = {
  transaction_shares: 'transactions',
  installment_plan_shares: 'installment_plans',
  recurring_template_shares: 'recurring_templates',
} as const satisfies Partial<Record<AuditTable, AuditTable>>;

const isShare = (table: string): table is keyof typeof SHARES_OF => Object.hasOwn(SHARES_OF, table);

const shareFields = (shares: readonly AuditChange[], context: Context): FieldChange[] =>
  shares.map(({ item, before, after }) => ({
    label: t('audit.share', { name: nameOf('person', item.person_id, context) }),
    before: before && formatValue('amount_cents', before.amount_cents, context),
    after: after && formatValue('amount_cents', after.amount_cents, context),
  }));

function describe(
  change: AuditChange,
  shares: readonly AuditChange[],
  context: Context,
  actorId: string | undefined,
): Described {
  const subject = subjectOf(change, context);
  const edited = change.action === 'UPDATE';
  if (isShare(change.table)) {
    // Só a divisão mudou: o item em si não veio no evento.
    const parts = shareFields(shares, context).map((part) => ({
      ...part,
      before: part.before ?? t('audit.empty'),
      after: part.after ?? t('audit.empty'),
    }));
    return withHeadline(t('audit.changes.split', { name: subject }), subject, parts, true);
  }
  // Uma tabela que o backend passou a guardar e esta versão do app ainda não conhece.
  const wordingOf = Object.hasOwn(WORDING, change.table) ? WORDING[change.table] : undefined;
  if (!wordingOf) {
    return {
      text: t('audit.changes.unknown'),
      subject: '',
      headline: null,
      fields: [],
      edited: false,
    };
  }
  const { phrase, said, headline } = wordingOf(
    change,
    change.after ?? change.before ?? {},
    actorId,
  );
  const { item } = change;
  const text = t(`audit.changes.${phrase}`, {
    name: subject,
    person: nameOf('person', item.person_id, context),
    cycle: nameOf('cycle', item.cycle_id, context),
    from: nameOf('cycle', item.from_cycle_id, context),
    to: nameOf('cycle', item.to_cycle_id, context),
  });
  const fields = [
    ...describeFields(change, context, said),
    ...shareFields(shares, context).map((part) =>
      // Numa alteração, a parte que entrou ou saiu tem os dois lados, como os outros campos.
      edited
        ? {
            ...part,
            before: part.before ?? t('audit.empty'),
            after: part.after ?? t('audit.empty'),
          }
        : part,
    ),
  ];
  if (headline) {
    const value = { label: '', before: null, after: headline };
    return { text, subject, headline: value, fields, edited };
  }
  return withHeadline(text, subject, fields, edited);
}

/** Um campo só cabe ao lado do texto: "mudou Mercado: R$ 48,90 → R$ 84,90". */
const withHeadline = (
  text: string,
  subject: string,
  fields: FieldChange[],
  edited: boolean,
): Described =>
  edited && fields.length === 1
    ? { text, subject, headline: fields[0]!, fields: [], edited }
    : { text, subject, headline: null, fields, edited };

/** O que a pessoa fez vem antes do que aconteceu por causa disso. */
const PRIORITY: readonly AuditTable[] = [
  'workspace_members',
  'cycles',
  'installment_plans',
  'recurring_templates',
  'goals',
  'prepaid_cards',
  'settlements',
  'goal_movements',
  'prepaid_movements',
  'prepaid_card_shares',
  'account_statements',
  'person_cycle_agreements',
  'transactions',
  'budgets',
  'budget_closures',
  'transaction_shares',
  'installment_plan_shares',
  'recurring_template_shares',
  'goal_cycle_plans',
  'balance_carryovers',
];

function rank({ table, after }: AuditChange): number {
  const index = PRIORITY.indexOf(table);
  // Tornar um ciclo o atual fecha o anterior: a notícia é o que abriu.
  const opened = table === 'cycles' && after?.status === 'open';
  return index === -1 ? PRIORITY.length : opened ? -1 : index;
}

/**
 * O backend troca algumas linhas apagando e criando de novo (o planejado das reservas, o que passa de
 * um ciclo para o outro). Para quem lê, isso é uma alteração, ou nada, quando o valor é o mesmo.
 */
function mergeReplaced(changes: readonly AuditChange[]): AuditChange[] {
  const result: AuditChange[] = [];
  const replaceable: readonly string[] = ['goal_cycle_plans', 'balance_carryovers'];
  const key = ({ table, item }: AuditChange) =>
    [table, ...Object.keys(item).sort()].map((k) => `${k}=${String(item[k])}`).join('&');
  for (const change of changes) {
    const index =
      change.action === 'INSERT' && replaceable.includes(change.table)
        ? result.findIndex((c) => c.action === 'DELETE' && key(c) === key(change))
        : -1;
    const removed = result[index];
    if (!removed) {
      result.push(change);
      continue;
    }
    const field = change.table === 'goal_cycle_plans' ? 'planned_cents' : 'amount_cents';
    const [before, after] = [removed.before?.[field], change.after?.[field]];
    if (before === after) result.splice(index, 1);
    else {
      result[index] = {
        ...change,
        action: 'UPDATE',
        before: { [field]: before },
        after: { [field]: after },
      };
    }
  }
  return result.length > 0 ? result : [...changes];
}

/** "10 lançamentos, 2 faturas e 1 transferência", na ordem do que importa mais. */
function summarize(changes: readonly AuditChange[]): string | null {
  const counts = new Map<string, number>();
  for (const { table } of changes) {
    const noun = isShare(table)
      ? SHARES_OF[table]
      : Object.hasOwn(WORDING, table)
        ? table
        : 'unknown';
    counts.set(noun, (counts.get(noun) ?? 0) + 1);
  }
  const parts = [...counts].map(([noun, count]) =>
    t(`audit.counts.${noun as keyof typeof WORDING | 'unknown'}.${count === 1 ? 'one' : 'other'}`, {
      count,
    }),
  );
  return parts.length === 0
    ? null
    : new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(parts);
}

/**
 * O que uma requisição mudou, em português (FE-130). A alteração principal vira a frase; o resto dela
 * é contado e fica nos detalhes.
 */
export function describeChange(event: AuditEvent, context: Context): DescribedEvent {
  const shares = new Map<string, AuditChange[]>();
  const heads: AuditChange[] = [];
  const changes = mergeReplaced(event.changes);
  const items = new Set(changes.map(({ table, row_id }) => `${table}:${row_id}`));
  for (const change of changes) {
    if (!isShare(change.table)) {
      heads.push(change);
      continue;
    }
    // As partes ficam com o item delas. Sem ele no evento, a primeira parte fala por todas.
    const owner = `${SHARES_OF[change.table]}:${change.row_id}`;
    const parts = shares.get(owner);
    if (parts) parts.push(change);
    else {
      shares.set(owner, [change]);
      if (!items.has(owner)) heads.push(change);
    }
  }
  heads.sort((a, b) => rank(a) - rank(b));

  const sharesOf = ({ table, row_id }: AuditChange) =>
    shares.get(`${isShare(table) ? SHARES_OF[table] : table}:${row_id}`) ?? [];
  const [lead, ...others] = heads.map((change, index) => {
    const described = describe(change, sharesOf(change), context, event.user?.id);
    // As parcelas têm todas o mesmo nome: nos detalhes, é o ciclo que diz qual é qual.
    if (index === 0 || change.table !== 'transactions') return described;
    const cycle = nameOf('cycle', change.item.cycle_id, context);
    return { ...described, text: t('audit.inCycle', { text: described.text, cycle }) };
  });
  return {
    who: event.user
      ? (event.user.name ?? t('audit.deletedUser'))
      : t(event.source === 'agent' ? 'audit.someAgent' : 'audit.system'),
    origin:
      event.source === 'agent' && event.agent?.name
        ? t('audit.origins.agentNamed', { name: event.agent.name })
        : t(`audit.origins.${event.source}`),
    lead: lead!,
    summary: summarize(heads.slice(1)),
    others,
  };
}

/** Os ciclos citados nas próprias alterações: dão nome aos que já foram excluídos. */
export function cycleLabelsIn(events: readonly AuditEvent[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const { changes } of events) {
    for (const { table, row_id, item } of changes) {
      if (table === 'cycles' && isText(item.label)) labels.set(row_id, item.label);
    }
  }
  return labels;
}
