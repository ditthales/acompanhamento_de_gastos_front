import type { RequestHandler } from 'msw';
import { agentHandlers } from './agents';
import { auditHandlers } from './audit';
import { authHandlers } from './auth';
import { budgetHandlers } from './budgets';
import { cycleHandlers } from './cycles';
import { debtHandlers } from './debts';
import { goalHandlers } from './goals';
import { installmentHandlers } from './installments';
import { meHandlers } from './me';
import { memberHandlers } from './members';
import { oauthHandlers } from './oauth';
import { passkeyHandlers } from './passkeys';
import { prepaidHandlers } from './prepaid';
import { pushHandlers } from './push';
import { recurringHandlers } from './recurring';
import { registerHandlers } from './registers';
import { reportHandlers } from './reports';
import { settlementHandlers } from './settlements';
import { transactionHandlers } from './transactions';
import { workspaceHandlers } from './workspaces';

export { apiUrl, wsUrl, errorResponse } from './shared';
export { MOCK_ACCESS_TOKEN, mockAuthResponse, mockMe, SEED, SEED_WS as MOCK_WS } from '../seed';

/**
 * Handlers da API mockada, um arquivo por módulo, compartilhados pelo navegador (`browser.ts`) e
 * pelos testes (`server.ts`). O FE-007 trouxe M1 e M2 e o FE-006, as listas de cadastro dos seletores; cada issue de tela acrescenta os
 * handlers dos endpoints que usa, num arquivo do módulo, e registra aqui.
 */
export const handlers: RequestHandler[] = [
  ...authHandlers,
  ...meHandlers,
  ...passkeyHandlers,
  ...pushHandlers,
  ...workspaceHandlers,
  ...memberHandlers,
  ...debtHandlers,
  ...cycleHandlers,
  ...registerHandlers,
  ...budgetHandlers,
  ...goalHandlers,
  ...prepaidHandlers,
  ...recurringHandlers,
  ...installmentHandlers,
  ...transactionHandlers,
  ...settlementHandlers,
  ...reportHandlers,
  ...agentHandlers,
  ...oauthHandlers,
  ...auditHandlers,
];
