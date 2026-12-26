import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import { seedBudgets, seedCarriedDebt, seedGoals, seedHistory } from './seed';

seedCarriedDebt(db);
seedBudgets(db);
seedGoals(db);
seedHistory(db);

export const worker = setupWorker(...handlers);
