import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import { seedBudgets, seedCarriedDebt, seedGoals } from './seed';

seedCarriedDebt(db);
seedBudgets(db);
seedGoals(db);

export const worker = setupWorker(...handlers);
