import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import {
  seedAgents,
  seedAudit,
  seedMembers,
  seedOAuthRequest,
  seedBudgets,
  seedGeneralBudget,
  seedCarriedDebt,
  seedGoals,
  seedHistory,
  seedPrepaid,
} from './seed';

seedCarriedDebt(db);
seedBudgets(db);
seedGeneralBudget(db);
seedGoals(db);
seedPrepaid(db);
seedHistory(db);
seedAgents(db);
seedAudit(db);
seedOAuthRequest(db);
seedMembers(db);

export const worker = setupWorker(...handlers);
