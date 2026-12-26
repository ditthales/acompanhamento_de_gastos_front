import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import {
  seedAgents,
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
seedOAuthRequest(db);

export const worker = setupWorker(...handlers);
