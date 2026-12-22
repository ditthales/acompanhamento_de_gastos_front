import { setupWorker } from 'msw/browser';
import { db } from './db';
import { handlers } from './handlers';
import { seedCarriedDebt } from './seed';

seedCarriedDebt(db);

export const worker = setupWorker(...handlers);
