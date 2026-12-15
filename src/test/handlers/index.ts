import type { RequestHandler } from 'msw';
import { authHandlers } from './auth';
import { cycleHandlers } from './cycles';
import { meHandlers } from './me';
import { transactionHandlers } from './transactions';
import { workspaceHandlers } from './workspaces';

export { apiUrl, wsUrl, errorResponse } from './shared';
export { MOCK_ACCESS_TOKEN, mockAuthResponse, mockMe, SEED, SEED_WS as MOCK_WS } from '../seed';

/**
 * Handlers da API mockada, um arquivo por módulo, compartilhados pelo navegador (`browser.ts`) e
 * pelos testes (`server.ts`). Esta issue (FE-007) traz M1 e M2; cada issue de tela acrescenta os
 * handlers dos endpoints que usa, num arquivo do módulo, e registra aqui.
 */
export const handlers: RequestHandler[] = [
  ...authHandlers,
  ...meHandlers,
  ...workspaceHandlers,
  ...cycleHandlers,
  ...transactionHandlers,
];
