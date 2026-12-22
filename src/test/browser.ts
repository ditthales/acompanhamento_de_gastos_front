import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import { seedBudgets, seedCarriedDebt } from './seed';

seedCarriedDebt(db);
seedBudgets(db);

export const worker = setupWorker(...handlers);
