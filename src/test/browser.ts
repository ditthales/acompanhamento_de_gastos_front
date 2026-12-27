import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import {
  seedAgents,
  seedAudit,
  seedMembers,
  seedOAuthRequest,
  seedBudgets,
  seedCarriedDebt,
  seedGoals,
  seedHistory,
} from './seed';

seedCarriedDebt(db);
seedBudgets(db);
seedGoals(db);
seedHistory(db);
seedAgents(db);
seedAudit(db);
seedOAuthRequest(db);
seedMembers(db);

export const worker = setupWorker(...handlers);
