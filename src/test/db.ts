import type { AgentGrant, OAuthRequest } from '@/features/agents/types';
import type { AuditEvent } from '@/features/audit/types';
import type { Account } from '@/features/accounts/types';
import type { MeWorkspace, Registration, Role, SessionUser } from '@/features/auth/types';
import type { Category } from '@/features/categories/types';
import type { Cycle, Statement } from '@/features/cycles/types';
import type { Goal, GoalMovement } from '@/features/goals/types';
import type { InstallmentPlan } from '@/features/installments/types';
import type { NotificationPreferences } from '@/features/notifications/types';
import type { Passkey } from '@/features/passkeys/types';
import type { Person } from '@/features/people/types';
import type { PrepaidCard, PrepaidMovement } from '@/features/prepaid/types';
import type { RecurringTemplate } from '@/features/recurring/types';
import type { Settlement } from '@/features/settlements/types';
import type { SplitRule } from '@/features/split-rules/types';
import type { Transaction } from '@/features/transactions/types';
import { resetFactories } from './factories';
import { seed, SEED_WS } from './seed';

/**
 * Banco em memória dos mocks (FE-007). Os handlers leem e escrevem aqui, então `POST` seguido de
 * `GET` funciona nos testes de tela. `reset()` (no `afterEach` do setup) volta ao cenário do seed.
 *
 * Os dados de um workspace levam `workspace_id`, que não faz parte do contrato: os handlers tiram
 * com `unscoped()` antes de responder.
 */

export type Scoped<T> = T & { workspace_id: string };

export interface DbUser extends SessionUser {
  password: string;
  /** O espaço padrão escolhido (BE-180). Sem ele, o primeiro em que é dono. */
  default_workspace_id?: string;
}

export interface DbWorkspace {
  id: string;
  name: string;
  currency: string;
  created_at: string;
  /** Arquivado (BE-180): só leitura. */
  archived_at?: string | null;
}

/** Chave de acesso (BE-203), com o que o aparelho mandaria no lugar da chave pública. */
export interface DbPasskey extends Passkey {
  user_id: string;
  credential_id: string;
}

export interface DbMember {
  workspace_id: string;
  user_id: string;
  role: Role;
  /** Sem ele, desde que o espaço existe. */
  joined_at?: string;
}

/** O que passou de um ciclo para outro (BE-113, BE-117): saldo de pessoa ou resto de fatura. */
export interface DbCarryover {
  workspace_id: string;
  from_cycle_id: string;
  to_cycle_id: string;
  person_id: string | null;
  account_id: string | null;
  amount_cents: number;
}

/** Valor combinado com a pessoa no ciclo (BE-114). */
export interface DbAgreement {
  workspace_id: string;
  cycle_id: string;
  person_id: string;
  amount_cents: number;
}

/** Limite de gasto de uma categoria, padrão (`cycle_id` nulo) ou de um ciclo (BE-120). */
export interface DbBudget {
  workspace_id: string;
  category_id: string | null;
  cycle_id: string | null;
  amount_cents: number;
}

/** Orçamento fechado num ciclo (BE-167). */
export interface DbBudgetClosure {
  workspace_id: string;
  category_id: string | null;
  cycle_id: string;
}

/** Saldo no banco informado num ciclo e o que já tinha entrado e saído nele (BE-194). */
export interface DbBankBalance {
  cycle_id: string;
  balance_cents: number;
  settled_cents: number;
}

/** Reserva como está no banco (BE-123): saldo e previsão são calculados na resposta. */
export type DbGoal = Scoped<
  Omit<
    Goal,
    | 'balance_cents'
    | 'remaining_cents'
    | 'months_left'
    | 'expected_date'
    | 'suggested_contribution_cents'
  >
>;

/** Aporte, retirada ou ajuste de uma reserva (BE-125, BE-215). */
export type DbGoalMovement = Scoped<GoalMovement>;

/** Aporte planejado da reserva num ciclo (`goal_cycle_plans`, BE-123). */
export interface DbGoalPlan {
  workspace_id: string;
  goal_id: string;
  cycle_id: string;
  planned_cents: number;
}

/** Cartão pré-pago como está no banco (BE-204): saldo e previsão são calculados na resposta. */
export type DbPrepaidCard = Scoped<
  Pick<PrepaidCard, 'id' | 'name' | 'color' | 'topup_cents' | 'topup_day' | 'archived_at'>
