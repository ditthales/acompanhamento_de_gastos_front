import type { TransactionType } from '../types';

/**
 * Filtros da lista de lançamentos (FE-050), lidos e gravados na URL com os mesmos nomes da API
 * (BE-070), para o link ser compartilhável e sobreviver ao recarregar. `view` só existe na tela.
 */
export interface TransactionFilters {
  account_id: string[];
  category_id: string[];
  type: TransactionType | null;
  person_id: string | null;
  installments: 'only' | 'exclude' | null;
  /** Só os gastos que contam no orçamento geral (BE-217). */
  budget: 'general' | null;
  pending_only: boolean;
  q: string;
  /** Período da compra (`YYYY-MM-DD`), só na busca do histórico (FE-120). */
  from?: string | null;
  to?: string | null;
}

export type TransactionView = 'conta' | 'lista';

const TYPES = ['expense', 'income'] as const;
const INSTALLMENTS = ['only', 'exclude'] as const;
const BUDGETS = ['general'] as const;

const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null =>
  values.includes(value as T) ? (value as T) : null;

export function readFilters(params: URLSearchParams): TransactionFilters {
  return {
    account_id: params.getAll('account_id'),
    category_id: params.getAll('category_id'),
    type: oneOf(TYPES, params.get('type')),
    person_id: params.get('person_id') || null,
    installments: oneOf(INSTALLMENTS, params.get('installments')),
    budget: oneOf(BUDGETS, params.get('budget')),
    pending_only: params.get('pending_only') === 'true',
    q: params.get('q')?.trim() ?? '',
  };
}

const ISO_DAY = /^(19|20)\d{2}-\d{2}-\d{2}$/;
const day = (value: string | null) => (value && ISO_DAY.test(value) ? value : null);

/** Os filtros de `/busca` (FE-120): os da lista, com período e sem parcelas, orçamento nem pendentes. */
export function readSearchFilters(params: URLSearchParams): TransactionFilters {
  return {
    ...readFilters(params),
    installments: null,
    budget: null,
    pending_only: false,
    from: day(params.get('from')),
    to: day(params.get('to')),
  };
}

/** A busca no histórico começa com 2 letras. */
export const SEARCH_MIN_LENGTH = 2;

/** Pronto para consultar: texto com 2 letras ou mais e período na ordem certa. */
export const canSearch = (f: TransactionFilters) =>
  f.q.length >= SEARCH_MIN_LENGTH && !invalidPeriod(f);

export const invalidPeriod = (f: TransactionFilters) => Boolean(f.from && f.to && f.from > f.to);

export function readView(params: URLSearchParams): TransactionView {
  return params.get('view') === 'lista' ? 'lista' : 'conta';
}

/** `?share=mine`: os totais mostram só a minha parte, como nos gráficos do painel. */
export const readShare = (params: URLSearchParams): 'total' | 'mine' =>
  params.get('share') === 'mine' ? 'mine' : 'total';

/** Grava um filtro na URL; valor vazio (ou `false`) sai dela. Os outros parâmetros ficam. */
export function writeFilter<K extends keyof TransactionFilters>(
  params: URLSearchParams,
  key: K,
  value: TransactionFilters[K],
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete(key);
  if (Array.isArray(value)) value.forEach((v) => next.append(key, v));
  else if (value === true) next.set(key, 'true');
  else if (typeof value === 'string' && value.trim() !== '') next.set(key, value.trim());
  return next;
}

/** Tira todos os filtros, mantendo a visão e o resto da URL. */
export function clearFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of FILTER_KEYS) next.delete(key);
  return next;
}

const FILTER_KEYS = [
  'account_id',
  'category_id',
  'type',
  'person_id',
  'installments',
  'budget',
  'pending_only',
  'q',
  'from',
  'to',
] as const satisfies readonly (keyof TransactionFilters)[];

/** Quantos filtros, além da busca, estão ligados (o número no botão "Filtros" do celular). */
export const activeCount = (f: TransactionFilters) =>
  [
    f.account_id.length > 0,
    f.category_id.length > 0,
    f.type !== null,
    f.person_id !== null,
    f.installments !== null,
    f.budget !== null,
    f.pending_only,
    Boolean(f.from),
    Boolean(f.to),
  ].filter(Boolean).length;

export const hasFilters = (f: TransactionFilters) => activeCount(f) > 0 || f.q !== '';

/** Sem filtro que esconda parte das compras de uma conta: o total do grupo é o da conta inteira. */
export const showsWholeAccounts = (f: TransactionFilters) => !hasFilters({ ...f, account_id: [] });

/** Os parâmetros da API: só os filtros ativos (o cliente HTTP repete as listas). */
export function toQuery(f: TransactionFilters) {
  return {
    ...(f.account_id.length ? { account_id: f.account_id } : {}),
    ...(f.category_id.length ? { category_id: f.category_id } : {}),
    ...(f.type ? { type: f.type } : {}),
    ...(f.person_id ? { person_id: f.person_id } : {}),
    ...(f.installments ? { installments: f.installments } : {}),
    ...(f.budget ? { budget: f.budget } : {}),
    ...(f.pending_only ? { pending_only: true } : {}),
    ...(f.q ? { q: f.q } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
  };
}
