import type { AuditEvent, AuditTable } from '../types';

/** O que a pessoa escolhe em "Tipo": um assunto do app, que pode juntar várias tabelas do histórico. */
export const AUDIT_TYPES = {
  lancamentos: ['transactions', 'transaction_shares'],
  faturas: ['account_statements'],
  pessoas: ['settlements', 'person_cycle_agreements', 'balance_carryovers'],
  prestacoes: ['installment_plans', 'installment_plan_shares'],
  recorrentes: ['recurring_templates', 'recurring_template_shares'],
  ciclos: ['cycles', 'balance_carryovers'],
  orcamentos: ['budgets', 'budget_closures'],
  membros: ['workspace_members'],
  reservas: ['goals', 'goal_cycle_plans', 'goal_movements'],
  'pre-pagos': ['prepaid_cards', 'prepaid_movements', 'prepaid_card_shares'],
} as const satisfies Record<string, readonly AuditTable[]>;

export type AuditType = keyof typeof AUDIT_TYPES;
export const AUDIT_TYPE_KEYS = Object.keys(AUDIT_TYPES) as AuditType[];

export const AUDIT_SOURCES = ['app', 'agent', 'system'] as const;
export type AuditSource = AuditEvent['source'];

/** Filtros do histórico (FE-130), na URL com os nomes da API (BE-170); só `type` é da tela. */
export interface AuditFilters {
  user_id: string | null;
  source: AuditSource | null;
  type: AuditType | null;
  /** Um item só: é por onde chega o link do lançamento. */
  row_id: string | null;
  from: string | null;
  to: string | null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ISO_DAY = /^(19|20)\d{2}-\d{2}-\d{2}$/;
const match = (pattern: RegExp, value: string | null) =>
  value !== null && pattern.test(value) ? value : null;

/** Lê a URL. O que não vale é ignorado, em vez de virar um erro da API. */
export function readAuditFilters(params: URLSearchParams): AuditFilters {
  return {
    user_id: match(UUID, params.get('user_id')),
    source: AUDIT_SOURCES.find((s) => s === params.get('source')) ?? null,
    type: AUDIT_TYPE_KEYS.find((k) => k === params.get('type')) ?? null,
    row_id: match(UUID, params.get('row_id')),
    from: match(ISO_DAY, params.get('from')),
    to: match(ISO_DAY, params.get('to')),
  };
}

export function writeAuditFilter<K extends keyof AuditFilters>(
  params: URLSearchParams,
  key: K,
  value: AuditFilters[K],
): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value === null) next.delete(key);
  else next.set(key, value);
  return next;
}

/** Os filtros da barra. O item fica: quem o tira é "Ver o histórico inteiro". */
const BAR = ['user_id', 'source', 'type', 'from', 'to'] as const;

export function clearAuditFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of BAR) next.delete(key);
  return next;
}

export const activeAuditFilters = (filters: AuditFilters) =>
  BAR.filter((key) => filters[key] !== null).length;

export const invalidAuditPeriod = ({ from, to }: AuditFilters) =>
  from !== null && to !== null && from > to;

/** Os parâmetros da API: só os filtros ativos. */
export function toAuditQuery({ type, ...filters }: AuditFilters) {
  return {
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== null)),
    ...(type ? { table: [...AUDIT_TYPES[type]] } : {}),
  };
}

/** O histórico de um item só, para os links das outras telas. */
export const itemHistoryPath = (id: string) =>
  `/configuracoes/historico?row_id=${encodeURIComponent(id)}`;