>;

/** Gasto, recarga, ajuste ou saldo de abertura de um cartão pré-pago (BE-204). */
export type DbPrepaidMovement = Scoped<PrepaidMovement>;

/** Quem vê cada cartão pré-pago (`prepaid_card_shares`, BE-205). */
export interface DbPrepaidShare {
  card_id: string;
  person_id: string;
  show_movements: boolean;
}

/** Convite sem resposta (BE-182). O token iria por e-mail; nos mocks, fica aqui. */
export interface DbInvitation {
  id: string;
  workspace_id: string;
  email: string;
  access: 'editor' | 'viewer' | 'person';
  person_id: string | null;
  invited_by: string;
  created_at: string;
  expires_at: string;
  token: string;
  /** Quem aceitou: o link continua respondendo a ela, e a mais ninguém. */
  accepted_by?: string;
}

/** Pessoa do cadastro ligada a uma conta (`people.linked_user_id`, BE-182). */
export interface DbPersonLink {
  person_id: string;
  user_id: string;
}

/** Pedido de autorização como no banco: sabe o espaço e a URL de volta inteira (BE-165). */
export type DbOAuthRequest = Scoped<Omit<OAuthRequest, 'workspace'>> & { redirect_uri: string };

export interface Db {
  /**
   * "Cookie de refresh" simulado: `signedIn` diz se o navegador tem o cookie, e `userId` de quem.
   * Começa logado, para o app abrir direto com os mocks.
   */
  /**
   * As sessões deste navegador (BE-212). `userId` é a do login mais recente, se `signedIn`; `others`, as que
   * entraram antes e continuam. Use `accountsOnDevice`, `startSession` e `endSession`.
   */
  auth: { signedIn: boolean; userId: string; others?: string[] };
  /** Quem pode criar conta e os convites que ainda valem, com o e-mail se for preso a um (BE-145). */
  registration: { mode: Registration['mode']; invites: Record<string, string | null> };
  /** Links de troca de senha que ainda valem: token → usuário (BE-147). */
  passwordResets: Record<string, string>;
  /** Links de confirmação do e-mail: token → usuário (FE-113). */
  emailVerifications: Record<string, string>;
  /** Falhas seguidas de login por e-mail (BE-010): a 6ª tentativa depois de 5 falhas é `429`. */
  loginFailures: Record<string, number>;
  users: DbUser[];
  workspaces: DbWorkspace[];
  members: DbMember[];
  cycles: Scoped<Cycle>[];
  accounts: Scoped<Account>[];
  categories: Scoped<Category>[];
  people: Scoped<Person>[];
  splitRules: Scoped<SplitRule>[];
  transactions: Scoped<Transaction>[];
  /** Lançamentos excluídos (exclusão suave, BE-074), para o `restore` (BE-077). */
  deletedTransactions: Scoped<Transaction>[];
  plans: Scoped<InstallmentPlan>[];
  recurring: Scoped<RecurringTemplate>[];
  settlements: Scoped<Settlement>[];
  /** `closed_amount_cents`: o valor real de uma fatura fechada (BE-197). */
  statements: Scoped<Statement & { cycle_id: string; closed_amount_cents?: number | null }>[];
  carryovers: DbCarryover[];
  agreements: DbAgreement[];
  budgets: DbBudget[];
  budgetClosures: DbBudgetClosure[];
  bankBalances: DbBankBalance[];
  goals: DbGoal[];
  goalMovements: DbGoalMovement[];
  goalPlans: DbGoalPlan[];
  prepaidCards: DbPrepaidCard[];
  prepaidMovements: DbPrepaidMovement[];
  prepaidShares: DbPrepaidShare[];
  /** Acessos de agentes de IA (BE-162), sem o token, como no banco. */
  agentGrants: Scoped<AgentGrant>[];
  oauthRequests: DbOAuthRequest[];
  invitations: DbInvitation[];
  personLinks: DbPersonLink[];
  /** Histórico de alterações (BE-170), do mais novo para o mais antigo. Os mocks não o gravam. */
  auditEvents: Scoped<AuditEvent>[];
  passkeys: DbPasskey[];
  /** Se o servidor manda notificações, os aparelhos (endereço → usuário) e as preferências (BE-200). */
  push: {
    enabled: boolean;
    /** Quem recebe em cada endereço: um navegador pode ter várias contas (BE-213). */
    devices: Record<string, string[]>;
    preferences: NotificationPreferences;
    /** Aparelhos que pediram um teste. */
    tests: string[];
  };
}

function empty(): Db {
  return {
    auth: { signedIn: true, userId: '' },
    registration: { mode: 'open', invites: {} },
    passwordResets: {},
    emailVerifications: {},
    loginFailures: {},
    users: [],
    workspaces: [],
    members: [],
    cycles: [],
    accounts: [],
    categories: [],
    people: [],
    splitRules: [],
    transactions: [],
    deletedTransactions: [],
    plans: [],
    recurring: [],
    settlements: [],
    statements: [],
    carryovers: [],
    agreements: [],
    budgets: [],
    budgetClosures: [],
    bankBalances: [],
    goals: [],
    goalMovements: [],
    goalPlans: [],
    prepaidCards: [],
    prepaidMovements: [],
    prepaidShares: [],
    agentGrants: [],
    oauthRequests: [],
    invitations: [],
    personLinks: [],
    auditEvents: [],
    passkeys: [],
    push: {
      enabled: true,
      devices: {},
      preferences: {
        due_reminders: true,
        hour: 9,
        days_before: 1,
        include_income: true,
        show_details: false,
      },
      tests: [],
    },
  };
}

/** O banco. O objeto é sempre o mesmo: `reset()` troca o conteúdo, não a referência. */
export const db: Db = empty();

/** Volta ao cenário do seed (`seed.ts`) e reinicia os ids das fábricas. */
export function reset(): void {
  resetFactories();
  Object.assign(db, empty());
  seed(db);
}

/** Acrescenta `workspace_id` a cada item. */
export function scoped<T extends object>(ws: string, items: T[]): Scoped<T>[] {
  return items.map((item) => ({ ...item, workspace_id: ws }));
}

/** Tira o `workspace_id` interno antes de responder. */
export function unscoped<T extends object>(row: Scoped<T>): T {
  const copy: Partial<Scoped<T>> = { ...row };
  delete copy.workspace_id;
  return copy as T;
}

/** Itens de uma tabela que são do workspace, já sem `workspace_id`. */
export function inWorkspace<T extends object>(rows: Scoped<T>[], ws: string): T[] {
  return rows.filter((row) => row.workspace_id === ws).map((row) => unscoped<T>(row));
}

/** Troca os ciclos de um workspace (padrão: o do seed). */
export function setCycles(items: Cycle[], ws: string = SEED_WS): void {
  db.cycles = [...db.cycles.filter((c) => c.workspace_id !== ws), ...scoped(ws, items)];
}

/** Workspaces do usuário, como em `GET /v1/me` (BE-015) e `GET /v1/workspaces` (BE-020). */
export function workspacesOf(userId: string, { archived = false } = {}): MeWorkspace[] {
  return db.members
    .filter((m) => m.user_id === userId)
    .flatMap((m) => {
      const ws = db.workspaces.find((w) => w.id === m.workspace_id);
      return ws && (archived || !ws.archived_at) ? [membership(ws, m.role)] : [];
    });
}

export const membership = (
  { id, name, currency, archived_at = null }: DbWorkspace,
  role: Role,
): MeWorkspace => ({ id, name, currency, role, archived_at });

/** O escolhido, se ainda está ativo (BE-180); senão, o primeiro em que o usuário é `owner`. */
export function defaultWorkspaceOf(userId: string): string {
  const mine = workspacesOf(userId);
  const chosen = db.users.find((u) => u.id === userId)?.default_workspace_id;
  const own = mine.find((w) => w.id === chosen) ?? mine.find((w) => w.role === 'owner');
  return own?.id ?? '';
}

reset();

/** As contas com sessão neste navegador, a do login mais recente primeiro. */
export const accountsOnDevice = (): string[] => [
  ...(db.auth.signedIn ? [db.auth.userId] : []),
  ...(db.auth.others ?? []),
];

/** Um login: a conta passa a ser a mais recente, sem encerrar as outras. */
export function startSession(userId: string): void {
  const others = accountsOnDevice().filter((id) => id !== userId);
  db.auth = { signedIn: true, userId, others };
}

/** Encerra a sessão de uma conta neste navegador. */
export function endSession(userId: string): void {
  if (db.auth.userId === userId) db.auth.signedIn = false;
  db.auth.others = db.auth.others?.filter((id) => id !== userId);
}
